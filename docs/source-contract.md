# Source contract: how the table reads data

The table reads source data in one form: an **OData v4 feed**. The crawler's `openapi --feed` writes that form for each list API it finds, and `merge.js --odata` writes it for a merged table. Any OData v4 service that returns JSON works too. Code: [`packages/feed/feed.js`](../packages/feed/feed.js) reads and writes feeds, and [`packages/table/from-feed.js`](../packages/table/from-feed.js) turns one into the table's columns and rows.

```mermaid
flowchart LR
  C["crawler openapi --feed<br/>(one feed per list API)"] --> F1[("feed<br/>$metadata + Set.json")]
  F1 -->|"one source"| T["table<br/>build.js --feed"]
  F1 -->|"format: odata source"| M["multisource<br/>merge.js"]
  X["files, snapshots<br/>(extract)"] --> M
  M -->|"--odata"| F2[("merged feed<br/>+ hdt provenance<br/>+ prov.jsonld")]
  F2 --> T
  T --> P["page.html"]
```

The three packages:

| Package | Job | Depends on |
|---|---|---|
| `packages/feed` | The contract. It reads and writes feeds, turns `$metadata` into Table Schema fields (`schema-from.js`), and handles field mapping and units (`mapping.js`, which also runs in the page). | nothing |
| `packages/multisource` | Several sources into one table. It covers survivorship, per-value statements, PROV-O, the merged feed and the data management page. Its sources are files or feeds. | `feed` |
| `packages/table` | The UI. It covers the template, `build.js` and `from-feed.js`. It reads a feed, or a spec and rows as before. | `feed` |

`merge.js` at the root runs multisource, then the table, and passes the merged feed between them.

## A feed

| File | What it holds |
|---|---|
| `$metadata` (or `$metadata.xml`) | CSDL. One entity type per set has a `Key` and properties with Edm types. Optional annotations: `Common.Label` (the column label), `Core.Description` (its tip) and `Measures.Unit` (a UCUM unit). The `EntityContainer` names the sets. |
| `<Set>.json` | `{"@odata.context": "$metadata#<Set>", "value": [rows], "@odata.nextLink"?: "<Set>-2.json"}`. Pages are followed. |
| `index.json` | The service document (optional). |

| Edm type | Table Schema | Column flag |
|---|---|---|
| `Edm.String`, `Edm.Guid` | string | none |
| `Edm.Int16/32/64`, `Edm.Byte` | integer | `n`, `int` |
| `Edm.Decimal`, `Edm.Double` | number | `n` |
| `Edm.Boolean` | boolean | `bool` |
| `Edm.Date`, `Edm.DateTimeOffset` | date, datetime | `date` |
| `Collection(...)` | array | `list` |

A `null` value is the table's blank: `null` for numbers, `[]` for lists and `—` for the rest.

## Provenance in a feed

A feed may carry provenance as OData instance annotations in the `hdt` namespace. Readers that don't know the namespace ignore it, as OData requires.

