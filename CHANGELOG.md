# Changelog

When the template or skill changes in a release, raise the version in `package.json`, `.claude-plugin/plugin.json` and `packages/*/package.json` and add an entry here (`scripts/check-versions.js`, the first step of `npm test`, fails if one is missed). Plugin installs are pinned to that version, so they pick up template or SKILL.md changes only after the bump (`/plugin marketplace update html-data-table`). Once the bump is on main, the release workflow (`.github/workflows/release.yml`) tags that commit and publishes a GitHub release with its entry from this file.

## 1.35.0 (2027-01-01)

### Added
- `crop` for `img` columns: a thumbnail of each row's spot on one shared picture, such as a map, cut out around the position in another column and marked with a dot. The details panel shows up to 6 spots, and clicking one opens a larger view.

## 1.34.1 (2027-01-01)

### Fixed
- With `config.linkTo`, an item's note that is only a position (the whole note matches a pattern) is no longer shown on hover or in the details panel. It still decides where the link opens, and exports keep it.

## 1.34.0 (2027-01-01)

### Added
- `x-map` option `itemLink` also takes a pointer, for items that open another address than their record's.
- `x-map` option `itemNote` (a pointer), next to `itemLink`: each item of a list field carries that value as its note, shown on hover and in the details panel.
- `config.linkTo` patterns are also tried on an item's note, so a link can open a page of its own and still follow the choice by the position in its note. A link already on the chosen site keeps its own address, such as a marker's page, instead of becoming a plain position.

## 1.33.0 (2027-01-01)

### Added
- `config.linkTo`: a choice in Display ▾ of where links that hold a position open, for example one of several maps. It is remembered per table and carried in the view link; exports keep the original addresses.

### Fixed
- On a phone, the Columns, Views and Display menus fit the screen instead of running off its right edge.

## 1.32.0 (2027-01-01)

### Added
- Column option `valueLinks` (`{"<value>": [{"t", "url"}]}`): links shown under a text value in the table, cards and details panel, for a category that has a page or a map spot. The value stays plain text, so its choice filter, grouping and exports don't change.

## 1.31.0 (2027-01-01)

### Fixed
- A list column's item links survive the feed: `merge.js --odata` (and `result.feed()`) writes them as `<prop>@hdt.items` (`[{url, note}]` or `null` per item), and a page that loads the feed, or `fromFeed`, puts them back. Before, a live page showed list items such as map markers and places as plain text.

## 1.30.0 (2027-01-01)

### Changed
- A `wide` text cell shows at most 3 lines in the table, with the whole text on hover and in the details panel, cards and print, so one long description no longer makes its row 200px tall.
- `wide` now wraps list columns too (each item still on its own line, the column kept at least 260px), where before it only wrapped plain text columns and a long list item widened the whole column.
- The **Sources** column wraps its links (at least 420px wide, so most rows take 2 or 3 lines) instead of running the table wide. Virtual scrolling still keeps every cell on one line.

### Fixed
- The page itself no longer scrolls sideways when a picture column has a row with no picture: that cell's hidden "No image" label was positioned against the page, not the cell, so with many columns shown it sat thousands of pixels to the right.

## 1.29.0 (2026-12-26)

### Added
- The **Map** form in **Edit settings** lists the source's fields, with a sample value, the type, how many records have a value and which columns already use the field. Fields named like the column come first, then unused ones; typing filters the list, and picking a field fills in the pointer (#212).
- A pointer that no record of the source has gives a warning in the form, with the closest field, and a mark in the field mapping. It can still be saved.
- The merge report has `fields` for each source: every field its records have, with the count, first sample and type.

### Fixed
- The self-test passes on a table whose first columns include a picture: it searched for the picture's address and clicked the picture to open the row (#213).

## 1.28.1 (2026-12-26)

### Fixed
- A list cell's "+N more" in a selected row now has enough contrast in the light theme (it was the muted text color on the row's accent tint, under 4.5:1).

## 1.28.0 (2026-12-26)

### Added
- Value rules: `merge.js` checks the Table Schema `constraints` of the merged table's fields (`minimum`, `maximum`, `exclusiveMinimum`, `exclusiveMaximum`, `minLength`, `maxLength`, `pattern`, `enum`, `required`, `unique`). Every source's value is checked after unit conversion, and what breaks a rule is reported with its source, row and original text. Values are not changed or dropped.
- The data management page shows each field's rules, lists what breaks them under **Value and key problems** with a link to the row, and changes them in **Edit field**; the preview counts what a new rule would catch.
- The merge report has `issues` for the merged table (computed and combined values, `required`, `unique`), beside each source's.

### Changed
- `constraints` were ignored before. One that does not fit its field's type, or that the merge does not check (`jsonSchema`), now stops the merge with a message.

## 1.27.0 (2026-12-25)

