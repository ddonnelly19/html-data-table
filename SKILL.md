---
name: html-data-table
description: Use when building any HTML data table or table-based page, to apply the standard table features and data-provenance rules and start from the bundled template.
---

# HTML data table standard

Apply all of this unless the user says otherwise for a specific table. Files named below sit beside this SKILL.md (installed as a Claude Code plugin, that folder is `${CLAUDE_PLUGIN_ROOT}`; the repo is github.com/ddonnelly19/html-data-table).

## How to build
1. Draft a spec from the data: `node packages/table/build.js --init data.json > spec.json`. It guesses column types, identity columns and tags, and notes its guesses on stderr. Check each guess.
2. Edit the spec: `title`, `subtitle`, `notes`, optional `links` ([{href, text, tip, newTab}]: buttons beside the title), `config`, `cols` and `meta`. Field reference: [reference/columns.md](reference/columns.md) (column flags) and [reference/config.md](reference/config.md) (`config`, live rows, toggles). Missing text values are `"—"` in the data, missing numbers `null`, empty lists `[]`.
3. Build: `node packages/table/build.js spec.json data.json out.html` (from an OData feed, such as the crawler's: `--feed <dir|Set.json> [--view view.json] out.html`; see [docs/source-contract.md](docs/source-contract.md)). It checks the spec and rows first and stops with a list of problems (for example text in a number column); fix them rather than working around the check.
4. Test: `node packages/table/selftest.js out.html --shots <dir>` (headless Chromium via Playwright) and look at the screenshots. It must say ALL PASSED with no console errors. The build needs only Node; the self-test also needs `playwright` and `axe-core` (`npm install` and `npx playwright install chromium` in a copy of the repo if they are missing).

Deliver one self-contained HTML file (inline CSS/JS, data embedded). No separate Markdown copy. If a build script generates the page, put every feature in the template and have the script emit the fields it needs, so a rebuild keeps them. Back up the old template, script and page before replacing them. Examples: `examples/planets/` (small, sourced) and `examples/orders/` (5,000 synthetic rows: money, dates, many categories).

## Data rules
- Keep incomplete rows; show missing values as "—".
- Use only official or source designations for columns and categories. Never invent groupings.
- Cite sources per row (`src: [{n, u}]`). Mark provenance: which source each value came from, and verified across sources vs single-source (status column with a note).
- Show source disagreements on the cell: `dis: {colKey: [{s, v}]}` plus `disShown` (the source of the shown value, or `{col: source}`).
- Freshness: `META = {asOf, sources: {name: fetch date}}` and a per-row `chk` (latest fetch date among the row's sources, a hidden "Last Checked" column). Use real fetch dates only.
- Several sources for the same items: describe them as a Frictionless Data Package and build with `merge.js`, which does survivorship, statements, provenance and a data management page. See [reference/multisource.md](reference/multisource.md) and `docs/data-model.md`.
- Don't present guesses as data; say in the notes what is inferred. The notes under the table explain every legend, color key and status label.

## Features
All are built into the template; keep them when adapting it. In short: multi-key sort; per-column filters (choice lists, number ranges, dates) and global search with filter chips; column picker with tags, reorder and freeze; heat tints; histogram and breakdown popups; summary row; row details, Compare and starred rows; Export (CSV, JSON, Markdown); views in the URL and saved views; live rows fetched at open (JSON, NDJSON, CSV, OData with paging); parent/child rows; virtual rows for big tables; theme, density and Cards layout for phones; print; keyboard shortcuts; WCAG AA in light and dark. Details and the rules each one carries: [reference/features.md](reference/features.md).

When adding status or tag colors, keep text readable in both themes, and check custom colors under a forced theme as well as the system one. Pick `idCols` that make a good card title.
