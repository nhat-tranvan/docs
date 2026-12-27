# CloudThinker Docs Style Guide & Content System

The rulebook for every page in this repo. Rewrite agents and human contributors follow it mechanically. Golden exemplars: `quickstart.mdx` (task/tutorial register), `guide/approvals/approval-mode.mdx` (concept), `guide/connections/coralogix.mdx` (connection), `guide/code-review/setup.mdx` (multi-procedure task page).

Source-of-truth hierarchy for facts: **current app UI → confirmed product facts (below) → CLAUDE.md canonical naming → current screenshots in repo → app-adjacent reference pages → everything else.** Marketing copy is never a source of facts.

## Confirmed product facts (override any conflicting page text)

1. **Autonomy has exactly two Approval modes: Manual / Auto** (Auto has four choices: Rules or Rules + AI, then Ask me or Refuse). Any 3-level (Suggest/Approve/Autonomous) or 4-level (notify→suggest→approve→autonomous) model is wrong — remove on sight. Use `/snippets/autonomy-modes.mdx`.
2. **Issue statuses.** Optimize, Review, and Cyber track work as issues, and each product page lists its own statuses. Optimize: **Open**, **In progress**, **Snoozed**, **Resolved**, **Dismissed**, with **Open** and **History** tabs (canonical home: `/guide/cost-optimization/recommendations`). Cyber: `/guide/security/cyber-findings`. Review: `/guide/code-review/issues`. Pending, Implemented, Ignored, and the **Decided** tab are retired Optimize labels.
3. **Prompt syntax: `@agent #connection request`, both optional** — plain language works; with no mention, CloudThinker answers. The `#` picker selects a connection, not an output tool; `/` runs a skill. Knowledge bases and saved commands are retired; never teach them. Output shapes such as dashboards or reports are asked for in words ("as a dashboard"). `#dashboard`, `#report`, `#recommend` survive only as typed text — don't teach them as picker tools. `#chart` and `#kb` do NOT exist. Canonical home: `/guide/commands` and the `prompt-syntax-basics` snippet.
4. **Code-review bot mention: `@cloudthinker-ai`.** Re-review IS a mention command (`@cloudthinker-ai review`, aliases `review again` / `continue review`); to skip review, put `@cloudthinker-ai review ignore` on its own line in the MR/PR description (the older `@cloudthinker:ignore` marker still works). Canonical home: `/guide/code-review/mention-commands`.

5. **Roles**: org roles Owner / Admin / Developer / Viewer ("Member" is legacy = Developer); workspace roles Admin / Developer / Viewer. Org Owner and Admin hold workspace Admin in every workspace.
6. **Plans: Free / Team / Scale / Enterprise**. Paid plans include unlimited members. Team is $99/month with 1,000 credits and 3 workspaces; Scale is $499/month with 5,000 credits and 10 workspaces; Enterprise is a private offer. Scale Plus (Scale+) and per-seat pricing belong to older subscriptions. Never use Standard/Advanced/Pro/Professional as current plan names. Source: the new pricing sheet supplied on November 2, 2026. Do not infer annual prices or migration rules from it.
7. **BYOK = bring your own LLM credentials** (**Settings → Organization → BYOK**, or **Settings → Workspace → BYOK**) — never encryption/KMS keys. Settings is one screen with scope tabs **Personal**, **Workspace**, **Organization**; open it from the workspace menu at the top of the sidebar or the account menu at the bottom (**Settings**), or with ⌘⇧, (⌘, in the desktop app). Write paths as `Settings → Scope → Page`, for example **Settings → Workspace → Connections**. Canonical UI paths: identity = **Settings → Organization → Identity**; audit log = **Settings → Organization → Audit log**; MFA = **Settings → Personal → Security**; approvals = **Settings → Workspace → Autonomy → Rules / Approvers / Runbooks**. "Admin Settings", "Account Settings", "More → Workspace settings" and an Approvals sidebar row do not exist — remove on sight.
8. **Agent model**: one built-in assistant, **CloudThinker** (always on, mention `@CloudThinker` or none), which spawns temporary subagents; plus workspace custom agents. The five personas are retired from customer-facing copy. New workspaces default to the **Auto · Rules + AI · Ask me** Approval mode. Rules decide before the mode; canonical home: `/guide/approvals/overview`.
9. **AI auto-investigate (Resolve)** — the switch in the Issues title row. **On** is what older pages called "On duty"; **Off** is what they called "Paused"; never use the old labels. The behavior is settled against the backend; this line has been flipped by five separate review passes, so do not "correct" it without reading the code first. While the switch is **Off** ("Paused" below), an actionable cluster **is still filed as an incident with status Open**: `backend/app/features/incidents/use_cases/match_cluster_use_case.py:426` constructs the `Incident` unconditionally with `status=IncidentStatus.OPEN`, and the `on_duty` check only stamps `metadata["created_while_paused"] = True`. What **Paused** actually withholds is automatic triage, investigation and declaration (`declare_incident_use_case._require_on_duty`, error `ON_DUTY_REQUIRED`); each incident waits for someone to click **Investigate**. Incidents filed while the switch is off are **never replayed** when it is turned back on — `created_while_paused` is only read back for identification — so never write that held triage "runs" or "goes ahead" later. The app's AI auto-investigate tooltip agrees with this ("Off: it keeps detecting and files incidents as Open for you to review"). Banned phrasings: "clusters don't become incidents on their own", "held triage runs once you switch back".

