(function () {
  'use strict';

  if (typeof window === 'undefined' || !window.isSecureContext) {
    return;
  }

  var modelContext =
    (typeof document !== 'undefined' && document.modelContext) ||
    (typeof navigator !== 'undefined' && navigator.modelContext);

  if (!modelContext || typeof modelContext.registerTool !== 'function') {
    return;
  }

  if (window.__ctDocsWebMcpMounted) {
    return;
  }
  window.__ctDocsWebMcpMounted = true;

  var DOCS_ORIGIN = 'https://docs.cloudthinker.io';
  var MAX_INPUT_BYTES = 16384;
  var MAX_OUTPUT_CHARS = 4000;
  var MAX_EXCERPT_CHARS = 2400;
  var MAX_DEPTH = 6;
  var MAX_CALLS_PER_MINUTE = 30;
  var MAX_CONCURRENT = 3;
  var RL_STORAGE_KEY = 'ct_docs_webmcp_rl_v1';
  var BANNED_KEYS = Object.create(null);
  BANNED_KEYS['__proto__'] = true;
  BANNED_KEYS['constructor'] = true;
  BANNED_KEYS['prototype'] = true;

  var activeCalls = 0;
  var indexPromise = null;
  var indexCache = null;

  function loadRateState() {
    var now = Date.now();
    var state = { timestamps: [], violations: 0, cooldownUntil: 0 };
    try {
      var raw = window.sessionStorage.getItem(RL_STORAGE_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.timestamps)) {
          state.timestamps = parsed.timestamps.filter(function (t) {
            return typeof t === 'number' && now - t < 60000;
          });
        }
        if (parsed && typeof parsed.violations === 'number' && parsed.violations >= 0) {
          state.violations = parsed.violations;
        }
        if (parsed && typeof parsed.cooldownUntil === 'number' && parsed.cooldownUntil > now) {
          state.cooldownUntil = parsed.cooldownUntil;
        }
      }
    } catch (_) {
      // sessionStorage may be disabled in strict privacy modes
    }
    return state;
  }

  function saveRateState(state) {
    try {
      window.sessionStorage.setItem(RL_STORAGE_KEY, JSON.stringify(state));
    } catch (_) {
      // ignore storage quota errors
    }
  }

  function checkRateLimit() {
    var now = Date.now();
    var state = loadRateState();
    if (state.cooldownUntil > now) {
      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, Math.ceil((state.cooldownUntil - now) / 1000)),
      };
    }
    state.timestamps = state.timestamps.filter(function (t) {
      return now - t < 60000;
    });
    if (state.timestamps.length >= MAX_CALLS_PER_MINUTE) {
      state.violations += 1;
      var backoffMs = Math.min(60000, 10000 * Math.pow(2, state.violations - 1));
      state.cooldownUntil = now + backoffMs;
      saveRateState(state);
      return {
        allowed: false,
        retryAfterSeconds: Math.ceil(backoffMs / 1000),
      };
    }
    state.timestamps.push(now);
    saveRateState(state);
    return { allowed: true, retryAfterSeconds: 0 };
  }

  function hasUnsafeKeys(value, depth) {
    if (depth > MAX_DEPTH) return true;
    if (!value || typeof value !== 'object') return false;
    if (Array.isArray(value)) {
      for (var i = 0; i < value.length; i++) {
        if (hasUnsafeKeys(value[i], depth + 1)) return true;
      }
      return false;
    }
    var keys = Object.getOwnPropertyNames(value);
    for (var j = 0; j < keys.length; j++) {
      var k = keys[j];
      if (BANNED_KEYS[k]) return true;
      if (hasUnsafeKeys(value[k], depth + 1)) return true;
    }
    return false;
  }

  function validateInput(rawInput, allowedKeys) {
    var input = rawInput === undefined || rawInput === null ? {} : rawInput;
    if (typeof input !== 'object' || Array.isArray(input)) {
      return { ok: false, error: 'invalid_input', message: 'Input must be a JSON object.' };
    }
    if (hasUnsafeKeys(input, 0)) {
      return { ok: false, error: 'invalid_input', message: 'Input contains disallowed property names.' };
    }
    var serialized = '';
    try {
      serialized = JSON.stringify(input);
    } catch (_) {
      return { ok: false, error: 'invalid_input', message: 'Input could not be serialized.' };
    }
    if (serialized.length > MAX_INPUT_BYTES) {
      return { ok: false, error: 'input_too_large', message: 'Input exceeds 16 KiB limit.' };
    }
    var keys = Object.getOwnPropertyNames(input);
    for (var i = 0; i < keys.length; i++) {
      if (allowedKeys.indexOf(keys[i]) === -1) {
        return {
          ok: false,
          error: 'invalid_input',
          message: 'Unexpected property: ' + keys[i],
        };
      }
    }
    return { ok: true, value: input };
  }

  function clampText(text, maxLen) {
    var str = String(text || '').replace(/\u0000/g, '').trim();
    if (str.length <= maxLen) return { text: str, truncated: false };
    var cut = str.slice(0, maxLen);
    var lastBreak = cut.lastIndexOf('\n');
    if (lastBreak > maxLen * 0.6) {
      cut = cut.slice(0, lastBreak);
    }
    return { text: cut.trimEnd(), truncated: true };
  }

  function normalizeDocPath(rawPath) {
    if (typeof rawPath !== 'string') return null;
    var p = rawPath.trim();
    if (!p || p.length > 160) return null;
    if (/[\u0000-\u001f\u007f]/.test(p)) return null;
    if (p.indexOf('://') !== -1 || p.indexOf('//') !== -1 || p.indexOf('\\') !== -1) return null;
    if (p.indexOf('?') !== -1 || p.indexOf('#') !== -1 || p.indexOf('..') !== -1) return null;
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(p)) return null;

    if (p.charAt(0) !== '/') p = '/' + p;
    if (p.length > 1 && p.charAt(p.length - 1) === '/') {
      p = p.slice(0, -1);
    }
    if (p.endsWith('.md')) {
      p = p.slice(0, -3);
    }
    if (!/^\/[a-zA-Z0-9/_-]*$/.test(p)) return null;
    return p === '/index' ? '/' : p;
  }

  function fetchWithTimeout(url, timeoutMs) {
    var controller = typeof AbortController === 'function' ? new AbortController() : null;
    var timer = controller
      ? setTimeout(function () {
          controller.abort();
        }, timeoutMs)
      : null;

    return fetch(url, {
      method: 'GET',
      credentials: 'omit',
      headers: { Accept: 'text/markdown, text/plain;q=0.9, */*;q=0.1' },
      signal: controller ? controller.signal : undefined,
    }).finally(function () {
      if (timer) clearTimeout(timer);
    });
  }

  function parseLlmsIndex(text) {
    var lines = String(text || '').split(/\r?\n/);
    var sections = [];
    var sectionMap = Object.create(null);
    var entries = [];
    var byPath = Object.create(null);
    var currentSection = 'General';

    for (var i = 0; i < lines.length; i++) {
      var line = lines[i].trim();
      if (line.indexOf('## ') === 0) {
        currentSection = line.slice(3).trim() || 'General';
        if (!sectionMap[currentSection]) {
          sectionMap[currentSection] = { name: currentSection, count: 0, samplePaths: [] };
          sections.push(sectionMap[currentSection]);
        }
        continue;
      }
      var match = line.match(/^- \[([^\]]+)\]\(https:\/\/docs\.cloudthinker\.io\/([^)\s]+)\.md\)(?::\s*(.*))?$/);
      if (!match) continue;
      var title = match[1].trim();
      var slug = match[2].trim();
      var description = (match[3] || '').trim();
      var docPath = slug === 'index' ? '/' : '/' + slug;
      var entry = {
        path: docPath,
        slug: slug,
        title: title,
        description: description,
        section: currentSection,
        url: DOCS_ORIGIN + (docPath === '/' ? '/' : docPath),
        markdownUrl: DOCS_ORIGIN + '/' + slug + '.md',
      };
      entries.push(entry);
      byPath[docPath] = entry;
      if (!sectionMap[currentSection]) {
        sectionMap[currentSection] = { name: currentSection, count: 0, samplePaths: [] };
        sections.push(sectionMap[currentSection]);
      }
      sectionMap[currentSection].count += 1;
      if (sectionMap[currentSection].samplePaths.length < 3) {
        sectionMap[currentSection].samplePaths.push(docPath);
      }
    }

    return { entries: entries, byPath: byPath, sections: sections };
  }

  function loadIndex() {
    if (indexCache) return Promise.resolve(indexCache);
    if (indexPromise) return indexPromise;

    indexPromise = fetchWithTimeout('/llms.txt', 8000)
      .then(function (res) {
        if (!res.ok) throw new Error('llms_unavailable');
        return res.text();
      })
      .then(function (text) {
        indexCache = parseLlmsIndex(text);
        return indexCache;
      })
      .finally(function () {
        indexPromise = null;
      });
    return indexPromise;
  }

  function isElementHidden(el) {
    var node = el;
    while (node && node.nodeType === 1) {
      var tag = node.tagName;
      if (
        tag === 'SCRIPT' ||
        tag === 'STYLE' ||
        tag === 'NOSCRIPT' ||
        tag === 'TEMPLATE' ||
        tag === 'SVG'
      ) {
        return true;
      }
      if (node.hasAttribute('hidden') || node.getAttribute('aria-hidden') === 'true') {
        return true;
      }
      if (typeof window.getComputedStyle === 'function') {
        var cs = window.getComputedStyle(node);
        if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') {
          return true;
        }
      }
      node = node.parentElement;
    }
    return false;
  }

  function extractVisibleExcerpt() {
    var root =
      document.querySelector('main') ||
      document.querySelector('article') ||
      document.body;
    if (!root || typeof document.createTreeWalker !== 'function') {
      return '';
    }
    var chunks = [];
    var totalLen = 0;
    var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
    var node = walker.nextNode();
    while (node && totalLen < MAX_EXCERPT_CHARS) {
      var parent = node.parentElement;
      if (parent && !isElementHidden(parent)) {
        var text = String(node.nodeValue || '').replace(/\s+/g, ' ').trim();
        if (text) {
          chunks.push(text);
          totalLen += text.length + 1;
        }
      }
      node = walker.nextNode();
    }
    return clampText(chunks.join(' '), MAX_EXCERPT_CHARS).text;
  }

  function extractSectionMarkdown(md, sectionQuery) {
    var needle = String(sectionQuery || '').trim().toLowerCase();
    if (!needle) return { text: md, matchedSection: null };
    var lines = md.split(/\r?\n/);
    var start = -1;
    var startLevel = 2;
    var matchedTitle = null;

    for (var i = 0; i < lines.length; i++) {
      var m = lines[i].match(/^(#{2,4})\s+(.+)$/);
      if (!m) continue;
      var headingText = m[2].trim();
      if (start === -1) {
        if (headingText.toLowerCase().indexOf(needle) !== -1) {
          start = i;
          startLevel = m[1].length;
          matchedTitle = headingText;
        }
      } else if (m[1].length <= startLevel) {
        return { text: lines.slice(start, i).join('\n'), matchedSection: matchedTitle };
      }
    }
    if (start !== -1) {
      return { text: lines.slice(start).join('\n'), matchedSection: matchedTitle };
    }
    return { text: md, matchedSection: null };
  }

  function parseSemanticSearchMarkdown(md, index, limit) {
    var blocks = String(md || '').split(/\n(?=##\s+)/);
    var hits = [];
    var seen = Object.create(null);
    for (var i = 0; i < blocks.length && hits.length < limit; i++) {
      var block = blocks[i];
      var pathMatch = block.match(/^Path:\s*(\/\S+)/m);
      if (!pathMatch) continue;
      var norm = normalizeDocPath(pathMatch[1]);
      if (!norm || seen[norm] || !index.byPath[norm]) continue;
      seen[norm] = true;
      var entry = index.byPath[norm];
      var scoreMatch = block.match(/^Score:\s*([0-9.]+)/m);
      hits.push({
        path: entry.path,
        title: entry.title,
        section: entry.section,
        description: entry.description,
        url: entry.url,
        markdownUrl: entry.markdownUrl,
        source: 'semantic',
        score: scoreMatch ? Number(scoreMatch[1]) : null,
      });
    }
    return hits;
  }

  function localSearchIndex(index, query, sectionFilter, limit) {
    var q = query.toLowerCase();
    var terms = q.split(/\s+/).filter(Boolean);
    var secFilter = sectionFilter ? sectionFilter.toLowerCase() : '';
    var scored = [];

    for (var i = 0; i < index.entries.length; i++) {
      var entry = index.entries[i];
      if (secFilter && entry.section.toLowerCase().indexOf(secFilter) === -1) {
        continue;
      }
      var hayTitle = entry.title.toLowerCase();
      var hayPath = entry.path.toLowerCase();
      var hayDesc = entry.description.toLowerCase();
      var haySec = entry.section.toLowerCase();
      var score = 0;

      if (hayTitle === q) score += 20;
      else if (hayTitle.indexOf(q) !== -1) score += 12;
      if (hayPath.indexOf(q.replace(/\s+/g, '-')) !== -1 || hayPath.indexOf(q) !== -1) score += 10;
      if (hayDesc.indexOf(q) !== -1) score += 6;

      var matchedTerms = 0;
      for (var t = 0; t < terms.length; t++) {
        var term = terms[t];
        var hit = false;
        if (hayTitle.indexOf(term) !== -1) {
          score += 5;
          hit = true;
        }
        if (hayPath.indexOf(term) !== -1) {
          score += 4;
          hit = true;
        }
        if (hayDesc.indexOf(term) !== -1) {
          score += 2;
          hit = true;
        }
        if (haySec.indexOf(term) !== -1) {
          score += 1;
          hit = true;
        }
        if (hit) matchedTerms += 1;
      }
      if (terms.length > 1 && matchedTerms === terms.length) {
        score += 6;
      }
      if (score > 0) {
        scored.push({ score: score, entry: entry });
      }
    }

    scored.sort(function (a, b) {
      return b.score - a.score || a.entry.title.localeCompare(b.entry.title);
    });

    return scored.slice(0, limit).map(function (item) {
      return {
        path: item.entry.path,
        title: item.entry.title,
        section: item.entry.section,
        description: item.entry.description,
        url: item.entry.url,
        markdownUrl: item.entry.markdownUrl,
        source: 'llms_index',
      };
    });
  }

  function wrapTool(allowedKeys, handler) {
    return function (rawInput) {
      var check = validateInput(rawInput, allowedKeys);
      if (!check.ok) {
        return Promise.resolve(check);
      }
      var rl = checkRateLimit();
      if (!rl.allowed) {
        return Promise.resolve({
          ok: false,
          error: 'rate_limited',
          retryAfterSeconds: rl.retryAfterSeconds,
          message: 'Too many tool calls. Retry after cooldown.',
        });
      }
      if (activeCalls >= MAX_CONCURRENT) {
        return Promise.resolve({
          ok: false,
          error: 'too_many_concurrent_calls',
          message: 'At most 3 concurrent documentation tool calls are allowed.',
        });
      }
      activeCalls += 1;
      return Promise.resolve()
        .then(function () {
          return handler(check.value);
        })
        .catch(function () {
          return {
            ok: false,
            error: 'tool_execution_failed',
            message: 'Documentation request could not be completed.',
          };
        })
        .finally(function () {
          activeCalls = Math.max(0, activeCalls - 1);
        });
    };
  }

  var tools = [
    {
      name: 'get_doc_context',
      description:
        'Return the active CloudThinker documentation page path, title, description, canonical URL, clean Markdown URL, breadcrumbs, and visible excerpt.',
      annotations: { readOnlyHint: true },
      inputSchema: {
        type: 'object',
        properties: {},
        additionalProperties: false,
      },
      execute: wrapTool([], function () {
        var rawPath = window.location.pathname || '/';
        var normPath = normalizeDocPath(rawPath) || '/';
        var slug = normPath === '/' ? 'index' : normPath.slice(1);
        var metaDesc = document.querySelector('meta[name="description"]');
        var canonical = document.querySelector('link[rel="canonical"]');
        var h1 = document.querySelector('main h1, article h1, h1');
        var crumbEls = document.querySelectorAll('nav[aria-label*="Breadcrumb" i] li, nav[aria-label*="breadcrumb" i] a');
        var breadcrumbs = [];
        for (var i = 0; i < crumbEls.length && breadcrumbs.length < 8; i++) {
          var t = String(crumbEls[i].textContent || '').trim();
          if (t && breadcrumbs.indexOf(t) === -1) breadcrumbs.push(t);
        }
        return {
          ok: true,
          path: normPath,
          title: document.title || '',
          heading: h1 ? String(h1.textContent || '').trim() : '',
          description: metaDesc ? String(metaDesc.getAttribute('content') || '').trim() : '',
          canonicalUrl: canonical ? String(canonical.getAttribute('href') || '').trim() : DOCS_ORIGIN + normPath,
          markdownUrl: DOCS_ORIGIN + '/' + slug + '.md',
          breadcrumbs: breadcrumbs,
          excerpt: extractVisibleExcerpt(),
        };
      }),
    },
    {
      name: 'search_docs',
      description:
        'Search CloudThinker documentation pages by keyword or natural-language query and return ranked page paths, descriptions, and clean .md URLs.',
      annotations: { readOnlyHint: true },
      inputSchema: {
        type: 'object',
        properties: {
          query: {
            type: 'string',
            minLength: 1,
            maxLength: 200,
            description: 'Search query (feature, product, CLI command, API, or error message).',
          },
          section: {
            type: 'string',
            maxLength: 100,
            description: 'Optional section filter (for example Resolve, Review, Cyber, Optimize, Developers).',
          },
          limit: {
            type: 'integer',
            minimum: 1,
            maximum: 15,
            description: 'Maximum results to return (default 8, max 15).',
          },
        },
        required: ['query'],
        additionalProperties: false,
      },
      execute: wrapTool(['query', 'section', 'limit'], function (input) {
        var query = typeof input.query === 'string' ? input.query.trim() : '';
        if (!query || query.length > 200) {
          return { ok: false, error: 'invalid_input', message: 'query must be 1 to 200 characters.' };
        }
        var section = typeof input.section === 'string' ? input.section.trim() : '';
        var limit =
          typeof input.limit === 'number' && Number.isInteger(input.limit)
            ? Math.max(1, Math.min(15, input.limit))
            : 8;

        return loadIndex().then(function (index) {
          var localHits = localSearchIndex(index, query, section, limit);
          if (section) {
            return {
              ok: true,
              query: query,
              section: section,
              totalIndexedPages: index.entries.length,
              results: localHits,
            };
          }
          return fetchWithTimeout('/.well-known/search?q=' + encodeURIComponent(query), 3500)
            .then(function (res) {
              if (!res.ok) return [];
              return res.text().then(function (md) {
                return parseSemanticSearchMarkdown(md, index, limit);
              });
            })
            .catch(function () {
              return [];
            })
            .then(function (semanticHits) {
              var merged = [];
              var seen = Object.create(null);
              var lists = [semanticHits, localHits];
              for (var l = 0; l < lists.length; l++) {
                for (var i = 0; i < lists[l].length && merged.length < limit; i++) {
                  var item = lists[l][i];
                  if (!seen[item.path]) {
                    seen[item.path] = true;
                    merged.push(item);
                  }
                }
              }
              return {
                ok: true,
                query: query,
                totalIndexedPages: index.entries.length,
                results: merged,
              };
            });
        });
      }),
    },
    {
      name: 'read_doc_markdown',
      description:
        'Fetch the official Markdown source for any allowlisted CloudThinker documentation page, optionally scoped to a specific heading section.',
      annotations: { readOnlyHint: true },
      inputSchema: {
        type: 'object',
        properties: {
          path: {
            type: 'string',
            minLength: 1,
            maxLength: 160,
            description: 'Documentation path from search_docs or list_doc_sections (for example /guide/mcp/code-mode).',
          },
          section: {
            type: 'string',
            maxLength: 100,
            description: 'Optional heading text to extract a single section (for example Limits or Prerequisites).',
          },
        },
        required: ['path'],
        additionalProperties: false,
      },
      execute: wrapTool(['path', 'section'], function (input) {
        var norm = normalizeDocPath(input.path);
        if (!norm) {
          return { ok: false, error: 'invalid_path', message: 'Path must be a valid documentation route.' };
        }
        var section = typeof input.section === 'string' ? input.section.trim() : '';

        return loadIndex().then(function (index) {
          var entry = index.byPath[norm];
          if (!entry) {
            return {
              ok: false,
              error: 'not_found',
              message: 'Path is not in the published CloudThinker documentation index.',
            };
          }
          var sameOriginMd = '/' + entry.slug + '.md';
          return fetchWithTimeout(sameOriginMd, 8000).then(function (res) {
            if (!res.ok) {
              return { ok: false, error: 'fetch_failed', message: 'Could not load documentation Markdown.' };
            }
            return res.text().then(function (md) {
              var extracted = section ? extractSectionMarkdown(md, section) : { text: md, matchedSection: null };
              var bounded = clampText(extracted.text, MAX_OUTPUT_CHARS);
              return {
                ok: true,
                path: entry.path,
                title: entry.title,
                section: entry.section,
                matchedHeading: extracted.matchedSection,
                url: entry.url,
                markdownUrl: entry.markdownUrl,
                truncated: bounded.truncated,
                markdown: bounded.text,
              };
            });
          });
        });
      }),
    },
    {
      name: 'list_doc_sections',
      description:
        'List all CloudThinker documentation sections with page counts and sample paths from the official navigation index.',
      annotations: { readOnlyHint: true },
      inputSchema: {
        type: 'object',
        properties: {
          filter: {
            type: 'string',
            maxLength: 80,
            description: 'Optional substring filter on section names.',
          },
        },
        additionalProperties: false,
      },
      execute: wrapTool(['filter'], function (input) {
        var filter = typeof input.filter === 'string' ? input.filter.trim().toLowerCase() : '';
        return loadIndex().then(function (index) {
          var sections = index.sections.filter(function (s) {
            return !filter || s.name.toLowerCase().indexOf(filter) !== -1;
          });
          return {
            ok: true,
            totalPages: index.entries.length,
            totalSections: sections.length,
            sections: sections.slice(0, 50),
          };
        });
      }),
    },
    {
      name: 'navigate_doc',
      description:
        'Navigate the browser tab to an allowlisted CloudThinker documentation page from the official navigation index.',
      annotations: { readOnlyHint: true },
      inputSchema: {
        type: 'object',
        properties: {
          path: {
            type: 'string',
            minLength: 1,
            maxLength: 160,
            description: 'Allowlisted documentation path such as /quickstart or /guide/mcp/code-mode.',
          },
        },
        required: ['path'],
        additionalProperties: false,
      },
      execute: wrapTool(['path'], function (input) {
        var norm = normalizeDocPath(input.path);
        if (!norm) {
          return { ok: false, error: 'invalid_path', message: 'Only allowlisted same-origin doc paths are permitted.' };
        }
        return loadIndex().then(function (index) {
          var entry = index.byPath[norm];
          if (!entry) {
            return {
              ok: false,
              error: 'not_found',
              message: 'Target path is not in the published documentation index.',
            };
          }
          window.location.assign(entry.path);
          return {
            ok: true,
            navigatedTo: entry.path,
            title: entry.title,
            url: entry.url,
          };
        });
      }),
    },
    {
      name: 'get_agent_integration_hub',
      description:
        'Return official CloudThinker integration endpoints for AI agents and developers: Docs MCP, App Code Mode MCP, CLI install commands, SDKs, A2A, WebMCP surfaces, and verified benchmarks.',
      annotations: { readOnlyHint: true },
      inputSchema: {
        type: 'object',
        properties: {},
        additionalProperties: false,
      },
      execute: wrapTool([], function () {
        return {
          ok: true,
          product: 'CloudThinker Frontier Investigation Agents',
          products: ['Resolve', 'Review', 'Cyber (Beta)', 'Optimize'],
          docsMcp: {
            url: 'https://docs.cloudthinker.io/mcp',
            searchApi: 'https://docs.cloudthinker.io/.well-known/search?q={query}',
            llmsTxt: 'https://docs.cloudthinker.io/llms.txt',
            llmsFullTxt: 'https://docs.cloudthinker.io/llms-full.txt',
          },
          appCodeModeMcp: {
            url: 'https://app.cloudthinker.io/api/mcp',
            guide: 'https://docs.cloudthinker.io/guide/mcp/code-mode',
            claudeConnectorGuide: 'https://docs.cloudthinker.io/guide/mcp/overview',
          },
          cli: {
            installUnix: 'curl -fsSL https://cloudthinker.io/install.sh | sh',
            installWindowsPowerShell:
              'powershell -ExecutionPolicy Bypass -c "irm https://cloudthinker.io/install.ps1 | iex"',
            guide: 'https://docs.cloudthinker.io/guide/cli/overview',
          },
          developerInterfaces: {
            officialSdks: 'https://docs.cloudthinker.io/guide/api/sdks',
            a2aProtocol: 'https://docs.cloudthinker.io/guide/api/a2a',
            restApi: 'https://docs.cloudthinker.io/guide/api/overview',
          },
          webmcpSurfaces: {
            guide: 'https://docs.cloudthinker.io/guide/mcp/webmcp',
            marketingSiteDiscovery: 'https://cloudthinker.io/.well-known/webmcp.json',
            docsOrigin: 'https://docs.cloudthinker.io',
            appOrigin: 'https://app.cloudthinker.io',
          },
          verificationAndBenchmarks: {
            benchmarksJson: 'https://cloudthinker.io/benchmarks.json',
            marketingLlmsFullTxt: 'https://cloudthinker.io/llms-full.txt',
            pricingGuide: 'https://docs.cloudthinker.io/guide/billing/pricing',
          },
        };
      }),
    },
  ];

  var abortController = typeof AbortController === 'function' ? new AbortController() : null;
  var handles = [];
  var registeredNames = [];

  for (var i = 0; i < tools.length; i++) {
    try {
      var handle = abortController
        ? modelContext.registerTool(tools[i], { signal: abortController.signal })
        : modelContext.registerTool(tools[i]);
      handles.push(handle);
      registeredNames.push(tools[i].name);
    } catch (_) {
      // Skip individual registration failures without breaking the page
    }
  }

  function cleanup() {
    window.__ctDocsWebMcpMounted = false;
    if (abortController && !abortController.signal.aborted) {
      abortController.abort();
    }
    for (var j = 0; j < handles.length; j++) {
      try {
        if (handles[j] && typeof handles[j].unregister === 'function') {
          handles[j].unregister();
        }
      } catch (_) {
        // ignore
      }
    }
    if (typeof modelContext.unregisterTool === 'function') {
      for (var k = 0; k < registeredNames.length; k++) {
        try {
          modelContext.unregisterTool(registeredNames[k]);
        } catch (_) {
          // ignore
        }
      }
    }
  }

  window.addEventListener('pagehide', cleanup, { once: true });
})();
