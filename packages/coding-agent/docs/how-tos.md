# How-tos

How-tos are planning templates that guide the agent when creating plans. When the agent starts a task, relevant how-tos are matched and injected so the agent can update its plan accordingly.

## Locations

How-tos are loaded from:

- Global: `~/.pi/agent/how-tos/`
- Project: `.pi/how-tos/`, `.agents/how-tos/` in cwd
- Settings: `howTos` array with files or directories (when passed to `loadHowTos`)

## How It Works

1. At task start, the how-to-plan extension loads how-tos from the above locations
2. The task prompt is matched against each how-to's description and keywords using keyword overlap
3. Up to 3 relevant how-tos (above similarity threshold) are injected as planning guidance
4. The agent receives the guidance before creating its plan and can adapt the template steps

## Folder Structure

Same structure as skills:

```
how-tos/
├── refactor-auth/
│   └── HOW_TO.md
├── add-api-endpoint/
│   └── HOW_TO.md
└── setup-ci.md
```

Discovery rules:

- Direct `.md` files in the how-tos directory root
- Recursive `HOW_TO.md` files under subdirectories

## HOW_TO.md Format

```markdown
---
name: my-how-to
description: When to use this planning template. Be specific so matching works well.
keywords: comma space separated keywords for matching
---

# Title

Plan:
1. First step description
2. Second step description
...
```

### Frontmatter

| Field         | Required | Description                                              |
|---------------|----------|----------------------------------------------------------|
| `name`        | No       | How-to name. Defaults to parent directory name.          |
| `description` | Yes      | When to use. Used for similarity matching. Max 1024 chars. |
| `keywords`    | No       | Extra keywords to improve matching.                      |

## Extension

Enable the how-to-plan extension:

```json
{
  "extensions": [".pi/extensions/how-to-plan"]
}
```

The extension is in `examples/extensions/how-to-plan/`. Copy it to `.pi/extensions/` or add the path to settings.

## Example

**~/.pi/agent/how-tos/refactor-auth/HOW_TO.md:**

```markdown
---
name: refactor-auth
description: Plan for refactoring authentication to support OAuth or new providers
keywords: auth oauth refactor authentication login signup jwt token
---

# Refactoring Auth to OAuth

Plan:
1. Audit existing auth flow and identify integration points
2. Add OAuth provider configuration (client ID, secret, redirect URIs)
3. Implement OAuth callback handler and token exchange
4. Update login UI to offer OAuth option alongside existing auth
5. Add token refresh and session handling for OAuth tokens
6. Migrate existing users (if needed) and test all flows
```

When you prompt "refactor auth to add Google OAuth", the agent receives this template and can adapt it to the current task.