### Changed
- The data management page and the provenance viewer are one **Data** window in the table, with tabs **Sources**, **Columns**, **Values** and **Problems**, and **Edit settings** across them. The button beside the title, **Explore data** and `p` all open it, and links between settings, flows and values stay in it.
- The window loads `manage.html` when it is first needed. That file still works on its own and is still where the settings live; if it cannot be loaded, Sources and Columns show the counts from the table's own statements.
- `merge.js` names the button **Data** (it was Data management).

### Added
- `build(spec, rows, undefined, {manage: html})` keeps the data management page inside the table page, so one file holds both. `#manage` and `#manage/<id>` in the address open it. Pages that embed it with their own script keep working as before.
- **Edit settings** changes how a field is shown: as a number, an ID, a year or a currency, its decimals, summary figure and best value, hidden by default, or wrapped. **Edit field** in the field mapping opens the form, which also has the type; the key field's type can be changed too.
- `id: true` for a column whose numbers name something: no thousands separator, average, range, best value or heat tint.
- The data management page shows how many values each source gave and how many are shown, per source and per column.

### Fixed
- Column flow and conflict lists write years and ids without a thousands separator (`group: false`), as the table does.

## 1.26.0 (2026-12-25)

### Added
- **Column flow** on the data management page: a diagram of how one column is made. Each source has a lane with the field it is read from and each step that changes it (translate, look up, convert unit, round and so on), then the rules that pick the shown value; a formula column shows its inputs. An example row's value is shown after every step, and the diagram follows your edits. Without the preview sample (`--preview 0`) it shows the steps only.
- **Column tags in Edit settings**: add or remove a column's tags in the field mapping, or in the form that adds or edits a field. The table picks them up after the next `merge.js` run.
- Links to a column's flow (`manage.html#flow-<name>`): **Flow** in the field mapping, **flow** and **Column flow** in the table's provenance viewer.

## 1.25.1 (2026-12-24)

### Fixed
- The data management page's preview showed no rows when the table's first identifying column was not the join key.
- The preview failed on feed sources that take their fetch date, key, fields or units from the feed.
- Editing a mapping of a feed source that left its mapping to the feed dropped its other fields from the downloaded package.

## 1.25.0 (2026-12-24)

### Added
- The data management page is an ETL editor: in **Edit settings**, add, edit and remove merged fields and formulas, deprecate values, and add sources from JSON, CSV, TSV or NDJSON files.
- A **Preview** merges your edits in the page on a sample of records and lists what changes before you run merge.js.
- `merge.js --manage` takes `--preview rows` (default 50). The page now embeds that many rows' source records; `--preview 0` leaves them out.

## 1.24.0 (2026-12-24)

### Added
- `fromRecords` in `feed.js` turns a source's records into an OData feed, and `ex.feed()` or `save`'s `feed` option does it in the extract step, so projects no longer need their own converter.
- A feed records the conversion as `@hdt.convert`; merge.js reads it as `x-convert` and PROV-O shows it as an activity between the fetch and the merge.

### Fixed
- `writeFeed` writes a set's `fetch` as `@hdt.fetch`; it was dropped.

## 1.23.0 (2026-12-24)

### Added
- The provenance viewer links to a column's settings on the data management page: **settings** beside each column in the overview, and **Column settings** under a trace. It lands on the column's field mapping row, which links to its rules. The page is found from `config.manage`, or the header link to `manage.html` or `#manage`.
- `#provenance={"col","kind","src","q"}` on a table's address opens the viewer on those values.
- More links between the pages. The viewer links each source and the merge rules on the data management page, and has a **Data management** link. That page links a source's matched count, a field's **Values**, each mapping's row count and each deprecated row to the viewer. The row details panel has **Trace values**.

### Changed
- The data management page no longer lists every conflicting value when it has a table page: it shows the count per column, and each count opens those values in the table's provenance viewer, which has no 1,000-row cap. Fields that are not table columns, and a management page without a table, keep the list. The counts now include fields that are never flagged in the table (`flag: false`), as the list did.

## 1.22.0 (2026-12-24)

### Added
- **Provenance viewer.** Tables whose rows carry statements (`claims`: pages from `merge.js`, a merged feed, or live rows) have an **Explore provenance** button beside the data date (or press `p`). *Overview* shows, per source and per column, how many values each source gave, how many are shown, not shown or deprecated, where sources differ, and how each source was fetched. Every count opens the values behind it. *Values* is a searchable list with source, column and kind filters; picking a value traces it from the shown cell, through why it won, to each source's record, field and original text. Computed values link to their inputs. **Source values** has a **Trace** button per field. The viewer reads the statements already in the page and never downloads the PROV-O document.
- `merge.js` writes `meta.sourceInfo`: each source's address and fetch record (`x-fetch`, with at most three endpoints and their count), so the viewer can show them. It travels in `@hdt.meta`, so live pages get it too.

## 1.21.1 (2026-12-24)