| Where | Annotation | Meaning |
|---|---|---|
| set | `@hdt.meta` | `{asOf, sources: {title: date}, sourceIds: {id: title}, sourceInfo?: {id: {url, fetch}}}` |
| set | `@hdt.fetch` | how the set was fetched: `agent {name, version}`, `method`, `endpoints`, `startedAt`, `endedAt`, `records`, `captures`, `note` (the crawler writes it; it has the same fields as a source's `x-fetch`) |
| set | `@hdt.convert` | the software that turned fetched records into this set: `{agent {name, version, url}, records}` |
| set | `@hdt.provenance` | a link to the W3C PROV-O document (JSON-LD), relative to the set file, with an optional `#activity` |
| row | `@hdt.sources` | `[{id, title, url}]`: the sources behind the row |
| row | `@hdt.checked` | the latest fetch date of those sources |
| row | `@hdt.disagreeShown`, `@hdt.statusNote` | which source is shown where they disagree, and the status text |
| value | `<prop>@hdt.claims` | the statements for that value: `[{value, rank, refs: [{source, record, field, original, retrieved}], why?}]` (see [data-model.md](data-model.md#statements-claims)) |
| value | `<prop>@hdt.disagree` | `[{source, title, value}]` when sources disagree |
| value | `<prop>@hdt.items` | a list's item links and notes: `[{url, note}]`, `null` for an item with neither, in item order |
| value | `<prop>@hdt.deprecated` | in a source's set: that value was ranked deprecated |

The statements are a compact form of the PROV-O graph. Full PROV-O for every cell would make a page several times larger, so it lives in `prov.jsonld`, which `@hdt.provenance` points to. `merge.js --odata DIR` writes `DIR/prov.jsonld`. A crawler feed has its own `prov.jsonld` for the fetch, which a multisource package links to with `x-prov`.

## Building a page from a feed

```sh
node packages/table/build.js --feed exports/feed/Cars.json cars.html              # one crawler feed
node packages/table/build.js --feed exports/feed/Cars.json --view view.json cars.html
```

Columns follow the `$metadata` order. A property with no label gets one from its name (`temp_mean` becomes "Temp Mean"). The key is the set's `Key`. The optional view holds what a feed does not: `{title, subtitle, notes, links, config, meta, cols: [{k, ...flags}]}`. A view column is laid over the feed column with the same `k`, and `{k, column: false}` drops it. View columns the feed has no property for are added at the end. A `Sources` column is added when rows carry `@hdt.sources`.

For rows fetched when the page opens, point `config.source.url` at the set's URL with `format: "odata"` (see [reference/config.md](../reference/config.md)). The page follows `@odata.nextLink` and keeps the feed's provenance:

- A column read from one property (`/prop`, the default) takes that value's `<prop>@hdt.claims` and `<prop>@hdt.disagree`. Without them, it gets the usual single statement from the feed's host.
- The row takes `@hdt.sources` (for the Sources column), `@hdt.checked`, `@hdt.disagreeShown` and `@hdt.statusNote`.
- `@hdt.meta` replaces the page's data date and source names. `@hdt.fetch` is shown beside the data date ("fetched by crawler 1.8.0 (GET /v1/cars)", with the endpoints and times as its tooltip). `@hdt.provenance` is resolved against the set's URL and shown as a **Provenance (PROV-O)** link (on a claude.ai artifact, where a new tab cannot open the file, the click saves it instead).

A page built from a merged feed with `config.source` pointing at that feed's set, published next to it, stays current with each `merge.js --odata` run and shows the same statements as a built page. At build time (`--feed`), `@hdt.fetch` goes into `meta.fetch`, and its end date becomes the data date when the feed has no `@hdt.meta`. A relative `@hdt.provenance` is left out, because it only resolves beside the feed.

## Records to a feed

`fromRecords` in [`packages/feed/feed.js`](../packages/feed/feed.js) turns a source's records, such as an extract snapshot, into a one-set feed:

```js
const { fromRecords } = require("html-data-table/feed.js");
const { files, notes } = fromRecords(snapshot.records, { set: "Cars", key: "id", fetch: snapshot.fetch, units: { engine_power: "[HP]" } });
```

| In the records | In the feed |
|---|---|
| Nested object | `parent_child` properties, three levels |
| List of scalars | A collection |
| List of objects | One collection per member |
| Whole numbers and decimals in one column | One `Edm.Decimal` column |
| Numbers and text in one column | A text column, reported in `notes` |
| A field blank in every row | Kept, reported in `notes` |
| Deeper nesting, or a list mixing values and objects | Left out, reported in `notes` |

Declared `fields` win over inferred types, and a value that does not fit its declared type is an error, as are a missing or repeated key and two paths that flatten to one name. `keyed: true` takes an object of records by id, and `numbered: true` uses each record's position as its key. `writeFeed` writes a set's `fetch` as `@hdt.fetch`, and `fromRecords` adds `@hdt.convert`.

## Feeds as sources for multisource

In `datapackage.json`, a source can be a feed:

```json
{"name": "site-a", "format": "odata", "path": "site-a/Stations.json", "x-priority": 10}
```

The entity set gives the rows. `$metadata` and the set's annotations fill in whatever the resource leaves out:

- `x-map.key`: the set's `Key`.
- `x-map.fields`: every merged field that has a property with the same name, ignoring case and `_` (`temp_mean` matches `TempMean`).
- Units: a mapping of one property that names no unit takes the property's `Measures.Unit`, so feet and °F are converted.
- The merged `schema`: when it has no `fields`, it takes the fields and key of the first feed source.
- `x-fetch`, `x-retrieved` and `x-prov`: from `@hdt.fetch` (its end date) and `@hdt.provenance`.
- `x-convert`: from `@hdt.convert`. PROV-O then shows a conversion activity between the fetch and the merge.

Anything written in the package wins. [`examples/feed/`](../examples/feed/datapackage.json) merges two feeds, one with ids, names and units that differ, with no field mapping at all. The crawler's generated Data Package (`--package`) is a good starting point for a source entry: keep its `x-map` for fields whose names differ, and point `path` at the feed's set.

The Frictionless Data Package stays the multisource configuration: the sources, priorities, staleness, mappings and survivorship rules. The feed is the data that the configuration points at, and also what multisource gives back.
