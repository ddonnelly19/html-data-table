# html-data-table

[![selftest](https://github.com/ddonnelly19/html-data-table/actions/workflows/selftest.yml/badge.svg)](https://github.com/ddonnelly19/html-data-table/actions/workflows/selftest.yml)

A standard for single-file, self-contained HTML data tables, packaged as an agent skill ([`SKILL.md`](SKILL.md)) with a ready template, a build script and a self-test.

![The planets example table](docs/screenshots/table.png)

| Details panel | Compare | Histogram | Phone |
|---|---|---|---|
| ![Details](docs/screenshots/details.png) | ![Compare](docs/screenshots/compare.png) | ![Histogram](docs/screenshots/histogram.png) | ![Phone cards](docs/screenshots/mobile.png) |

(Screenshots come from `npm run screenshots`; rerun it after a UI change and commit the images.)

**Example:** build [`examples/planets/planets.html`](examples/planets/planets.html) and open it in a browser.

**Second example:** [`examples/orders/`](examples/orders/spec.json) is a synthetic 5,000-row order book (money, ISO dates, 24 countries and 12 categories, source disagreements, virtualized rows). `npm run example:orders` generates the data (`gen.js`, fixed seed) and builds `examples/orders/orders.html`; neither generated file is committed.

**Several sources:** [`examples/multisource/`](examples/multisource/datapackage.json) merges two synthetic station networks (JSON and CSV, different field names and units) with `merge.js`. The input is a Frictionless Data Package; every value keeps Wikidata-style statements with references, survivorship rules pick the shown value, unmapped fields are reported, and `--prov` exports W3C PROV-O. `npm run example:multisource` builds `examples/multisource/stations.html`. The model is described in [`docs/data-model.md`](docs/data-model.md). `node packages/model/schema-from.js model.xml|model.cds [Entity]` writes the merged resource's Table Schema from an OData `$metadata` document or a CAP CDS model ([`examples/schema-from/`](examples/schema-from/)).

## What every table gets
- Sort (Shift+click for multi-column sort), per-column filters (multi-select for categories; `>7`, `<=5.5`, `6-8` for numbers), global search; one bar above the table holds the quick-filter toggles and a removable chip for every other active filter and sort key (flagged when its column is hidden)
- Column picker with column tags (show or hide columns by tag; make your own tags, or edit and hide the table's own), drag-to-reorder headers, all remembered per table
- Sticky header, filter row and summary row (average and min–max of the shown rows); freeze 0–4 left columns
- Date columns: readable dates, range and relative filters (`2026-01-01..2026-03-31`, `<30d`), a histogram by day, month or year
- Number cells tinted by value band; a histogram popup on number headers and a value breakdown (count and share) on choice headers; click a bar to filter
- Live data: `config.source` fetches JSON, NDJSON or CSV from a URL when the page opens, mapped like a data-package source, with the built-in rows as the fallback
- Default view: star a saved view to open with it (a `#view=` link wins), or set `config.defaultView`
- Row details side panel, compare up to 4 rows side by side
- Shareable views: the whole view is in the URL; save named views
- Export ▾ CSV / JSON / Markdown of exactly what's shown
- Big tables: above 3,000 shown rows only the rows in view are in the page (virtualized, `CONFIG.virtual` / `virtualAbove`), so 50,000 rows stay fast, in the table and in cards
- Display ▾: theme (auto / light / dark) and row density (comfortable / compact), remembered per table and carried in the view link
- Cards: under 700 px wide (or any width, from Display ▾ Layout: Auto / Table / Cards) each row becomes a card with the identity columns as its title; sort buttons and a Filters sheet replace the header rows; tap a card for details
- Print / Save as PDF prints the title, freshness line, active-filter chips, notes and exactly the shown rows and columns, in landscape, shrunk (down to 50%) so the shown columns fit the page on one line each, with the header row repeated on each page
- Provenance: per-row source links, status, cells where sources disagree, data-as-of and per-row "last checked" dates
- Data window (**Data**, or `p`) for rows that carry statements: what each source gave and how much of it is shown, how each column is made, a trace from any value back to the source record, problems, and an editor for the merge settings ([docs/data-model.md](docs/data-model.md#data-window))
- Keyboard shortcuts (`?` lists them) and full keyboard use of rows, headers and dialogs; WCAG AA contrast in light and dark, checked with axe-core in the self-test

**Downstream tables:** CI can rebuild tables in other repositories with each change and report what breaks ([docs/downstream.md](docs/downstream.md)).

**How it all fits:** [docs/how-it-works.md](docs/how-it-works.md) has the diagrams (pipeline, merge, provenance, extract cache, browser). [docs/etl-frameworks.md](docs/etl-frameworks.md) explains why the pipeline doesn't use an existing ETL framework.

## Layout
- `packages/feed/`: the source contract. The table reads data as an OData v4 feed (`$metadata` plus `<Set>.json`), the form the crawler's `openapi --feed` writes. `feed.js` reads and writes feeds, with provenance as `hdt` instance annotations. `schema-from.js` turns OData or CAP CDS models into Table Schema fields, and `mapping.js` handles field mapping and units. See [docs/source-contract.md](docs/source-contract.md).
- `packages/multisource/`: the multi-source data model. It merges sources (files, snapshots or feeds) with survivorship and per-value provenance (`merge.js`), and writes PROV-O, the merged feed (`odata.js`), the data management page (`manage.js`) and the JSON schemas. It has no table code. See [docs/data-model.md](docs/data-model.md).
- `packages/table/`: the table UI. It holds the template, `build.js` (a feed, or a spec and rows, into one page), `from-feed.js` (feed to columns and rows), `validate.js` and the browser self-tests. It uses only `feed`.
- `packages/extract/`: the extract step. `save()` writes each source as a snapshot file and records how it was fetched (`x-fetch`) in the Data Package, plus `get`, `pool` and `importFrom` helpers. Source-specific fetchers stay in the project that owns the table. See [packages/extract/README.md](packages/extract/README.md).
- Root: the `merge.js` command (runs `multisource`, then builds the table from the merged feed), the skill and plugin files, `examples/`, `docs/` and CI.

## Use
```sh
node packages/table/build.js examples/planets/spec.json examples/planets/data.json out.html
npm install            # installs Playwright and axe-core for the self-test
npx playwright install chromium
node packages/table/selftest.js out.html --shots shots/
```
GitHub Actions runs `npm run test:ci` on every push and pull request and uploads the screenshots as the `selftest-shots` artifact. A second job runs the same tests in Firefox and WebKit (`HDT_BROWSER=firefox npm run test:browsers`). PDF output is only checked in Chromium. Every self-test is listed once, in [`scripts/test.js`](scripts/test.js), which all three npm scripts run; it starts by checking that every version field matches `package.json`.
`spec.json` holds the title, subtitle, notes, `config` and `cols`; `data.json` is a list of row objects. Field reference: [`reference/columns.md`](reference/columns.md) and [`reference/config.md`](reference/config.md); every feature: [`reference/features.md`](reference/features.md).

## As a Claude Code plugin
The repo is its own plugin marketplace, so the skill installs straight from GitHub, with the table package (`packages/table/`: `template.html`, `build.js` and the self-tests) the source contract (`packages/feed/`) and the multi-source package (`packages/multisource/`):
```
/plugin marketplace add ddonnelly19/html-data-table
/plugin install html-data-table@html-data-table
```
Claude then uses the skill on its own when you ask for an HTML data table, or you can call it as `/html-data-table:html-data-table`. To get a newer release, run `/plugin marketplace update html-data-table` (the plugin is pinned to the `version` in `.claude-plugin/plugin.json`, so changes reach installs when a release raises it). Remove it with `/plugin uninstall html-data-table@html-data-table`.

The build script needs only Node. The self-test also needs Playwright and axe-core, which a plugin install doesn't include; run `npm install` and `npx playwright install chromium` in a clone of this repo to use it.

Without the plugin system, copy this folder to `~/.claude/skills/html-data-table/`. The plugin in this repo is the source of the skill; there is no separate claude.ai copy to keep in sync.

## License
MIT