## Core message (matches cloudthinker.io)

CloudThinker builds **Frontier Investigation Agents**. They find the root cause. You approve the fix. Lead the home page with this, and open every product overview with its website headline below, then one plain sentence on what the product does. Never paraphrase the headlines.

| Product | Website headline | Promise | How the overview introduces it |
|---|---|---|---|
| Resolve | Finds the root cause. In minutes. | Finds the root cause, proposes the fix. Every incident makes it smarter. | The Frontier Investigation Agent for production incidents |
| Review | Nothing breaks in production. | Catches what would break production. Proposes the fix. | The Frontier Investigation Agent for code changes |
| Cyber | Find the real vulnerabilities in your running app, and fix them. | Verified findings. Fix PRs. Only on apps you own. | The Frontier Investigation Agent for application security |
| Optimize | Pays only for what you use. | Finds the why behind every cost spike. Ships the fix as a merge request. | The Frontier Investigation Agent for cloud cost |
| Customize | Works the way your team works. | Your rules, runbooks and tools. You decide what runs alone. | How you shape the agents to your team |
| Automation | Put routine cloud ops on autopilot. | Routine checks run on a schedule or an event. Writes wait for your approval. | How you run the agents on a schedule or an event |
| OnCall | Every incident gets a room. | Every team shares one room. Incidents close faster. | Where agents and engineers work an incident together |

## Terminology (canonical → banned)

| Canonical | Banned |
|---|---|
| **Frontier Investigation Agents** (the core message: what CloudThinker is, on the home page and in every product overview, capitalized); AgenticOps (the method: field guide and tutorial only) | "Self-healing ops platform" or "Autonomous Cloud Operations" as the category, "intelligent OS for your cloud", "Multi-Agent System (MAS) orchestration", "AI DevOps platform" |
| Modules: Optimize · Review · Cyber · Resolve | `CostOps`, `Code Review`, `SecOps`, `App Pentesting`, `AppSec`, `Deep Response Engine`, `DRE`, Stack, or Infrastructure as product names |
| Manual / Auto (autonomy modes) | any 3- or 4-level autonomy model |
| `@agent #connection request` (both optional), or plain language | `@agent #tool instruction` as required syntax; `@agent [instruction] [#tool] [context]` |
| `#` = connection; `/` = skill | `#chart`, `#kb`, knowledge bases, saved commands, or presenting `#dashboard`/`#report` as picker tools |
| `@cloudthinker-ai` (bot) | `@cloudthinker` |
| Agents: **CloudThinker** (the built-in assistant, `@CloudThinker`), temporary subagents, and custom agents. Canonical home: `/guide/agents/overview` | Anna, Alex, Oliver, Tony, Kai as agents a customer picks or mentions; `@alex`/`@anna`-style prompts |
| CloudThinker Language (the syntax; page `/guide/commands`) | "Prompt" as a page title |
| Agentic loop: Detect → Analyze → Resolve → Validate — full explanation lives on `index.mdx` ONLY; elsewhere one sentence + link | re-explaining the loop |
| workspace, organization, connection, finding, recommendation, detection rule, run — lowercase mid-sentence | Capitalized Common Nouns |
| Name 3 example platforms + "and more" | "15+/10+/11+ platforms" counts |

## Style rules (enforceable)

