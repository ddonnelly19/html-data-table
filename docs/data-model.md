# Data model for specs and multi-source rows

Design note for issue #66. Status: prototype (`merge.js`, `validate.js`, `examples/multisource/`).

## Summary

| Concern | Standard used | Where |
|---|---|---|
| The sources and the merged table | [Frictionless Data Package v2](https://datapackage.org/standard/data-package/): one resource per source (its `name` is the source's unique id) and one for the merged table | `datapackage.json` |
| Fields of the merged table | [Table Schema](https://datapackage.org/standard/table-schema/) (`fields`, `primaryKey`, `missingValues`) | the merged resource's `schema` |
| Value rules | Table Schema [field constraints](https://datapackage.org/standard/table-schema/#field-constraints) | field `constraints` |
| Units | [UCUM](https://ucum.org/) codes (`kg`, `[lb_av]`, `km/h`, `[mi_i]/h`, `Cel`, `[HP]`), common spellings accepted | field `unit`, mapping `unit` |
| Per-value provenance | [Wikidata statement model](https://www.wikidata.org/wiki/Help:Statements): each value is a statement with a rank (preferred, normal, deprecated) and references | row `claims` |
| Provenance export | [W3C PROV-O](https://www.w3.org/TR/prov-o/) as JSON-LD | `merge.js --prov` |
| Choosing the shown value | MDM survivorship rules, as in ServiceNow IRE reconciliation: priority, recency, majority, completeness, staleness | `x-merge.survivorship` |
| How each source was fetched | PROV-O fetch activity by a `prov:SoftwareAgent` | source `x-fetch` |

What no standard covers is an extension property with an `x-` prefix, which the Data Package spec allows: `x-retrieved`, `x-fetch`, `x-priority`, `x-staleDays`, `x-records`, `x-map`, `x-missingValues` on a source; `x-merge` and `x-table` on the merged table; `x-lookup` on a cross-reference table. `schema/datapackage-merge.schema.json` describes them.

`merge.js` turns the package into the spec and rows that `build.js` takes, so the template, view links and old specs are unchanged. `build.js` checks every spec and its rows first (`validate.js`) and stops with a list of problems.

## Options compared

| Option | Good | Against | Verdict |
|---|---|---|---|
| SAP CAP CDS (CDL) | Typed entities, associations, `@annotations` | Its own language and compiler; no mapping or merging | Read by `schema-from.js` into Table Schema fields |
| OData v4 CSDL / `$metadata` | Standard metadata and vocabularies (Common, UI; Measures uses UCUM) | Verbose; nothing about merging sources | Read by `schema-from.js` into Table Schema fields |
| JSON Schema | Validates any JSON document | No tables, keys or units | Used for the file format (`packages/multisource/schema/`) |
| Frictionless Data Package + Table Schema | Tables, keys, missing values, several resources with sources and licenses, extensible | No mapping or merging | **Chosen** for the package and fields |
| Wikidata statements | Several values per property, ranked, each with references (stated in, retrieved) | A data model, not a file format | **Chosen** for per-value provenance |
| W3C PROV-O | The standard provenance vocabulary | Verbose inside a page | **Chosen** for the export |
| RML / R2RML | W3C declarative mappings | Built for RDF output, heavy | Not used; the per-source mapping is simpler |
| OpenLineage | Pipeline lineage events | Pipeline-level, not value-level | Not used |
| Data fusion strategies (Bleiholder & Naumann, *Data Fusion*, ACM Computing Surveys 2008) | The common names for conflict resolution: "trust your friends", "keep up to date", "cry with the wolves", "meet in the middle" | A taxonomy, not a format | **Used** as the vocabulary for the rules (see Survivorship) |
| LDIF Sieve fusion config | Declarative per-property fusion functions (KeepFirst by quality score, Voting, Average) | Tied to a Linked Data framework | Not used; `x-merge.survivorship` covers the same choices |
| W3C Data Quality Vocabulary (DQV) | Publishes quality and trust measurements of a dataset | Describes quality, does not resolve conflicts | A way to publish source priorities later |
| MDM products (Informatica trust with decay, Reltio per-attribute strategies, BMC reconciliation precedence) | Proven survivorship rule sets | Proprietary | Rules follow them, including trust that decays over time (`trust` rule) |

## `datapackage.json`

```json
{
 "$schema": "https://datapackage.org/profiles/2.0/datapackage.json",
 "name": "stations",
 "resources": [
  {"name": "network-a", "title": "Network A", "path": "network-a.json", "format": "json",
   "sources": [{"title": "Network A", "path": "https://example.org/network-a"}],
   "x-retrieved": "2026-12-01", "x-priority": 10, "x-records": "/stations",
   "x-map": {"key": "/id", "fields": {"elev": {"from": "/elev_m", "unit": "m"}}}},
  {"name": "network-b", "title": "Network B", "path": "network-b.csv", "format": "csv",
   "x-retrieved": "2026-12-03", "x-priority": 20,
   "x-map": {"key": {"from": "/station_code", "case": "upper"}, "ignore": ["/last_service"],
             "fields": {"elev": {"from": "/elevation_ft", "unit": "[ft_i]"}}}},
  {"name": "stations", "title": "Weather stations", "type": "table", "path": "stations.json",
   "schema": {"fields": [{"name": "id", "type": "string"}, {"name": "elev", "title": "Elevation (m)", "type": "integer", "unit": "m"}],
              "primaryKey": ["id"]},
   "x-merge": {"from": ["network-a", "network-b"], "survivorship": {"fields": {"elev": {"tolerance": "1%"}}},
               "deprecated": [{"source": "network-b", "field": "elev", "key": "ST-009", "reason": "…"}], "status": {"field": "status"}},
   "x-table": {"subtitle": "{count} stations", "notes": "…", "config": {"rowNoun": "stations"}}}
 ]
}
```

Source files are read by extension or `format`: `json`, `ndjson`, `csv` and `tsv`. A CSV resource may carry a Frictionless `dialect` (`delimiter`, `quoteChar`, `header`); without one, a first line that has no comma but a semicolon or a tab is read with that. An unterminated quote, or a missing file, stops the merge with the source name and the line. `config.source` in a page takes the same `dialect`.

`node merge.js datapackage.json out.html [--spec s.json] [--data d.json] [--report r.json] [--prov p.jsonld]`. As a library: `merge(pkg, {baseDir, data})` returns `{spec, rows, report, prov()}`.

### Sources (one resource each)
- `name` (required, unique, lower case letters, digits, `-`, `_`, `.`) is the source id that rules, the report and provenance use. `title` is the label in the page.
- `path` (JSON, NDJSON or CSV, or a list of files) or inline `data`; `format`. `sources[0].path` is the row's link when the mapping has no `link`. `licenses` as in the standard.
- `x-retrieved` (required): the real fetch date, `YYYY-MM-DD`.
- `x-fetch` (optional): how the source was fetched, so a value can be traced back to the call that produced it: `agent` (`{name, version, url}`, the client or tool), `method` (what was called), `arguments`, `endpoints` (URLs read), `startedAt`/`endedAt` (ISO 8601), `commit` (of the fetching code), `records`, and a `note` (for example, "saved snapshot, not a live call"). Write it from the fetch script, not by hand.
- `x-trust`: from 0 to 1 (default 1), for the `trust` rule.
- `x-priority`: lower wins. `x-staleDays`: values older than this before the as-of date lose to fresh ones.
- `x-records`: JSON Pointer to the records in the file; when it points at an object, each property name is the record's `@key`.
- `x-missingValues`: extra strings that mean "no value" (added to the table's `missingValues`).
- `x-map`: `key` (mapping to the primary key), `recordId` (the record's own id, default the raw key), `link`, `fields` (`{field: mapping}`), `ignore` (pointers, `*` one level, `**` any depth, left out of the unmapped report), `duplicates` (`first`, the default: the first record with a key wins and the rest are reported; `combine`: later records with the same key add their items to the array fields, other fields keep the first record's value).

### Mappings
A string is short for `{"from": pointer}`. Steps run in this order:

| Key | Does |
|---|---|
| `from` | JSON Pointer (RFC 6901), a list (first non-blank wins), or `@key`. A `*` segment matches every element at that level (`/locations/*/label`): an array field gets every non-blank match as an item, other fields the first |
| `template` | text from several fields: `"{/year} {/make} {/model}"` |
| `const` | a fixed value |
| `missing` | values that mean blank for this field, e.g. `["0"]` |
| `match` | regex; keeps the first group (or the whole match) |
| `map` | value map; `"*"` is the default; a value not in the map is reported |
| `lookup` | replaces the value through a resource with `x-lookup` |
| `case` | `upper` or `lower` |
| `scale`, `offset` | `v × scale + offset` |
| `unit` | the source's unit (UCUM); converted to the field's `unit` |
| `round` | decimals to keep (integers are rounded) |
| `split` | array fields: splits a joined string into items |
| `itemLink` | array fields: each item carries the record's `link` as its `url` (`{v, url}`) |

Text such as `"2,198lb"` or `"997 kg"` parses as a number.

### Fields from an existing model
`node packages/feed/schema-from.js model.xml|model.cds [EntityName] > schema.json` writes `{name, title, description, schema: {fields, primaryKey}}` for the merged resource from:
- **OData v4 CSDL** (`$metadata` XML): `EntityType` properties and `Key`; Edm types (`Int*` → integer, `Decimal`/`Double` → number, `Date` → date, `Collection(…)` → array, others → string); inline and out-of-line (`<Annotations Target>`) annotations, through vocabulary aliases: `Org.OData.Measures.V1.Unit` → `unit`, `com.sap.vocabularies.Common.v1.Label` → `title`, `Org.OData.Core.V1.Description` → `description`.
- **SAP CAP CDS** (CDL): `entity` elements and `key`; CDS types (`String(n)`, `Decimal(p,s)`, `many …`); `@title`, `@description`, `@Common.Label`, `@Core.Description`, `@Measures.Unit`, also in `@( … )` groups and `annotate <Entity> with { … }`.

Units become UCUM codes when `merge.js` knows them. A unit given as a path (another property), an unknown unit, a navigation property or association, and an unknown type are listed as notes on stderr rather than guessed. The output passes `checkPackage` as the merged resource; add `x-merge` and the sources' `x-map`. From a script, `ex.odataSpec(url)` in [packages/extract](../packages/extract/README.md) reads a live service's `$metadata` the same way, and `ex.odata(url)` fetches its rows as a source.

### Lookups
A resource with `x-lookup: {records, key, value}` (pointers) is a cross-reference table, for example an ID map between two systems; with no `key`, the object at `records` (or the whole file or `data`) is used as `{from: to}` directly.

### Units in the page
A field's UCUM `unit` becomes the column's `unit`, shown as a symbol (`[lb_av]` → lb, `[mi_i]/h` → mph, `Cel` → °C, `1` → none): after the header label (unless the title already has it, e.g. "Weight (lb)"), in the header tooltip, and after values in the details panel and compare view. Exports use the same label. Set `x-table.unit` on the field to show another symbol, or `false` for none.

### Formula fields
A field of the merged table with `x-formula` is computed after survivorship from the shown values of fields listed before it, for example `"x-formula": "round({weight} / {powerHp}, 2)"`. The expression has numbers, `{field}`, `+ - * / ^` and parentheses, and the functions `min`, `max`, `round(x, decimals)`, `abs` and `sqrt`; nothing else runs. A blank input, or a result that isn't a finite number, gives a blank; an `integer` field is rounded. The cell's statement has the `formula` and its `inputs` instead of references, the details panel shows "computed: …" with column labels, the header tooltip shows the formula, and in PROV-O the cell is derived from its input cells. `checkPackage` reports syntax errors, unknown or later fields, and a formula field that a source also maps.

### Value rules
A field of the merged table can say what its values must be, with the `constraints` that Table Schema defines:

```json
{"name": "elev", "type": "integer", "unit": "m", "constraints": {"minimum": -430, "maximum": 8850}}
```

| Rule | Fields | A value breaks it when |
|---|---|---|
| `minimum`, `maximum` | number, integer, date, datetime | it is below or above the limit |
| `exclusiveMinimum`, `exclusiveMaximum` | number, integer, date, datetime | it is at the limit, or past it |
| `minLength`, `maxLength` | string, array | it has too few or too many characters or items |
| `pattern` | string | the whole text does not match the regular expression |
| `enum` | all | it is not in the list |
| `required` | all | the row has no value |
| `unique` | all | an earlier row has the same value |

Every source's value is checked after mapping and unit conversion, so limits are in the field's unit, and a break is reported with the source that gave it, whether or not its value is the one shown. Computed values, lists combined from several sources, `required` and `unique` are checked on the merged row. Deprecated values are skipped: they are already known to be wrong. A blank value breaks only `required`.

A rule changes nothing in the table: the value is still used, and `merge.js`, its report and the data management page's **Value and key problems** list what broke the rule, how often, and up to three rows with the value and what the source gave (`2743.2 (given as 9000)`). To stop using a wrong value, deprecate it. A rule that does not fit the field's type, or that the merge does not check (`jsonSchema`), stops the merge with a message.

The rules are the standard's own, so other Table Schema tools read them too. Checked against the Python `frictionless` 5.21 validator on 2,796 values (2026-12-26): the same values break the same rules, apart from patterns with a top-level `|`, where `frictionless` ties the start and end of the text to the outer choices only and `a|ab` accepts `abc`.

### Statements (`claims`)
For each field of each row, every source value becomes part of a statement:

```json
"elev": [
 {"value": 1200, "rank": "preferred", "refs": [{"source": "network-a", "record": "ST-001", "field": "/elev_m", "original": 1200, "retrieved": "2026-12-01"}]},
 {"value": 1219, "rank": "normal", "refs": [{"source": "network-b", "record": "st-001", "field": "/elevation_ft", "original": "4000", "retrieved": "2026-12-03"}]}
]
```

Rows fetched at run time (`config.source`) get the same statements from `mapRows`: one preferred statement per value with a single reference (`source` the feed host or `config.source.name`, `record` the key or first id value, `field` the pointer read, `original` the raw value, `retrieved` the fetch date). Rows shown from the saved copy after a failed fetch use `source: "snapshot"`.

What statements cost: `packages/table/bench-provenance.js` builds a run-time page from a generated feed (default 10,000 rows × 24 columns of numbers with units, categories, yes/no, lists, dates and text) and opens it with and without statements; `--page` measures a page you built instead. Measured in Chromium (2026-12-15, 10,000 × 24, 224,800 statements):

| | Without statements | With statements |
|---|---|---|
| Page heap after load | 17.5 MB | 53.8 MB (about 170 bytes per value) |
| Load (fetch, map, first render) | 0.5 s | 0.6 s |
| Details panel, Source values, compare (4 rows) | 10–20 ms | 10–25 ms |
| JSON export | 0.1 s, 7.5 MB | 1.2 s, 103 MB |

So statements roughly triple the page's heap but leave it responsive; most of the cost is four small objects per value (the statement list, the statement, its reference list and the reference). The JSON export grows about 14 times because every value carries its statement. Keeping only each value's original text and building statements when a view asks for them would save most of the memory; that is not needed at this size. Firefox and WebKit (CI, same feed) load in 0.6–0.7 s with statements and open each view in under 60 ms (median of five), except WebKit's first details panel after load, about 0.6 s, a one-time pause. Their JSON export takes 0.7–1.2 s. The `bench` workflow runs the benchmark in Chromium, Firefox and WebKit by hand or when the benchmark changes.

Values that are the same (see `tolerance`) share one statement with several references, as in Wikidata. The preferred statement is the shown value. Values listed in `x-merge.deprecated` (`source`, `field`, optional `key` and `value`, and a `reason`) are ranked deprecated: shown struck through with the reason, never chosen, never a disagreement. The details panel lists every statement and reference; the compare view shows them under each value (a Statements checkbox turns them off), and the JSON export adds a `Statements` object per row (by column label, each reference with its `sourceTitle`). From the statements `merge.js` also fills `src` (with source ids), `chk`, `dis`/`disShown` (when more than one non-deprecated statement remains) and the status.

### Why a value won
The preferred statement has `why`: the first survivorship rule that separates it from the runner-up (`fresh`, `priority`, `recency`, `majority`, `completeness`, `trust`), `order` when none does (the first source in `x-merge.from` wins), `agree` when all sources gave the same value, `single` when only one did, `formula`, or `union` for a field whose sources are combined. A reference from a stale source has `stale: true`. The details panel's **Source values** button shows the row as fields × sources: every source's value (converted, with its own text when that differs), ✓ on the shown value, deprecated values struck through with the reason, each source's fetch date, and the reason in words ("Source priority → Network A"). A checkbox keeps only the fields where sources differ, and **Trace** opens a field in the Data window.

### Data window
**Data** beside the title, **Explore data** beside the data date, or `p` opens one window for everything about where the table's data comes from. A page whose rows have statements has it; with a data management page (below) it has all four tabs:

- **Sources**: each source's settings, how it was fetched, how many values it gave and how many are shown, and the survivorship rules.
- **Columns**: the flow of a column, the field mapping, and source fields nothing reads.
- **Values**: every value with a statement, searched by row, value, original text or record id, and filtered by source, column, kind, or the rows the table shows now. Picking one traces it: the shown value, why it won, then each statement's source, record, field and original text. A computed value links to its inputs. It reads the statements already in the page, so it answers the questions the PROV-O export is for without an RDF tool or a download.
- **Problems**: value and key problems, conflicts and deprecated values.

**Edit settings** works across Sources, Columns and Problems; from Values it opens the settings of the column you are looking at.

![The Values tab tracing one value to two sources that differ](screenshots/provenance.png)

Without a data management page, Sources and Columns count from the statements (per source: rows, values given, shown, not shown and deprecated; per column: how many shown values each source supports, how many are computed and how many differ) and there is no Problems tab or Edit settings.

Sources, Columns and Problems are the data management page, loaded into a frame the first time one of them is shown (from `config.manage`, else the header link to `manage.html`). Links between the tabs stay in the window: a count opens the values behind it, **Column settings** and **Column flow** in a trace open that column, a source name in a flow opens its row. The addresses also work outside it: `manage.html#field-<name>`, `#flow-<name>`, `#source-<id>`, and `<table>#provenance={"col","src","kind","q"}` for the Values tab.

To keep both in one file, build with `build(spec, rows, undefined, {manage: manage(pkg, result, {tableHref: '#table'})})`: the header link is then `#manage`, and `#manage/<id>` in the address opens a row or section. A page that has a `#manage` link but shows the settings with its own script keeps doing so (`#manage/field-<name>` and `#table/provenance=…` are its to handle, and `hdtFlowOpen('flow-<name>')` in the frame opens a flow).

How a source was fetched comes from `meta.sourceInfo` (`{sourceId: {url, fetch}}`), which `merge.js` writes from `sources[0].path` and `x-fetch`, with the first three endpoints and `endpointCount` when there are more. A page with one source uses `meta.fetch`. On 8,148 rows with 226,980 values the Values tab opens in about 0.2 s and a search takes about 0.15 s (Chromium, 2026-12-24).

### Survivorship
`x-merge.survivorship` and `survivorship.fields[name]`:
- `rules`: tie-breakers in order, from `fresh` (not stale), `priority`, `recency` (latest retrieved), `majority` (most references), `completeness` (the source that gave the most values for the row), `trust` (the highest decayed trust). Default `["fresh", "priority", "recency"]`, which is IRE reconciliation: source priority, with stale data losing.
- In data fusion terms (Bleiholder & Naumann): `priority` is "trust your friends", `recency` is "keep up to date", `majority` is "cry with the wolves" (vote), `completeness` prefers the most complete source, `fresh` drops stale values first, and `trust` with `decay` blends "trust your friends" with "keep up to date". Averaging ("meet in the middle") is not offered: a shown value always comes from a source.
- `priority`: `{sourceId: number}`, lower wins; per field it overrides the sources' `x-priority` (for example: prefer the inventory system for serial numbers but the monitoring tool for IP address). Sources not in the map rank after those in it.
- `classes`: rules per class when one table mixes classes, as IRE reconciliation rules are set per CI class: `{"field": "kind", "values": {"Manual": {"priority": {"network-b": 1}, "fields": {"temp": {...}}}}}`. The class field is resolved first with the table-wide rules; its shown value picks the rule set for the rest of the row. Most specific wins: table-wide, then the class, then `fields[name]`, then the class's `fields[name]`. A class without an entry uses the table-wide rules.
- `trust` and `decay`, for the `trust` rule (trust that decays with age, as in Informatica MDM): a source's trust is the field's or package-wide `trust` map (`{sourceId: 0..1}`), else its `x-trust`, else 1. With `decay: {halfLifeDays, min}` it falls to trust × 0.5^(age / halfLifeDays), never below `min` × trust, where age is days before the as-of date. So an old value from a trusted source still wins over a fresh one from a weak source until its trust has decayed below the other's, instead of the all-or-nothing cut-off of `fresh`/`maxAgeDays`. Example: `"rules": ["trust", "priority"], "decay": {"halfLifeDays": 180, "min": 0.25}`.
- `combine: "union"` (array fields): instead of picking one source's list, show every distinct item of the live (not deprecated) statements, best-ranked source first, matching items case-insensitively on their text. Every live statement is preferred with `why: "union"`, and no disagreement is flagged. Use it for one-to-many facts where each source knows some of the values (locations, aliases). `combineFrom: [sourceIds]` combines only those sources (for example the ones that give short place names) and falls back to the usual rules over the other sources when none of them has a value.
- `maxAgeDays` (overrides `x-staleDays`), `tolerance` (a number, or `"2%"`; default: the same at display precision), `compare: "ci"`, `flag: false` (never mark a disagreement).

### PROV-O export
`--prov` writes JSON-LD with the PROV-O vocabulary:
- each source is a `prov:Entity` with `prov:atLocation` and `prov:generatedAtTime` (its retrieved date);
- a source with `x-fetch` was `prov:wasGeneratedBy` a fetch `prov:Activity` (start and end times, `prov:used` its endpoints, method and arguments) that `prov:wasAssociatedWith` the client as a `prov:SoftwareAgent`, so the chain runs from the site to the shown cell;
- the merge run is a `prov:Activity` that `prov:used` every source;
- each source record is an entity that `prov:hadPrimarySource` its source; each source value is an entity with `prov:value` (the original), `prov:wasDerivedFrom` its record, and its rank;
- each shown cell is an entity `prov:wasGeneratedBy` the run and `prov:wasDerivedFrom` the values in the preferred statement;
- deprecated values carry `prov:invalidatedAtTime` and the reason.

The page keeps the compact `claims` form; full PROV-O for every cell would make it several times larger.

### Data management page
`--manage manage.html` writes one self-contained page for looking after the merged data (`manage.js`). The table page gets a **Data** button beside its title that shows it in the [Data window](#data-window), one tab at a time; opened on its own it is one long page that links back:
- **Sources**: id, title, priority, trust, staleness limit, fetch date and age (stale ones tagged), how it was fetched (`x-fetch`: client, method, times, note), records read and matched, values given and shown, records without a key, duplicate keys, unmapped fields and value problems.
- **Survivorship rules**: the whole table's, then per field, per class and per field within a class.
- **Column flow**: a diagram of how one column is made. Pick a column (or open `#flow-<name>`): each source has a lane with the field it is read from and each step of its mapping in the order the merge applies them, the lanes meet at the survivorship rules, and the result is the column. A formula column shows its input columns instead. An example row, taken from the preview sample, shows its value after every step, which source's value is shown and why; with `--preview 0` there is no example. The diagram follows edits made in **Edit settings**.
- **Field mapping**: fields × sources, each field with its column label (`x-table.l`, else `title`), tags and whether it is hidden by default or not a column; each cell the mapping in short (pointer, then map, lookup, unit, …) how many rows that source fills and in how many its value is shown; formula fields with their formula.
- **Unmapped source fields**, **Value and key problems** (from the report, with values that break a [value rule](#value-rules) and a link to each one's row), **Conflicts** (per field, then every conflicting value with the sources behind it and why the shown one won) and **Deprecated values** with the value as given and the reason.

![The flow of an elevation column from two sources](screenshots/flow.png)

Click a header to sort; the box at the top filters every table. Long lists stop at 1,000 rows.

**Edit settings** (beside the section links) makes the page an editor for the package it was built from: an Edit button on every field mapping cell opens a form (pointer or pointers, unit, scale, offset, rounding, case, match, value map, missing values, and any other mapping option as JSON) that checks pointers, UCUM units, numbers, patterns and JSON as you type; the form lists the source's fields (sample value, type, how many records have a value, which columns use it; those named like the column first), filtered by what is typed, and warns about a pointer no record has, which can still be saved; sources take a new priority, trust or staleness limit; the whole table and each field with its own rules take a new rule order and staleness limit; a column's tags (`x-table.tags`) can be added and removed in the **Tags** column; **Edit field** in a field's row changes its title, type, unit, [value rules](#value-rules) and how the table shows it (`x-table` flags: as a number, an ID, a year or a currency, decimals, summary figure, best value, hidden by default, wrapped); and an unmapped source field can be mapped to a field from a list. **Your changes** lists every difference from the built package, kept in the browser until you download or discard them. **Download datapackage.json** saves the edited package (through the artifact viewer's `downloads` capability when the page runs there) and **Copy JSON** copies it; save it over the package and run `merge.js` again to apply it. The counts at the top of the page change after that run.

While editing, an **Add and edit** panel adds a merged field (with an optional formula), edits or removes a field, deprecates a source's value with a reason, and adds a source from a JSON, CSV, TSV or NDJSON file. The new source's fields are mapped where the names match and the rest are mapped in the panel. The download names the file by its file name only, so save it beside `datapackage.json`. A source's records are not otherwise changed or fetched: fetch scripts still run outside the page.

**Preview** merges the edited package in the page and lists the rows, values, disagreements and problems that change. The page embeds the merge code and a sample of the records, at most 50 rows (rows that differ between sources first) and about 1 MB; an added source keeps up to 100 of its records in the browser. `--preview 200` takes more rows and `--preview 0` leaves the preview, Add source and the sample values in the Map form out, for a smaller page or to keep records out of it. The sample is real source data, so share the page only with people who may see it.

### Report
Per source: records read and matched, records whose key could not be mapped, duplicate keys, value problems (`not a number`, `value not in map`, `not in lookup`, and values that break a [value rule](#value-rules), with samples) every unmapped source field, with counts and a sample, and `fields`: every field the records have (`field`, `count`, 0 when always blank, `sample`, `type`). Plus, for the merged table, `issues` (value rules broken by computed or combined values, `required` and `unique`), disagreements per field and the number of deprecated values.

## Check against ServiceNow CMDB 360 (Multisource CMDB)

| CMDB 360 | Here |
|---|---|
| A discovery source | a source resource; its `name` is the id |
| A CI reported by several discovery sources | a row matched on the primary key across sources |
| `cmdb_multisource_data`: one record per CI and discovery source with the values it proposed | the references in `claims`, one per source and field |
| `sys_object_source`: which source reported the CI, its id there, when | `src`, the references' `record` and `retrieved`, `chk` |
| IRE reconciliation rules: priority per discovery source per class and attribute (lower wins) | `x-priority`, `survivorship.fields[name].priority` |
| Data refresh (staleness) rules | `x-staleDays`, `maxAgeDays`, rule `fresh` |
| Dynamic reconciliation ("last reported", "most reported") | rules `recency`, `majority` |
| The value written to the CI | the preferred statement |

A table of one CI's per-source values and the reconciled value can be built from `cmdb_multisource_data` by giving each discovery source its own resource (its records filtered to that source, the key the CI's `sys_id`). Doing that against a live instance is a follow-up in the ServiceNow proof of concept, now at `poc/hosted-data-table` in [TexasDIR/sn-skills](https://github.com/TexasDIR/sn-skills/pull/238).

## Column flags as annotations

| Flag | Closest standard |
|---|---|
| `l` | Table Schema `title`, OData `Common.Label`, CDS `@title` |
| `tip` | `description`, `Core.Description` |
| `n`, `int` | `type: number` / `integer` |
| `bool` | `type: boolean` (set by merge.js; `trueValues` / `falseValues` give the spellings read as true and false, default yes/no, y/n, true/false, 1/0, on/off) |
| `list`, `listMax` | `type: array` (set by merge.js for array fields other than source links; `x-map` `split` turns a joined string into items), OData `Collection(...)` |
| `sel` | `Common.ValueList` |
| `dh` | `UI.Hidden` |
| `idCols` | `primaryKey`, `UI.HeaderInfo` |
| `wide`, `valueLinks`, `heat`, `tags`, `presets`, `badge`, `img` (with `alt`, `imgW`, `imgH`) | none; kept under `x-table` |
| unit in the label | field `unit` (UCUM), OData `Measures.Unit` |

## Not done yet (follow-ups)
- Build a table from `cmdb_multisource_data` in the ServiceNow PoC (#71).

## OData output

`node merge.js datapackage.json [out.html] --odata DIR` publishes the sources and the merged table as static OData v4 files, so OData clients (Excel, Power BI, SAP tools, scripts) can read them:

- `DIR/$metadata`: one CSDL document with an entity type and entity set per source and one for the merged table. Table Schema types become Edm types (`string` → `Edm.String`, `integer` → `Edm.Int64`, `number` → `Edm.Decimal`, `boolean` → `Edm.Boolean`, `date` → `Edm.Date`, `datetime` → `Edm.DateTimeOffset`, `array` → `Collection(Edm.String)`); the primary key is the `Key`, titles are `Common.Label`, descriptions `Core.Description` and UCUM units `Measures.Unit`. It is the reverse of `schema-from.js`, which reads the same fields back.
- `DIR/<set>.json`: `{"@odata.context": "$metadata#<set>", "value": [...]}`. A source's set holds the values it gave, after mapping and unit conversion, keyed by the merged key (`<field>@hdt.deprecated` marks a deprecated one). The merged set holds the shown values and the status field, with every value's statements (`<field>@hdt.claims`), `@hdt.sources`, `@hdt.checked`, `<field>@hdt.disagree`, `@hdt.disagreeShown` and `@hdt.statusNote` as instance annotations, and `@hdt.meta` and `@hdt.provenance` on the set. This is the feed the table is built from (`merge.js` does that in memory), so it is the [source contract](source-contract.md) with provenance.
- `DIR/index.json`: the service document.
- `DIR/prov.jsonld`: the PROV-O export (or wherever `--prov` says), linked from the merged set's `@hdt.provenance`.

Names that are not OData identifiers have other characters turned into `_` (`network-a` → `network_a`). Static files take no query options (`$filter`, `$top`, `$orderby`): a client reads the whole set.
