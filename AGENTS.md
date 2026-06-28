# AGENTS.md — social-posting

Instructions for AI coding agents working in this repository.

## gstack (recommended)

This project uses [gstack](https://github.com/garrytan/gstack) for structured AI-assisted workflows in Cursor.

**Verify install:**

```bash
test -d ~/.cursor/skills/gstack/bin && echo "GSTACK_OK" || echo "GSTACK_MISSING"
```

If `GSTACK_MISSING`, install once:

```bash
git clone --depth 1 https://github.com/garrytan/gstack.git ~/.cursor/skills/gstack
cd ~/.cursor/skills/gstack && ./setup --team
```

Then restart Cursor.

**Browse:** use the `/browse` skill (gstack headless Chromium). Do not use `mcp__claude-in-chrome__*` tools.

**Paths:** skills live in `~/.cursor/skills/`; runtime assets in `~/.cursor/skills/gstack/`.

### Available skills

`/office-hours` · `/plan-ceo-review` · `/plan-eng-review` · `/plan-design-review` · `/plan-devex-review` · `/design-consultation` · `/design-shotgun` · `/design-html` · `/autoplan` · `/review` · `/investigate` · `/design-review` · `/devex-review` · `/qa` · `/qa-only` · `/scrape` · `/ship` · `/land-and-deploy` · `/canary` · `/benchmark` · `/browse` · `/open-gstack-browser` · `/setup-browser-cookies` · `/setup-deploy` · `/setup-gbrain` · `/document-release` · `/retro` · `/codex` · `/cso` · `/careful` · `/freeze` · `/guard` · `/unfreeze` · `/gstack-upgrade` · `/context-save` · `/context-restore` · `/learn` · `/health` · `/plan-tune`

## Skill routing

When the user's request matches an available gstack skill, read and follow that skill's `SKILL.md` from `~/.cursor/skills/<skill-name>/`. When in doubt, use the skill.

| Request pattern | Skill |
|-----------------|-------|
| Product ideas, brainstorming, "is this worth building" | `/office-hours` |
| Strategy, scope, ambition, "think bigger" | `/plan-ceo-review` |
| Architecture review, "does this design make sense" | `/plan-eng-review` |
| Design system, brand, visual identity | `/design-consultation` or `/plan-design-review` |
| Developer experience of a plan | `/plan-devex-review` |
| Full review pipeline | `/autoplan` |
| Bugs, errors, broken behavior | `/investigate` |
| QA, test the site, "does this work" | `/qa` or `/qa-only` |
| Code review, check the diff | `/review` |
| Visual polish on a live site | `/design-review` |
| Ship, deploy, create PR | `/ship` or `/land-and-deploy` |
| Save / resume progress | `/context-save` / `/context-restore` |
| Security audit | `/cso` |
| Web browsing, screenshots, dogfooding | `/browse` |
