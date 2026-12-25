# How html-data-table works

The diagrams are Mermaid, so GitHub draws them. This page is the map; the detail lives in [data-model.md](data-model.md), [packages/extract/README.md](../packages/extract/README.md), [SKILL.md](../SKILL.md) and its [reference/](../reference/) files.

## The idea in one line

Get records from one or more sources, save them unchanged, merge them into rows with a record of where every value came from, and write **one self-contained HTML file** that sorts, filters, compares, exports and prints them.

## The pipeline

```mermaid
flowchart LR
  subgraph S["Sources"]
    A["REST API, scraped page,<br/>ServiceNow table, file"]
    CR["crawler openapi --feed<br/>(OData feed per list API)"]
  end
  subgraph E["1. Extract (Node, packages/extract)"]
    F["project's own fetcher<br/>(get, pool, cached)"]
    SV["save()"]
  end
  subgraph M["2. Merge (Node, packages/multisource)"]
    MG["merge.js<br/>map, convert units,<br/>survivorship"]
    MAN["manage.js"]
  end
  subgraph T["3. Build (Node, packages/table)"]
    FF["from-feed.js"]
    VAL["validate.js"]
    B["build.js<br/>fills template.html"]
  end
  subgraph O["Output"]
    P["table page .html"]
    MP["data management page .html"]
    PROV["PROV-O .jsonld"]
  end
  A --> F --> SV
  SV -->|"data/name.json<br/>records as given"| SNAP[("snapshots")]
  SV -->|"x-retrieved, x-fetch"| DP[("datapackage.json")]
  SNAP --> MG
  DP --> MG
  CR --> FEED[("feed<br/>$metadata + Set.json")]
  FEED -->|"format: odata source"| MG
  FEED -->|"one source"| FF
  MG -->|"merged feed + view<br/>(hdt provenance)"| FF
  FF -->|"spec + rows"| VAL --> B --> P
  MG --> MAN --> MP
  MG --> PROV
  P <-->|"links both ways"| MP
```

Three steps, and each step reads only what the one before wrote. The table reads data in one form, the feed described in [source-contract.md](source-contract.md), so a page from one crawler feed and a merged page are built the same way. That is why a build repeats exactly, and why a refetch shows up as a data diff in git.

| Step | Package | Runs | Reads | Writes |
|---|---|---|---|---|
| Extract | [`packages/extract`](../packages/extract/) | Node, on demand | the source | `data/<name>.json` and, in `datapackage.json`, `x-retrieved` and `x-fetch` for that source |
| Merge | [`packages/multisource`](../packages/multisource/) | Node, at build | `datapackage.json`, the snapshots and any source feeds | the merged feed (rows with provenance annotations) and view, a report, PROV-O |
| Build | [`packages/table`](../packages/table/) | Node, at build | a feed (and a view), or a spec and rows | one HTML page |
| View | `template.html` | the browser | the page itself | nothing; saved views and column choices go to `localStorage` |

The root `merge.js` command runs merge and then build (and manage). The source-specific fetchers are not in this repo: each project that owns a table keeps its own and calls `html-data-table/extract.js`.

## Two ways to build

```mermaid
flowchart TD
  Q{"One source or several?"}
  Q -->|"One"| ONE["spec.json + data.json<br/>node packages/table/build.js"]
  Q -->|"Several"| MANY["datapackage.json<br/>node merge.js datapackage.json out.html"]
  ONE --> V["validate.js checks spec and rows<br/>(stops with a list of problems)"]
  MANY --> MG["merge.js makes spec and rows"] --> V
  V --> OUT["out.html"]
```

The one-source route is the [planets example](../examples/planets/). The several-source route is [multisource](../examples/multisource/) (two station networks with different field names and units) and the 5,000-row [orders](../examples/orders/) example.

## Merge: from sources to one shown value

