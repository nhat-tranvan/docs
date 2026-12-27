#!/usr/bin/env python3
"""Copy the Public API spec into api-reference/ with short page URLs and titles.

The backend spec is the source of truth. Its summaries read well in the CLI
(`Read the calling token: user, scopes, ...`) but make long Mintlify slugs. This
adds an `x-mint` block per operation: the URL comes from the operationId
(`chat.runs.create` -> /api-reference/chat/runs-create) and the page title is the
summary before its first colon. Each page names the permission it needs and the
lowest workspace role that has it, and snippets/api-areas.mdx lists the areas from
the spec tags for the overview. ROLES mirrors `ROLE_PERMS` in the backend's
`app/core/authz.py`; the script stops on a permission it doesn't know.

Usage: python3 scripts/sync-openapi.py <path to public-v1.json>
  e.g. git -C ../../ct show origin/develop:backend/app/features/public_api/spec/public-v1.json > /tmp/x.json
"""

import json
import sys
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "api-reference" / "openapi.json"
AREAS = OUT.parent.parent / "snippets" / "api-areas.mdx"
METHODS = {"get", "post", "put", "patch", "delete"}
SKIP_AREAS = {"token"}  # a utility call, not a product area


# Lowest role that holds each permission a public operation uses.
ROLES = {
    "Viewer": {
        "agent_policy:view", "agents:view", "appsec:view", "code_review:view",
        "connectors:view", "costops:view", "incidents:view", "operate:view",
        "pulse:view", "webhooks:view",
    },
    "Developer": {"appsec:run", "chat:stream", "code_review:resolve", "signals:create"},
    "Admin": {
        "agent_policy:edit", "connectors:edit", "guardrails_workspace:edit",
        "incidents:edit", "webhooks:manage",
    },
    "organization Admin": {"org:billing:view", "org:view"},
}
# Descriptions that name a server setting instead of the behavior.
DESCRIPTION_FIXES = {" (governed by PUBLIC_API_CONNECTION_WRITE_ENABLED)": ""}


def permission_line(permission: str | None) -> str:
    if permission is None:
        return "**Permission:** none. Any valid token can call this."
    role = next((name for name, perms in ROLES.items() if permission in perms), None)
    if role is None:
        sys.exit(f"unknown permission {permission}: add it to ROLES from app/core/authz.py")
    return (
        f"**Permission:** `{permission}`. **Lowest role:** {role}. "
        "See [API Tokens](/guide/api/tokens#roles-and-permissions)."
    )


def short_title(summary: str) -> str:
    return summary.split(":", 1)[0].rstrip(".").strip()


def href(operation_id: str) -> str:
    tag, *rest = operation_id.split(".")
    return f"/api-reference/{tag}/{'-'.join(rest)}"


def main() -> None:
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    raw = Path(sys.argv[1]).read_text()
    for old, new in DESCRIPTION_FIXES.items():
        raw = raw.replace(old, new)
    spec = json.loads(raw)
    seen: set[str] = set()
    first_page: dict[str, str] = {}
    for path_item in spec["paths"].values():
        for method, op in path_item.items():
            if method not in METHODS:
                continue
            url = href(op["operationId"])
            if url in seen:
                sys.exit(f"duplicate page URL {url}")
            seen.add(url)
            title = short_title(op["summary"])
            op["x-mint"] = {
                "href": url,
                "metadata": {"title": title, "sidebarTitle": title},
                "content": permission_line(op.get("x-permission")),
            }
            first_page.setdefault(op["tags"][0], url)
    OUT.write_text(json.dumps(spec, indent=2, ensure_ascii=False) + "\n")
    rows = [
        f"| [{tag['name'].capitalize()}]({first_page[tag['name']]}) | {tag['description'].rstrip('.')} |"
        for tag in spec["tags"]
        if tag["name"] in first_page and tag["name"] not in SKIP_AREAS
    ]
    AREAS.write_text("| Area | What it does |\n| --- | --- |\n" + "\n".join(rows) + "\n")
    print(f"{len(seen)} operations -> {OUT.relative_to(OUT.parent.parent)}; {len(rows)} areas -> {AREAS.relative_to(AREAS.parent.parent)}")


if __name__ == "__main__":
    main()