### Fixed
- The **Provenance (PROV-O)** link works on a page published as a claude.ai artifact. The viewer serves an artifact's files only to the page itself, so opening the document in a new tab failed. There, the click now fetches it and saves it as `<fileName>-provenance.json` through the `downloads` capability, like Export (the viewer does not accept `.jsonld`). When that capability is unavailable, the link is plain text. Everywhere else it still opens in a new tab.

## 1.21.0 (2026-12-22)

### Added
- `config.source.cache` sets the fetch cache mode for every request the loader makes (`default`, `no-store`, `reload`, `no-cache`, `force-cache`). The default stays `no-store`. With `default`, a page that loads many files (a `manifest`) reuses the browser's copy while the server's `Cache-Control` allows it and revalidates with `ETag` after that.

### Fixed
- Live rows now keep the key a column's `link` names. A column with `link: "url"` shows the value as a link when its row has `url`, but `mapRows` only copied column values, so live rows lost the link targets (built rows were fine). The key is mapped like a column (same property name, or `source.fields[name]`).

## 1.20.0 (2026-12-22)

### Added
- Live rows from many files. `config.source.manifest` (instead of `url`) is a JSON list of files; the page fetches each one (`concurrency`, default 12; one retry; progress in the banner), reads it, and joins the records. `source.transform` names a function in `window.HDT_TRANSFORM` that turns one file into records, for data a JSON Pointer cannot map (a page script added with `build.js --script file.js` or the `scripts` option of `build()`). `source.onError: "skip"` shows the files that loaded and warns about the rest; the default still refuses the load and shows the saved copy.
- `source.provenance: false` skips the per-value statements on live rows (less memory and time for large single-source tables).
- `{count}` in the subtitle follows the loaded row count on a page with `config.source` (it showed the saved copy's count).

## 1.19.0 (2026-12-20)

### Added
- Live pages keep a feed's provenance. With `config.source` on an OData feed that `merge.js --odata` wrote, each row keeps its own statements (`<prop>@hdt.claims`), sources, disagreements, last checked date and status note. So Source values, the details panel and compare show every source, as on a built page. `@hdt.meta` sets the data date and source names.
- The data date line shows a feed's fetch record (`@hdt.fetch`: "fetched by crawler 1.8.0 (GET …)", with the endpoints and times as its tooltip) and a **Provenance (PROV-O)** link from `@hdt.provenance`, resolved against the feed's URL. `build.js --feed` carries `@hdt.fetch` into `meta.fetch` and uses its end date as the data date when the feed has none.

## 1.18.0 (2026-12-20)

The repository is split by job, and the table reads source data one way: as an OData v4 feed, the form the crawler's `openapi --feed` writes. See [docs/source-contract.md](docs/source-contract.md).

### Changed
- Packages: `packages/feed` (the source contract: `feed.js` reads and writes feeds, `mapping.js`, `schema-from.js`), `packages/multisource` (merge, survivorship, statements, PROV-O, the merged feed, the data management page; was `packages/model` plus `manage.js`) and `packages/table` (the UI: template, `build.js`, `from-feed.js`, `validate.js`, the loader). The table and multisource packages don't depend on each other. The `html-data-table/merge.js`, `build.js`, `extract.js`, `validate.js`, `schema-from.js`, `odata.js` and `manage.js` imports are unchanged; `feed.js` and `from-feed.js` are new.
- `merge.js` builds the page from the merged feed (`res.feed()` plus `res.view`, read by `from-feed.js`), so a merged page and a page from one crawler feed are built the same way. The page is the same as before: a self-test checks that the feed gives back exactly the spec and rows `merge()` returns, which stay for existing callers.
- `--odata`: the merged set carries every value's statements (`<field>@hdt.claims`), sources, last checked, disagreements and the status note as `hdt` instance annotations, and the status field; it also writes `prov.jsonld` (PROV-O) into the folder and links it (`@hdt.provenance`).

### Added
- `node packages/table/build.js --feed <dir|Set.json> [--view view.json] out.html`: build a page from a feed (`$metadata` or `$metadata.xml`, `@odata.nextLink` pages), with an optional view for title, notes, config and column flags.
- Sources as feeds: a source resource with `"format": "odata"` and `path` to an entity set. Its `$metadata` fills in `x-map.key`, same-name field mappings and unit conversions (`Measures.Unit`), and the merged schema when it has no fields; its `@hdt.fetch` and `@hdt.provenance` fill in `x-fetch`, `x-retrieved` and the new `x-prov` (linked from the PROV-O export with `rdfs:seeAlso`). Example: [`examples/feed/`](examples/feed/datapackage.json), two feeds merged with no field mapping.
- CI: `.github/workflows/downstream.yml` rebuilds tables in other repositories with the code under test, runs their tests, the page self-test and a load check, and reports on the pull request (or in an issue for main). Tables are listed in the `DOWNSTREAM_TABLES` repository variable; see [docs/downstream.md](docs/downstream.md).

### Fixed
- `selftest.js` runs on any built table, not just the planets example: the chip bar check needs quick filters only when the page has them, and the multi-select filter check picks a visible column (with #185, which fixed the Group by range and `better: "low"` checks).


## 1.17.0 (2026-12-19)

### Added
- Data management page: **Edit settings** edits field mappings (a form per field × source, checked as you type), source priority, trust and staleness, and survivorship rules, and maps an unmapped source field in one step. **Your changes** lists every edit, kept in the browser until you download the edited `datapackage.json` (artifact viewer downloads supported), copy it or discard it; the next `merge.js` run applies it (#183).
- Summary row: a select in each number cell picks its figure: average with min–max, sum, median, min or max. Column flag `agg` and `config.summary` set the default; the choice is kept per table and carried in view links (`ag`), and a figure other than the average also shows in Group by headings (#180).
- Group by groups a number column into ranges (auto, 5, 10 or 20, or each value) and a date column by year, month, decade or day; `config.groupBy` takes `{col, bins}`. Group labels use the column's own format (#179).
- Collapsed groups are kept per table and carried in view links (`gc`, `"all"` after Collapse all), and the row count says how many rows they hold (#182).
- Column flag `better`: `"low"` turns the heat tint around and makes Compare mark the lowest value; `"high"` on a money column marks the highest (#181).

### Fixed
- Pages over about 150,000 rows opened empty: the summary row and histograms took min and max with `Math.min(...list)`, which overflows the stack (#173).
- A stored setting that is not valid JSON or a view link with fields of the wrong type no longer blanks the page; they fall back to the defaults (#175).
- `validate.js` stops the build when `config.keyCol` values repeat or are missing, and `build.js` when `idCols` values collide once joined with `|`; before, the page mixed up those rows (#174).
- CSV export writes a text cell that starts with `=`, `+`, `-`, `@`, a tab or a carriage return with a leading `'`, so a spreadsheet does not run it as a formula (#177).
- Opening a view link no longer adds its stars and tags to your own for good: they show for that view, and join yours when you star a row or change a tag (#176).
- Phones: the toolbar, the header text and the Sort by row are tighter, so the first card starts within the top 400 px again; since 1.15.0 the Group by row pushed it to 414 px with the fonts of the CI runner.
- Number filters read negative ranges (`-20--5`, `-20..-5`, `..-150`), so histogram bars on negative values filter too; text that is no number filter is outlined in red and named on its chip instead of quietly matching every row (#178).

## 1.16.0 (2026-12-18)

### Added
- A footer line at the bottom of every built page: "Built with html-data-table 1.16.0 · generated 2026-12-18 12:34 CST". The version is the builder's; the time is the build time in the builder's local time zone, with the UTC time in the `<time datetime>` attribute. Set `SOURCE_DATE_EPOCH` (seconds) for a reproducible build. Templates without `__BUILT__` still build without the footer. A rebuild now changes the page even when the rows are the same, so a page kept in git shows a one-line diff for the timestamp.

## 1.15.1 (2026-12-18)

### Changed
- Cards no longer show a summary card: the Summary row is hidden on phones again, as before 1.15.0, and its checkbox stays off the phone toolbar. Group by stays on phones.

## 1.15.0 (2026-12-18)

### Added
- Group by: a toolbar select groups the rows by one column (dates by year, numbers by value, blanks last). Each group has a heading with its row count that collapses and expands, with a Collapse all / Expand all button. Rows keep their sort inside a group; exports and the summary cover every row, collapsed or not. The choice is kept per table and carried in view links (`gb`); `config.groupBy` sets a default. Not offered on tables with parent/child rows; grouped tables are not virtualised.
- Show column tags (Display ▾): each column's tags appear as small chips under its header and after the label on cards. Kept per table and carried in view links (`ct`); `config.columnTags: true` sets the default.

### Changed
- The details panel is laid out like a card (muted label left, value right, no row lines, in a bordered box) and shows column tags after the label when "Show column tags" is on.
- Cards now show the summary: the Summary row checkbox is available on phones, and the summary becomes a "Summary · N of M rows" card after the cards with the same labelled figures as the table's summary row.

## 1.14.1 (2026-12-18)

### Fixed
- Cards: a long unbroken value (a URL path, an id) wraps inside its card instead of pushing the page sideways on a phone; card cells now break anywhere (#168).
- Details panel: rows for hidden columns are shown in italics instead of at 60% opacity, which put their labels under the 4.5:1 contrast minimum in every theme (#167).
- Self-test: waits out the typing delay (`TYPE_WAIT`) before checking chips and the print layout, so pages over 2,000 rows pass (#166), and expects multi-select values in the popup's order instead of code-point order (#165).

## 1.14.0 (2026-12-15)

### Added
- `build.js --init data.json` drafts a spec from the data: column types (number, whole number, money, yes/no, date, list, choice), identity columns, wide and hidden columns, sources, and tags on wide tables, with a note on stderr for each guess (#157).
- Star rows (☆ on each row, or `*` on the focused row) to keep a shortlist: a "Starred only" filter with a count, a chip, stars kept per table and carried in view links, and a Starred column in exports (#160).
- `merge.js --odata DIR` writes the sources and the merged table as static OData v4 files (`$metadata` with labels, descriptions and units, one JSON entity set each, and `index.json`), which any OData client can read from a plain web server; disagreements and deprecated values are kept as `@hdt.*` annotations (#162).
- Live rows read whole OData feeds: the page follows `@odata.nextLink` up to `source.maxPages` pages (default 20) and says when it stopped early; `format: "odata"` or an `@odata.context` in the reply turns it on (#163).
- CSV sources take a Frictionless `dialect` (`delimiter`, `quoteChar`, `header`), `tsv` is a format, and a file with no commas on its first line is read as semicolon or tab separated (#156).

### Changed
- SKILL.md is 4 KB instead of 18.5 KB: how to build, data rules and a short feature list. Column flags, `config`, every feature and the multi-source model are in `reference/*.md`, read only when a table needs them (#158).
- Phones: the first card starts higher (tighter toolbar, no hidden header rows), and Cards has a "Sort by" list with a direction button (#159).
- `extract` `get()` gives up on a stalled request after `timeoutMs` (30 s), waits as a 429 or 503 reply's `Retry-After` asks (up to `maxWaitMs`), and does not retry once the caller aborts (#161).

### Fixed
- Data management page: link color meets WCAG AA (4.5:1) in light mode, wide tables scroll in their own box instead of the whole page, and headers sort from the keyboard with `aria-sort`; the self-test runs axe on it in both themes at desktop and phone widths (#155).
- An unterminated quote in a CSV source is an error naming the line instead of a silently merged row, and a missing or unreadable source file names its source (#156).

## 1.13.0 (2026-12-15)

### Added
- Date columns (`date`): readable dates with the ISO value as the tooltip, filters for a month (`2026-03`), a range (`2026-01-01..2026-03-31`), before or after a date, or relative to today (`<30d`, `>1y`), blanks sorted last, a histogram by day, month, year or decade, and the earliest and latest date in the summary row. `validate.js` checks the values, merge.js marks Table Schema `date` and `datetime` fields (new type) as date columns, `schema-from.js` reads OData `DateTimeOffset` and CDS `DateTime`/`Timestamp` as `datetime`, and the build's Last Checked column is a date column. The orders example uses it (#148).
- `CONFIG.locale` (a language tag, or `"auto"`): digit grouping, decimal marks and date names in that locale, and number filters read its separators; `money` takes an ISO 4217 code such as `"EUR"`. Pages without it look as before (en-US) (#150).
- Screen readers: the table is named by the page title, the search box has a label, and a live region says the row count once a change settles (#149).

### Changed
- Rows are embedded column by column, each key once and repeated text as an index: the 5,000-row orders page is 1.0 MB instead of 2.3 MB, and a 50,000-row page opens faster with less memory (#153).
- Sorting reads each row's sort keys once and uses cached collators, search uses one cached text per row, and on tables over 2,000 rows typing waits for a 150 ms pause (Enter applies at once): re-sorting 50,000 rows went from 0.86 s to 0.15 s (#147).
- `scripts/test.js` lists every self-test once for `npm test`, `test:ci` and `test:browsers`; its first step, `scripts/check-versions.js`, fails when a version field or this file's section is missed. The packages' versions now follow the release (#152).
- Docs: the schema import command is `node packages/model/schema-from.js`; examples in the docs use generic names; the orders example uses column tags instead of the deprecated presets; screenshots refreshed (#151).

### Fixed
- A browser that refuses `localStorage` (a sandboxed frame, blocked storage) no longer shows an empty table: settings are kept in memory for the visit and the Views menu says so (#146).

## 1.12.4 (2026-12-15)

### Fixed
- Run-time rows (`config.source`) no longer give the `keyCol` column a statement of its own: `build.js` now passes `keyCol` to the loader, as `mapRows` expected. New check in `selftest-source.js` (#137).

### Added
- `packages/table/bench-provenance.js`: memory and speed of per-value statements on a large feed (default 10,000 × 24), or on a page you built (`--page`), with and without statements. A `bench` workflow runs it in Chromium, Firefox and WebKit. Results in `docs/data-model.md`: about 170 bytes per value in Chromium, views stay responsive, JSON export about 14 times larger (#137).

## 1.12.3 (2026-12-15)

### Fixed
- Export ▾ (CSV, JSON, Markdown) did nothing in the claude.ai artifact viewer, which blocks download links. When the page runs there, Export now saves through the viewer's `downloads` capability (declare `downloads: true` for the artifact) and falls back to a download link when the capability is unavailable. New checks in `selftest.js` (ddonnelly19/forzagarage#61).

## 1.12.2 (2026-12-14)

### Fixed
- In the cards layout, child rows show the accent bar again: the rule that removes the frozen-column shadow on cards also removed it, so the bar now sits on the card itself. New check in `selftest-tree.js` (#63, #136).

## 1.12.1 (2026-12-14)

### Fixed
- Changing the theme or row density no longer repeats the parent arrow and indent on parent rows: `addCmpBoxes` now removes the `.tw` wrapper along with `.cmpb` before it adds them again. New check in `selftest-tree.js` (#63, #134).

## 1.12.0 (2026-12-14)

### Added
- Per-value provenance for run-time rows (#120): rows fetched from `config.source` carry `claims` (source, record, field, original value, fetch date), so the details panel, compare view, Source values view and JSON export show where each value came from. After a failed fetch the saved rows' statements name the saved copy. `mapRows` takes an optional fourth argument for this. Self-test: `selftest-source.js`.
- Image thumbnails: column flag `img` shows a lazy-loaded thumbnail (`imgW`/`imgH`, default 64×48; larger in the details panel and compare view) of the image address in the data field, in the table, cards and virtual rows. Clicking or pressing Enter opens a larger view with alt text (`alt` names the data field, default the row's identity columns). Missing, unsafe or broken images show an empty box of the same size, so rows keep their height. No sort, filter or search on the column; CSV and Markdown export the address, JSON `{url}`. `validate.js` checks the flags and warns about unsafe addresses. Self-test: `selftest-img.js`.
- Item links: a list item with an `http(s)` `url` (`{v, url, note}`) shows as its own link, in the table, cards, details panel, compare view and virtual rows (new tab, `rel=noopener`, the note as its tooltip, a visible focus ring); other addresses stay plain text and `validate.js` warns about them. A column's `link` field works as before. JSON export already kept `{name, url}`; covered by `selftest-list.js` (#62).
- Parent rows: `config.parentCol` (a data field holding the `keyCol` value of a row's parent) nests children under their parent, indented, with an arrow and a child count on the parent. Sort orders the parents and keeps each family together, children sorted the same way; a matching child keeps its parents in view, dimmed as context (open even when the default is closed); a row whose parent is missing is a top-level row. The arrow, ArrowRight/ArrowLeft on a focused row and a "Show children" box (`childLabel`; `childrenOpen: false` to start closed) open and close groups; view links and named views carry the state. Works with cards, details, compare and virtual rows; CSV, JSON and Markdown exports hold every matching row, also under closed parents, with a Parent column. `validate.js` checks the settings, warns about parents that are not rows and rejects loops; covered by `selftest-tree.js` (#63).

## 1.11.0 (2026-12-14)

### Added
- Quick-filter toggles: `filter: {col, present: true}` ticks every non-empty value of a choice column (Yes only on a `bool` column) without a regex; a toggle can show columns with `columns: [keys]` as well as a `tag`; and a filter toggle may also name `tag` or `columns`, so one click filters the rows and shows those columns, and unticking puts the earlier columns back. Both go through the normal filter and column state, so view links carry them and old links load unchanged. `validate.js` checks the new fields; covered by `selftest-build.js` and `selftest-merge.js` (#65).
- `ex.odata(url, opts)` and `ex.odataSpec(url, opts)` in `packages/extract`: an OData v4 entity set as a fetch function (`$select`, `$filter`, `$orderby`, `$top`, `@odata.nextLink`, a page cap, `@odata.*` dropped, Decimal and Int64 strings to numbers when a schema is given), and the columns from `$metadata` through `schema-from.js`. Every page goes through `cached`, so `--precache` and `--offline` work; credentials in `headers` never reach the cache or the snapshot. Types in `index.d.ts`; covered by `selftest-extract.js` against a mock service (#111).

## 1.10.0 (2026-12-14)

### Added
- `packages/extract` (`html-data-table/extract.js`): the shared extract step of forzagarage and gta6-vehicles. `save()` writes `data/<source>.json` and sets `x-retrieved` and `x-fetch` in the Data Package; `get` (retries), `pool`, `importFrom` and a command-line `run` come with it. An item cache (`cached`) makes a long fetch resumable: `--precache` fills it from the network and writes no snapshot, `--offline` builds the snapshot from it with no network, `--refresh` and `--max-age` refetch; the snapshot's `x-retrieved` is the date of its oldest cached item and `x-fetch.cache` counts fresh and cached items. Covered by `selftest-extract.js` (#112).
- Type declarations for `html-data-table/extract.js` (`packages/extract/index.d.ts`, the `types` condition of its `exports` entry), so TypeScript projects can import it under `strict` (#112).

### Fixed
- `package.json` `exports` map `html-data-table/merge.js`, `build.js`, `manage.js`, `validate.js` and `schema-from.js` to their files under `packages/`, so projects that `require` them (forzagarage, gta6-vehicles) keep working after the #108 layout change (#112).

## 1.9.0 (2026-12-14)

### Added
- Run-time data: `config.source` (`{url, format, records, fields, missing, lookups, credentials, name}`) makes the page fetch its rows when it opens (JSON, NDJSON or CSV; `format` is guessed from the extension or content type). Records are mapped with the same steps as merge.js (`from`, `template`, `map`, `unit`, `scale`, `split`, ...). The freshness line shows the fetch date and host. If the fetch fails, or rows repeat an id, a banner says so and the rows built into the page are shown. `config.source` takes no headers: the page is a public file, so it must not hold secrets (#107).
- Default view: a saved view can be starred (★) to open with the page; a `#view=` link still wins. `config.defaultView` (a view state) is the default when the browser has chosen none (#107).
- `packages/model/mapping.js`: the mapping steps, units, JSON Pointer and CSV parsing as one module with no Node APIs, used by merge.js and by the page (#107).

## 1.8.0 (2026-12-14)

### Added
- Multi-value cells: column flag `list` takes a list of strings or `{v, url?, note?}` items per cell. The table shows the first `listMax` (default 3) and "+N more", with every item in the tooltip, details panel, compare view and cards; virtual rows show them on one line. Search and the text filter match any item (`#>1`, `#0`, `#2-4` filter by the number of items); with `sel`, the choice filter, breakdown and filter toggles offer each distinct item. Sorting uses the first item, the summary row counts distinct items, CSV and Markdown join items with `; ` and JSON keeps the list. `validate.js` checks list values, and merge.js sets `list` for `type: array` fields. The orders example has an Order Flags list column; `selftest-list.js` covers it (#61).
- merge.js can fill a list from several values: a `*` segment in a `from` pointer collects every match (`/locations/*/label`), `x-map.duplicates: "combine"` adds the items of later records with the same key instead of dropping them, and `itemLink` gives each item its record's link as `url` (#104). Survivorship `combine: "union"` shows every distinct item of the live sources, best-ranked first, without flagging a disagreement; `combineFrom` limits it to some sources and falls back to the usual rules when they are blank (#105). Statements, the Source values view and the data management page show list values as text and say they were combined.

## 1.7.1 (2026-12-14)

### Fixed
- Contrast (WCAG AA) failures found on a large multi-source table (#88): source-disagreement text (`--dis`) is darker in the light theme (#862e9c) and lighter in the dark theme (#e599f7), so it stays at 4.5:1 or more over every heat tint; the accent (`--acc`) is darker in the light theme (#c2255c), which fixes the header link buttons such as **Data management**; a column tag's count stays readable when the tag is active in the column picker.
- Self-test: the accessibility audit also covers disagreement cells over every heat band in both themes and the column picker with a tag shown. The planets example has a header link.

## 1.7.0 (2026-12-13)

### Changed
- Column presets are now column tags (#56): each `CONFIG.presets` entry is read as a spec tag of that name (merged with column `tags` of the same name) and shows with the tags in the column picker; the separate preset links are gone. `presets` is deprecated but still read. Toolbar toggles take `{tag}`; `{preset}` still works. The planets example uses tags.

### Added
- Yes/no columns: column flag `bool` reads true/false or yes/no, y/n, 1/0, on/off and shows ✓ Yes / ✗ No, filtered as a choice and exported as Yes/No (JSON: true/false); statements show booleans as Yes/No. merge.js sets `bool` for `type: boolean` fields and reads Table Schema `trueValues` / `falseValues` (#100).
- Quick filter toggles show how many rows each would give with the other active filters, and a filter toggle can name a `group`: toggles in one group combine with OR, groups with AND. Grouped toggles are carried in named views and view links; old links still load. The planets example has a "Kind" group (#54).
- Spec tags can be edited (✎) and hidden (×) in the column picker, like your own tags; changed tags are marked with *, **Reset tags** restores them, and the changes are saved per table and carried in named views and view links (#53).
- Histogram and value breakdown without hovering: press ↓ on a focused header (↑/↓ move between bars, Enter filters, Esc closes and returns to the header), or tap a header on a touch screen (the popup has a Sort button; a second tap sorts). The popup is a labelled dialog with focusable bars (#55).
- Column flag `group: false` (also `x-table.group` on a Table Schema field): whole numbers without a thousands separator, for years and ids, in cells, the details panel, compare, the summary row and the histogram (#89).

### Fixed
- Self-test: the blank-value breakdown check no longer fails when the column already has blank values (#90).

## 1.6.0 (2026-12-13)

### Added
- **Hide provenance** / **Show provenance** button: hides the data status, source links and last-checked columns, the disagreement marks and lists, and the per-value statements in the table, the cards, the details panel and the compare view; remembered per table. Columns with `prov: 1` count as provenance too (#91).

### Fixed
- Card view: a source-links column hidden from the column picker still showed on each card.

## 1.5.0 (2026-12-13)

### Added
- Source values view: the details panel's **Source values** button shows every source's value for each field of the row side by side, with the shown value and why it won; statements carry `why` and stale references `stale` (#83).
- Data management page: `merge.js --manage manage.html` writes a page with the sources (priority, trust, staleness, fetch info, records matched), survivorship rules, field mapping (fields × sources, with each column's label, tags and whether it is hidden), unmapped fields, value and key problems, conflicts and deprecated values; the table links to it (#84).
- Header links: a spec's `links` ([{href, text, tip, newTab}]) show as buttons beside the title; `merge.js --manage` puts a **Data management** button there. Templates without `__LINKS__` still build when no links are given.

## 1.4.0 (2026-12-13)

### Added
- `merge.js`: builds one table from several sources described as a Frictionless Data Package v2 (one resource per source, named by its unique id; the merged table's Table Schema with UCUM units; `x-map` field mappings with renames, value maps, lookups and unit conversion; `x-merge` survivorship rules: priority, recency, majority, completeness, staleness, per-field priorities and deprecated values). Every value is kept as a Wikidata-style statement (`claims`) with references; `--prov` exports W3C PROV-O JSON-LD, including how each source was fetched (`x-fetch`: client, method, endpoints, times, as a fetch activity by a software agent); unmapped source fields are reported. Design note: `docs/data-model.md`; example: `examples/multisource/`; schema: `schema/datapackage-merge.schema.json`.
- Formula fields (`x-formula` on a merged field): computed after the merge from earlier fields, with a safe arithmetic parser; the statement and PROV-O name the inputs (#74).
- Survivorship rules per class (`survivorship.classes`: the row's value of a class field picks its own priorities and rules, as IRE does per CI class) (#73).
- Survivorship `trust` rule with trust that decays with age (`x-trust` per source, `trust` maps per field, `decay: {halfLifeDays, min}`), as in Informatica MDM (#72).
- `schema-from.js`: writes the merged resource's Table Schema fields from an OData v4 `$metadata` (CSDL) document or a SAP CAP CDS model, with keys, types, labels, descriptions and units (#75).
- `build.js` validates the spec and rows (`validate.js`) and lists every problem before building.
- Details panel: each value lists its statements and references when the row has `claims`. The compare view shows them under each value (Statements checkbox), and the JSON export adds a `Statements` object per row (#70).
- `disShown` can name the shown source per column (`{col: source}`).
- Column `unit`: shown after the header label and after values in the details panel and compare view; `merge.js` fills it from the field's UCUM unit as a symbol (#69).

### Changed
- The skill is distributed as a Claude Code plugin installed from this repo (`/plugin marketplace add ddonnelly19/html-data-table`); the README has install, update and uninstall steps. There is no separate claude.ai copy of the skill any more.
- SKILL.md documents `CONFIG.layout` and `CONFIG.keyCol`, says where `template.html` and `build.js` are in a plugin install, and notes what the self-test needs.

## 1.3.0 (2026-12-07)

### Added
- Column flag `link` (a data field holding the address for the value) and `CONFIG.layout` (starting layout).
- `CONFIG.keyCol`: a unique data field used to identify rows when the identity columns can repeat.
- PoC: a generic ServiceNow table page (`hdt_table.do?table=`) that builds its columns from table metadata.

## 1.2.0 (2026-12-07)

### Changed
- The build script is now `build.js` (`node build.js spec.json data.json out.html`); `build.py` is gone and Python is no longer needed.

### Fixed
- Build: a `</script>` in a column, config or source value no longer breaks the page.
- Build: placeholder text such as `__TITLE__` inside a data value is no longer replaced.
- Card layout: a table taller than the window no longer spills over the notes below it (the window-fit height limit is ignored in cards).
- Card layout: source links wrap under their label instead of running off the right edge.

## 1.1.1 (2026-12-07)

### Fixed
- SKILL.md now lists the filter chips, Display menu, card layout and print behavior, so they are kept when the template is adapted.

## 1.1.0 (2026-12-07)

### Added
- Value breakdown popup on choice column headers: count and share of each value in the rows shown; click a bar to filter.
- Display > Layout switch: table or cards at any width.
- Virtualized rows for big tables, in both table and card layouts.
- Print shrinks the table to fit the page.
- Second example: a synthetic 5,000-row order book.

### Changed
- Quick filters and active-filter chips share one bar.

### Fixed
- Tab no longer leaves the compare or shortcuts dialog in Safari.
- Filtering a choice column on "—" now matches rows whose value is `null`.

### Development
- Self-tests also run in Firefox and WebKit, in Playwright's Docker image.
- Dependabot for GitHub Actions and npm.

## 1.0.0 (2026-12-07)

First version packaged as a Claude Code plugin: single-file table template, build script and self-test, with sort (including multi-column), filters and filter chips, column picker and tags, row details, compare, export, summary row, histogram, saved views and view links, data provenance and freshness, keyboard and screen-reader support, print layout, phone card layout, and theme and density switches.