1. **Headings**: frontmatter `title` in Title Case; all body headings in **sentence case**. Never `## **bold heading**`. Fixed section names: `Prerequisites`, `Setup`, `How it works`, `Troubleshooting`, `Next steps`, `Related`, `FAQ`, `You're done when…`.
2. **Voice**: second person, active, present tense. Steps imperative ("Click **Connect**"). Agents do things by name ("CloudThinker queries CloudWatch"), never "the system will".
3. **Sentences** ≤25 words target, split at 35. Paragraphs ≤4 lines, one idea each.
4. **Intro**: ≤2 sentences before the first `##`. No "Introduction"/"Overview" headings inside a page.
5. **Components**:
   - `Steps` only for actions the reader performs (2–8). Product-internal flows use ordered lists or tables.
   - `Tabs` only for mutually exclusive paths (provider/auth/OS).
   - `Accordion` only for Troubleshooting, FAQ, optional deep detail. Primary content in an Accordion is a defect.
   - `Card` must have `href` — a Card without a link becomes bullets or a table.
   - `CardGroup` max 1 per page (the closing block); exceptions: `index.mdx` (3), module overviews (closing + none elsewhere).
   - `Frame`: keep at least one screenshot per UI procedure when a current screenshot exists. Remove a screenshot that contradicts the current UI or canonical product name when no current replacement exists.
   - Callouts max 1 per section, 4 per page (Troubleshooting excluded). `Warning` only for data-loss/lockout/cost risk.
6. **Code blocks** (connection-page exemption: the de-facto `## Write access` H2 is an approved optional section on connection pages): prompts fenced ` ```text `, shell ` ```bash `, JSON ` ```json `. Prompt caps: 5 blocks per reference page, 4 per scenario, 2 per connection page, ≤3 prompts per block. Every prompt is plain language with a verifiable output; mention a custom agent or `#connection` only when the example needs it.
7. **Frontmatter**: `title` unique site-wide; `description` verb-first, 50–150 chars, states what the reader accomplishes, never restates the title.
8. **Endings**: every guide page ends with exactly one CardGroup — `## Next steps` (sequential content) or `## Related` (reference/concept), `cols={2}`, 2–4 linked cards. Exempt: `learn/aio/*`, `learn/aio-engineer/*`, `api-reference/*`.
9. **Links**: root-relative (`/guide/...`); first mention of another feature is a link, later mentions plain text.
10. **Marketing**: allowed ONLY in `index.mdx` "Why CloudThinker" (≤120 words) and one ≤80-word "why" paragraph per module overview. Banned everywhere and always: competitor comparison tables, third-party statistics, unsourced percentages, "democratizing/revolutionizing/game-changing".

## Page templates (hard body-word budgets; split the page rather than exceed 1.5×)

**(a) Site landing** (`index.mdx`, 700w): intro (1 sentence, canonical category; leads with frontier investigation agents — Resolve first, other modules as expansion) → `## Start here` (CardGroup, 3 cards) → `## Choose your goal` (CardGroup 4–6) → `## How CloudThinker works` (THE agentic-loop home, ~120w + diagram) → `## The four modules` (CardGroup 4) → `## Why CloudThinker` (1 paragraph ≤120w).

**(b) Module overview** (400–800w): intro ≤2 sentences → optional ≤80w "why" paragraph → `## How it works` (3–5 stages, ordered list/table + 1 Frame — NOT Steps) → `## What you can do` (table: capability | description | link) → optional `## Key concepts` (table) → `## Get started` (CardGroup 2–4).

**(c) Task/how-to** (500–1200w): intro ≤2 sentences → `## Prerequisites` (bullets, link don't re-teach) → one `##` + `Steps` per procedure (imperative titles, bold UI paths **Settings → Connections**, Frame per UI step, "**Success state:**" line when the outcome isn't obvious) → Tabs for provider forks → optional `## Troubleshooting` (Accordions: cause/check/fix) → `## Next steps`.

**(d) Concept** (600–1200w, model = approvals/approval-mode.mdx): intro definition ≤2 sentences → `## Why <concept>` (≤5 bolded bullets) → `## Turn it on` (short Steps only if a toggle exists) → 2–4 behavior H2s (decision tables over prose) → optional `## Examples` (max 2, contrasting) → optional `## FAQ` (≤6) → `## Related`. One stated behavior per fact — never two descriptions of the same mechanism.

