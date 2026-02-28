# How-to Plan Extension

When the agent starts a task, matches the prompt to relevant how-tos and injects planning guidance so the agent can update its plan accordingly.

## Locations

How-tos are loaded from (same structure as skills):

- Global: `~/.pi/agent/how-tos/`
- Project: `.pi/how-tos/`, `.agents/how-tos/`
- Settings: `howTos` array in settings.json (paths or directories)

## Folder Structure

```
how-tos/
├── refactor-auth/
│   └── HOW_TO.md
├── add-api-endpoint/
│   └── HOW_TO.md
└── setup-ci.md
```

- Direct `.md` files in the how-tos directory root
- Recursive `HOW_TO.md` files under subdirectories

## HOW_TO.md Format

```markdown
---
name: my-how-to
description: When to use this planning template. Be specific.
keywords: comma space separated keywords for matching
---

# Title

Plan:
1. First step
2. Second step
...
```

## Matching

The extension uses keyword overlap between the task prompt and how-to description/keywords. Relevant how-tos (up to 3) are injected before the agent runs.

## Usage

Add the extension to your config:

```json
{
  "extensions": [".pi/extensions/how-to-plan"]
}
```

Or install the plan-mode package which can include how-to-plan. Create how-tos in `~/.pi/agent/how-tos/` or `.pi/how-tos/` and the agent will use them when starting similar tasks.
