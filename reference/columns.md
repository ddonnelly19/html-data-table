# Column flags (COLS)

Each entry of `cols` is `{k, l, ...flags}`. `node packages/table/build.js --init data.json > spec.json` drafts them from the data; review the draft.

## Basics
- `k` the data field (key); `l` the label.
- `tip` header hover text (no visible label; also on the column picker). `badge: {t, tip}` a visible header badge.
- `dh` hidden by default. `tags: [names]` column tags for the picker.
- `unit` unit symbol shown after the header label (unless the label already has it) and after values in the details panel and compare view.
- `agg` the summary row figure for a number column: `"avg"` (default, with min–max), `"sum"`, `"median"`, `"min"` or `"max"`; set to anything but `"avg"`, it also shows in Group by headings. `config.summary` sets it for every number column.
- `better`: `"high"` (default for number columns), `"low"` (price, time, weight, error rate: the `heat` tint runs green for low values and Compare marks the lowest) or `"none"` (default for money: no mark).
- `link` the data field holding an address that makes the value a link (opens a new tab).
- `valueLinks` `{"<value>": [{"t": "text", "url": "https://…"}]}`: links shown under each cell with that value, for a text column with few distinct values (a category and its page, a dealer and its map spot). The value stays plain text, so choice filters, grouping, search and exports work as before. Not with `n`, `date`, `list`, `wide`, `bool`, `src` or `img`.
- `wide` wrapping text. `sel` a choice filter (multi-select with counts, and a value breakdown on the header).

## Numbers
- `n` number; `int` whole number; `dec` decimals (default 1).
- `group: false` whole numbers without a thousands separator (years).
- `id: true` a number that names something (an id, a part number): no thousands separator, no average or range in the summary row (it counts the distinct values), no best value in Compare and no heat tint.
- `money`: `1` for "$1,234"; an ISO 4217 code such as `"EUR"` for that currency in the table's locale ("€1,234", "1.234 €"); or a unit string shown after the number, e.g. `"CR"` for "51,750 CR".
- `heat` tint scale max (`heat: 10` or `heat: 1000`): cells are tinted by value band. No bars in cells.

## Yes/no: `bool`
Values true/false or yes/no, y/n, 1/0, on/off text; shown as ✓ Yes / ✗ No, filtered as a choice, exported as Yes/No and in JSON as true/false. merge.js sets it for `type: boolean` fields and reads Table Schema `trueValues`/`falseValues`.

## Dates: `date`
- Values are ISO dates (`YYYY-MM-DD`, `YYYY-MM`, `YYYY`) or ISO date-times; `null` or `"—"` for none.
- Shown readably (`Mar 4, 2026`, the ISO value as the tooltip), sorted as dates with blanks last, and exported as given.
- The filter takes a date or its start (`2026-03`); `>`, `<`, `>=`, `<=` a date; a range `2026-01-01..2026-03-31` (either end may be left out); `<30d` (in the last 30 days; also `w`, `m`, `y`) or `>1y` (over a year ago). Other text matches the shown date.
- The header opens a histogram by day, month, year or decade (click a bar to filter to it), and the summary row shows the earliest and latest date.
- `validate.js` rejects other text. merge.js sets `date` for Table Schema `date` and `datetime` fields, and the build's Last Checked column is one.

## Sources and provenance
- `src` source links (`[{n, u}]` per row; `empty`: text for a row with no links, default an "original data" tag).
- `prov` a provenance column: with `src`, the status column and `chk`, it is hidden in every view by the Provenance button.

## Pictures: `img`
- The data field holds an image address (`http(s)`, relative, or `data:image/`). `null`, `"—"` or an unusable address shows an empty same-size box, and a broken image falls back to it.
- A lazy-loaded thumbnail of fixed size (`imgW`/`imgH`, default 64×48) in the table, cards and virtual rows, and a larger one (240 wide) in the details panel and compare view.
- Clicking it, or Enter on it, opens a larger view with the alt text (`alt`: the data field holding the alt text, default the row's `idCols` values; Esc closes).
- The column has no sort or filter and is not searched. CSV and Markdown export the address, JSON `{url}` (null for none).
- It can't also be `n`, `sel`, `list`, `src`, `money`, `bool` or `heat`.
- `crop` `{"src": "map.webp", "bounds": [left, bottom, right, top], "from": "<column>", "span": 600}` shows each row's spot on one shared picture (a map, a floor plan) instead of a picture per row: the part around the position, `span` units wide, with a dot on it.
  - The positions are the `x, y` values in the `from` column (text, or a list column's items); `bounds` are the positions of the picture's edges in the same units. The column needs no data of its own. Positions outside the picture are left out, and a row with none shows the empty box.
  - The table shows the first position. The details panel and compare view show up to 6, covering twice the width, and clicking one opens a larger view. Positions closer together than 1/50 of `span` (the same spot from two sources) share one picture.
  - `src` is in the page once, so a `data:image/` address keeps the page self-contained. Exports leave the column out, since the positions have their own.

## Several values per cell: `list`
- The data field is a list of strings or `{v, url?, note?}` items (a lone string is one item; `[]`, null or `"—"` for none). Use it for one-to-many fields (locations, sellers, aliases) instead of joining them into one string.
- The table shows the first `listMax` items (default 3) and "+N more", with all of them in the cell's tooltip. The details panel, compare view and cards list them all (notes in brackets).
- An item with an `http(s)` `url` is its own link (new tab, `rel=noopener`; the note is its tooltip) in the table, cards, details panel, compare view and virtual rows. An item with any other address shows as plain text, and `validate.js` warns about it.
- The global search and the column's text filter match any item; the text filter takes `#>1`, `#0` or `#2-4` to filter by the number of items. With `sel`, the choice filter, breakdown and filter toggles offer each distinct item and match rows holding any ticked one.
- Sorting uses the first item (empty lists sort last); the summary row counts distinct items.
- CSV and Markdown join the items with `; `. JSON keeps the list (strings, or `{name, url, note}` for items that carry a url or note).
- merge.js sets `list` for `type: array` fields. To fill one from several values, use a `*` pointer (`/locations/*/label`), `x-map.duplicates: "combine"` (records sharing a key add their items) and `itemLink` (each item keeps its record's link, or the address at a `"/pointer"`; `itemNote: "/pointer"` adds a note to it, shown on hover and in the details panel), and `survivorship.fields[name].combine: "union"` (optionally `combineFrom: [sources]`) to show every source's items together.