**(e) Reference** (≤1500w): intro ≤2 sentences → canonical form in ONE code block + component table → reference H2s as tables (every enumerable thing is a table row) → `## Examples` (≤5 blocks) → `## Related`.

**(f) Connection guide** (500–1000w): intro (what agents can do + auth model, 1–2 sentences) → `## Prerequisites` → `## Setup` (Steps ending "shows a **Connected** status") → `## Connection details` (field table) → `## Required permissions` (minimal scopes + least-privilege Tip) → `## Agent capabilities` (table) → `### Verify the connection` (ONE ```text block) → `### Example prompts` (ONE block, ≤3 prompts) → `## Troubleshooting` (≥3 Accordions) → `## Security` (import `/snippets/connection-security.mdx` + ≤2 vendor-specific bullets) → `## Related` (2 cards).

**(g) Tutorial** (600–1200w): intro (end state + "~10 minutes") → `<Info>` What you'll need → Steps (3–7, each with "**Success state:**") → `## You're done when…` (checklist) → optional Troubleshooting → `## Next steps` (first card = next in sequence).

**(h) Scenario/use case** (600–900w): intro (concrete outcome) → `## The scenario` (≤100w) → `## Walkthrough` (Steps alternating do/see, ≤4 prompt blocks) → `## What made this work` (3–5 bullets linking to features) → `## Try it yourself` (CardGroup).

## Snippets

| Snippet | Use in | Replaces |
|---|---|---|
| `/snippets/prompt-syntax-basics.mdx` | quickstart, agenticops, agents, slack/teams | duplicated syntax explainers |
| `/snippets/autonomy-modes.mdx` | cloudkeepers, autonomous-agents, agents | wrong 3/4-level models |
| `/snippets/finding-statuses.mdx` | cloudkeepers, recommendations | contradicting status sets |
| `/snippets/connection-security.mdx` | all connection pages | per-page security boilerplate |

Import syntax: `import Snippet from '/snippets/name.mdx';` then `<Snippet />`. Rule: identical wording needed in 3+ pages and context-free → snippet; otherwise canonical page + link. Canonical single homes: agentic loop → index; syntax reference → `/guide/language`; skill file example → `/guide/skills/skill-format`; Optimize issue lifecycle → `/guide/cost-optimization/recommendations`.

## Rewrite algorithm (per page)

1. Read old page + matching template + this file. Classify: reader *does* → task; reader *learns behavior* → concept; reader *looks up* → reference.
2. Preserve exactly: verified facts (UI paths, field names, scopes, defaults, limits), current image paths + alt text, valid internal links, frontmatter `icon`, the file slug.
3. Drop: competitor tables, "The Problem" sections, stats, href-less Cards, Accordion-hidden primary content (promote to H2), invented scenarios beyond caps, restatements of other pages (link instead), the losing side of any contradiction (per Confirmed facts; keep the screenshot-backed version).
4. Write top-to-bottom against the template; grep your draft for every banned term before finishing.
5. Frontmatter last: unique title, verb-first description.

## Verifier checklist (mechanical)

- Banned strings: `How Existing Tools Compare`, `Suggest / Approve / Autonomous`, `notify → suggest`, `pilots`, `4.4M`, `96%`, `## **`, `democratiz`, bot `@cloudthinker ` (with space).
- Frontmatter titles unique (`grep '^title:' -r | sort | uniq -d`), descriptions 50–150 chars ≠ title.
- No `<Card ` without `href=`; ≤1 `<CardGroup` outside index/overviews; final H2 is `Next steps` or `Related`.
- ≤2 sentences before first `##`; sentence-case headings; prompt blocks ` ```text ` and within caps.
- Every retained `/images/` path resolves, and no retained screenshot contradicts the current UI or canonical product names.
- `mintlify broken-links` passes.

## Execution naming

Use **Self-hosted Sandboxes** for the feature and **self-hosted sandbox** for one of them, written in full. **Sandboxes** is the settings page that lists CloudThinker Cloud and the self-hosted ones. Don't use **Environments**, **Outposts**, or **Workers** as the feature name. Use **machine** for a connected host and **worker** for its background process. Keep **Run in**, **CloudThinker Cloud**, and existing CLI syntax and URLs. **Allow self-hosted sandboxes** controls customer-hosted execution; it does not disable CloudThinker Cloud.
