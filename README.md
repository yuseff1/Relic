# Relic

A local-first canvas for the things you want to see again.

Relic runs as a React and Vite application. See the [capability roadmap](docs/capabilities/README.md), [agent build loop](docs/capabilities/LOOP.md) and [progress tracker](docs/capabilities/PROGRESS.md) for the next implementation steps.

- [Master prompt](MASTER_PROMPT.md) · the original 22 sections
- [Agent rules](AGENTS.md) · required workflow and design corrections
- [Design](DESIGN.md) · dark canvas, spacing, typography, interaction and custom icons
- [Skills](SKILLS.md) · routing for the 39 included skills

## Google AI Studio

In [Build mode](https://ai.google.dev/gemini-api/docs/aistudio-build-mode), use **+ → Import from GitHub** and select **yuseff1/Relic**. Check that the editor can see AGENTS.md, DESIGN.md, MASTER_PROMPT.md and the skill files. If automatic instructions are unavailable, attach AGENTS.md as project context. GEMINI.md and .agent point to the same rules. Confirm the agent can open a specific SKILL.md before relying on skill discovery. A browser preview cannot verify native desktop integrations.

## Verify or restore

Run `node tools/check-relic.mjs` from the checkout. This dependency-free check catches missing catalog entries, incomplete prompt structure and common stock icon package references. Visual review and functional testing remain mandatory.

The project includes physical copies in .agents/skills, so normal checkouts need no installer. Use Git to restore missing files from the same commit, preserving local edits. To reinstall into a clean project directory with the same upstream revisions, use the commands below. Recheck the lockfile and both licenses before committing updates.

```sh
npx --yes skills@latest add https://github.com/emilkowalski/skills/tree/8191efe18fc813cc77854c0b7dc10960d18130fa --skill "*" --agent codex --copy -y
npx --yes skills@latest add https://github.com/jakubkrehel/skills/tree/db4bc36c5ad3689c880b638a9d97aefee2ce25d4 --skill "*" --agent codex --copy -y
```

[Emil Kowalski](https://github.com/emilkowalski/skills) · 22 skills · [MIT](.agents/LICENSE-Emil.txt)

[Jakub Krehel](https://github.com/jakubkrehel/skills) · 17 skills · [MIT](.agents/LICENSE-Jakub.txt)

The Interfaces-only design-system pair and enrollment-only AI for UI material are excluded.
