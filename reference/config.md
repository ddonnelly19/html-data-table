# Spec `config`

## Identity and storage
- `key`: the localStorage prefix for this table's settings (column order, hidden columns, tags, views, stars, display).
- `idCols`: the unique identity columns. They are the default sort and the card title.
- `keyCol`: a unique data field that identifies rows when the identity columns can repeat; used for row picks, stars and view links.
- `fileName`: the export file name (plus the date). `rowNoun`: what a row is called ("planets", "orders").

## Columns and tags
- `tags`: `{name: {tip, color}}`, optional: order, tooltip and color for column tags (columns name their tags with `tags: [...]`).
- `presets`: `{name: [keys]}`, deprecated. Each preset is read as a tag of that name; give columns `tags` instead.
- `freeze`: columns frozen at the left (0–4). `compareMax`: rows in Compare (default 4).

## Look
- `status`: `{col, colors: [[regex, color]]}` colors the status column's tags.
- `summary`: the summary row figure for every number column without its own `agg`: `"avg"` (default), `"sum"`, `"median"`, `"min"` or `"max"`.
- `groupBy`: a column key to group the rows by when the page opens (the user can change it with Group by), or `{"col": key, "bins": "10"}` to also set how a number column is grouped (`"5"`, `"10"`, `"20"` ranges, `"each"` value) or a date column (`"month"`, `"decade"`, `"day"`; default by year). `columnTags`: `true` shows each column's tags under its header and on cards by default.
- `layout`: starting layout, `"auto"`, `"table"` or `"cards"`. The user's choice wins once made.
- `linkTo`: `{label, own, match: [regex], options: [{name, url}]}` adds a choice to Display ▾ of where links that hold a position open, for example one of several maps. Each pattern is tried on a list item's (or `valueLinks` link's) address, then on its text, then on its note (a note that is only a position isn't shown), and its groups fill `$1`…`$9` in the chosen `url`: `{"label": "Open positions in", "match": ["(-?\\d+), (-?\\d+)$"], "options": [{"name": "My map", "url": "https://map.example/?x=$1&y=$2"}]}`. Links with no match, links already on the chosen site, and all links under the first choice (`own`, default "Each link's own site"), keep their own address. Remembered per table and carried in the view link; exports keep the original addresses.
- `locale`: a BCP 47 language tag such as `"de-DE"`, or `"auto"` for the reader's browser language; default `en-US`. It sets digit grouping, decimal marks and date names in the table, details, summary and histograms, and number filters read that locale's separators. JSON export keeps plain numbers.
- `defaultView`: a view state, as in `#view=`, used when the browser has chosen none.

## Parent and child rows
`parentCol`: a data field holding the `keyCol` value of the row's parent; needs `keyCol`.
- Children show indented under their parent with an arrow and a child count. Sort orders the parents and keeps each family together.
- A matching child keeps its parents visible, dimmed as context and open. A row whose parent is missing is a top-level row.
- The arrow, ArrowRight/ArrowLeft on a focused row and a "Show children" box (label `childLabel`) open and close groups. Every parent starts open unless `childrenOpen` is false. View links carry the state.
- Exports hold every matching row, also under closed parents, with a Parent column unless `parentCol` is already a column.

## Big tables
`virtual` / `virtualAbove`: virtualized rows. `virtual` true or false forces it on or off; otherwise it switches on when more than `virtualAbove` rows (default 3000) are shown.
- Only the rows in view are in the page. Rows are one line high (long `wide` text is cut with an ellipsis, in full in the details panel), and column widths are fixed from a sample of the data.
- In the card layout the same applies to the cards (one fixed height, one line per value). Printing uses every row.

## Live rows: `source`
`{url, format?, records?, fields?, missing?, lookups?, credentials?, name?, dialect?, maxPages?}` makes the page fetch rows when it opens. See the Live rows item in [features.md](features.md) for formats (JSON, NDJSON, CSV/TSV with a `dialect`, OData with paging). An OData feed's `hdt` provenance annotations (statements, sources, disagreements, fetch record, PROV-O link) are kept: see [docs/source-contract.md](../docs/source-contract.md).

**Many files: `manifest`.** Give `manifest` instead of `url` when the rows are spread over many files, such as one definition per file: `{manifest, base?, transform?, concurrency?, onError?, provenance?, format?, records?, fields?, ...}`.
- `manifest` is a JSON list of file names (`["a.json", "b.json"]` or `{"files": [...]}`), which can itself be generated at deploy time. Names are read against `base`, which is read against the manifest's URL (default: the folder of the manifest).
- Each file is fetched on its own (`concurrency` at a time, default 12, one retry each), read by `format` or its extension, and turned into records by `transform` if set, else by `records` (a JSON Pointer to the list in each file; the whole file if empty). The records of all files are joined in manifest order, then mapped by `fields` like a single source. The banner shows progress ("120 of 344").
- `transform` names a function on `window.HDT_TRANSFORM`: `(data, {url, file}) => records`, which may return a Promise. Register it in a script that `build.js --script file.js` (repeatable) or `build(spec, rows, tpl, {scripts: [text]})` puts in the page before the loader. Use it when a file's rows need code, not a pointer.
- `onError`: `"fail"` (default) refuses the whole load if a file still fails after its retry and shows the saved copy, naming the file; `"skip"` shows the files that loaded and warns which did not.
- `provenance: false` (also valid with `url`) leaves out the per-value statements (`claims`) that a live row otherwise carries. Use it for a large table whose values are all from one source, to save memory and time.
- `cache` (also valid with `url`): the fetch cache mode for every request, one of `default`, `no-store`, `reload`, `no-cache`, `force-cache`. The default is `no-store` (always fetch). Use `default` for many static files: repeat opens reuse the browser's copy while the server allows it (GitHub Pages: 10 minutes), then revalidate.
- A column's `link` key (`link: "url"`) is read from each record like a column: the property of the same name, or `fields.url`.
- `{count}` in the subtitle is replaced with the loaded row count when the page has `source` (the built-in rows' count until then).

## Quick-filter toggles: `toggles`
A list of toolbar checkboxes:
- `{label, tip?, filter: {col, match | present: true}}` ticks every value of that choice column matching the regex, or every value that is not empty (`present`; on a `bool` column, Yes only), as a normal column filter, so it is part of view links.
- `{label, tip?, tag | columns: [keys]}` shows only that tag's columns, or the listed columns, plus the identity columns; unticking shows all columns. It is skipped if the tag does not exist or no listed key is a column. `preset` is the old name for `tag`.
- A filter toggle may also name `tag` or `columns`: ticking filters the rows and shows only those columns; unticking puts back the columns shown before (every column when the filter came from a view link; the filter and the columns are both in view links already).
- A filter toggle may name a `group`: toggles in the same group combine with OR (rows matching any ticked one, even on different columns); groups and other filters combine with AND. Grouped toggles are carried in view links (`g`). A grouped toggle only filters and ignores `tag` and `columns`.
- Each filter toggle shows a count of the rows it would give with the other active filters (a grouped toggle is counted on its own within its group). Counts are skipped when rows × filter toggles is over 3 million.
- The box stays in sync when the user changes the filter or columns by hand.
- Optional `id`: a filter toggle also applies when an old view link carries `{"<id>": 1}`.