```mermaid
flowchart LR
  R["source records"] --> K["match on the key<br/>(x-map.key)"]
  K --> MAP["map each field<br/>from, template, map, lookup,<br/>scale, unit, split ..."]
  MAP --> ST["one statement per value<br/>(claims): rank + references"]
  ST --> SURV{"survivorship rules<br/>fresh, priority, recency,<br/>majority, completeness, trust"}
  SURV -->|"winner"| SHOWN["shown value + why"]
  SURV -->|"others"| DIS["disagreement flag<br/>on the cell"]
  DEP["x-merge.deprecated"] -.->|"ranked deprecated"| ST
```

- Every source value becomes a statement with references (source, record, field, original value, retrieved date), as in Wikidata. Equal values share one statement with several references.
- The first rule that separates the winner from the runner-up is kept as `why` (`priority`, `recency`, `agree`, `single` ...), so the page and the management page can say why a value won.
- The model follows ServiceNow CMDB 360: a source is a discovery source, a row is a CI reported by several of them, and the rules mirror IRE reconciliation and refresh rules. The table is in [data-model.md](data-model.md#check-against-servicenow-cmdb-360-multisource-cmdb).

## Provenance: from a cell back to the call

```mermaid
flowchart RL
  CELL["shown cell"] -->|"derived from"| VAL["source value<br/>(original, rank)"]
  VAL -->|"derived from"| REC["source record"]
  REC -->|"primary source"| SRC["source snapshot<br/>(retrieved date)"]
  SRC -->|"generated by"| FETCH["fetch activity<br/>(method, endpoints, times, commit)"]
  FETCH -->|"associated with"| AGENT["fetcher<br/>(name, version, url)"]
```

`merge.js --prov` writes this chain as W3C PROV-O. The page itself carries the compact `claims` form, because full PROV-O for every cell would make it several times larger.

## Extract: snapshot and cache

```mermaid
flowchart TD
  RUN["fetch.js [source ...] [flags]"] --> MODE{"flag"}
  MODE -->|"none"| LIVE["use cached items,<br/>fetch the missing ones"]
  MODE -->|"--precache"| PRE["fill the cache from the network<br/>write no snapshot (resumable)"]
  MODE -->|"--offline"| OFF["build the snapshot from the cache<br/>no network at all"]
  MODE -->|"--refresh / --max-age 7d"| REF["refetch all / only old items"]
  LIVE --> W["write data/name.json<br/>+ x-retrieved, x-fetch"]
  OFF --> W
  REF --> W
  PRE --> C[(".cache/name/")]
  LIVE <--> C
  OFF --> C
```

A long fetch (for example one item page per second for several hundred items) is two jobs: talking to the site, then writing the snapshot. `--precache` then `--offline` separates them. The snapshot's `x-retrieved` is the date of its oldest cached item, so the "stale loses first" rule stays honest. A fetch that throws writes nothing.

## Single-file output

Every build gives a page that needs no server and no network: `build.js` embeds the spec and all rows as JSON in the template, with inline CSS and JS. Rows are written column by column (each key once, repeated text as an index into a list of distinct values) and turned back into row objects when the page opens: 50,000 orders rows make a 9.2 MB page instead of 22 MB, which opens faster (0.76 s instead of 0.99 s in Chromium) and uses less memory (37 MB of heap instead of 54 MB). Open it from disk, mail it, or host it as a static file.

```mermaid
flowchart LR
  NET["network"] -->|"fetch.js --precache"| CACHE[(".cache/")]
  CACHE -->|"fetch.js --offline"| SNAP[("data/name.json")]
  SNAP --> MG["merge.js datapackage.json out.html<br/>--manage manage.html"]
  MG --> PAGE["out.html<br/>rows + provenance inside"]
  MG --> MANP["manage.html<br/>(second self-contained file)"]
  PAGE -.->|"only if config.source is set"| LIVE["fetches live rows when opened;<br/>built-in rows stay as the fallback"]
```

- **Fully static (the default):** leave `config.source` out. Everything the page shows is in the file.
- **From the cache, offline:** `fetch.js --offline` builds each snapshot from `.cache/` with no network, then `merge.js` writes the page from the snapshots.
- **With run-time data:** set `config.source` and the page also fetches when it opens. The embedded rows are still there as the snapshot shown if the fetch fails, so the file never opens empty. Fetched rows carry `claims` like merged rows (one preferred statement per shown value: source = the feed host or `config.source.name`, the record id, the source field pointer, the original text and the fetch date), so the details panel, compare view, Source values view and JSON export show where each value came from. After a failed fetch the saved rows get statements whose source is "Saved copy in this page", dated with the page's `asOf`. A fetched row replaces the saved one; the two never compete under survivorship, and the page writes no PROV-O (that stays a `merge.js --prov` output).
- **Data management page:** `--manage manage.html` writes a second self-contained file, which the table page shows in its Data window. Edits made there change a copy of the package in the browser: download it over `datapackage.json` and rebuild.

## In the browser

```mermaid
flowchart TD
  OPEN["page opens"] --> SRCQ{"config.source set?"}
  SRCQ -->|"no"| BUILT["rows built into the page"]
  SRCQ -->|"yes"| FETCH["loader.js fetches JSON, NDJSON or CSV<br/>and maps it with mapping.js"]
  FETCH -->|"ok"| LIVEROWS["live rows"]
  FETCH -->|"failed or duplicate ids"| BANNER["banner + built-in rows as fallback"]
  BUILT --> VIEW
  LIVEROWS --> VIEW
  BANNER --> VIEW
  VIEW["view state: sort, filters, columns,<br/>freeze, theme, density, layout"]
  HASH["#view= in the URL"] -->|"wins"| VIEW
  DEF["starred or config.defaultView"] --> VIEW
  LS[("localStorage<br/>per table key")] --> VIEW
  VIEW --> TABLE["table / cards<br/>(virtualized above 3,000 rows)"]
  TABLE --> OUTS["details, compare, histogram,<br/>export CSV/JSON/Markdown, print"]
```

- Run-time loading is for **public** feeds only. A page is a public file, so `config.source` takes no headers and holds no secrets. Anything that needs credentials goes through extract in Node.
- `mapping.js` has no Node APIs: the same mapping steps run in `merge.js` and in the page.
- View precedence: a `#view=` link wins, then the saved starred view or `config.defaultView`, then what the browser remembered.

## Where things live

| Path | What it is |
|---|---|
| `packages/extract/` | `save`, `get`, `pool`, `cached`, `importFrom`, `run`; types in `index.d.ts`; imported as `html-data-table/extract.js` |
| `packages/feed/` | `feed.js` (read and write OData feeds with `hdt` provenance annotations), `mapping.js`, `schema-from.js` (OData `$metadata` and CAP CDS to Table Schema) |
| `packages/multisource/` | `merge.js`, `feed-sources.js` (feeds as sources), `odata.js` (the merged feed), `manage.js` (data management page), JSON schemas |
| `packages/table/` | `template.html`, `build.js`, `from-feed.js`, `validate.js`, `loader.js`, the browser self-tests |
| `merge.js` (root) | the command that runs multisource, then builds the table from the merged feed |
| `examples/` | planets, multisource, feed (two OData feeds merged), orders, schema-from |
| `SKILL.md`, `reference/`, `.claude-plugin/` | the agent skill (short SKILL.md, field and feature reference loaded on demand) and plugin install |

Dependencies point one way: `table` and `multisource` both use `feed` and not each other; `extract` uses `feed` only for `schema-from`.

## Checks

`npm test` builds the examples and runs the self-tests in headless Chromium: features, accessibility (axe-core, WCAG AA in light and dark), merge, virtual rows, run-time source, print and the extract contract. CI runs the same, plus Firefox and WebKit.
