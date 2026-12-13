# Data model for specs and multi-source rows

Design note for issue #66. Status: prototype (`merge.js`, `validate.js`, `examples/multisource/`).

## What the template consumes

`build.js` fills `template.html` from a spec and a list of rows. That shape stays as it is:

| Part | Holds |
|---|---|
| `spec.config` | `key`, `idCols`, `keyCol`, `presets`, `tags`, `status`, `toggles`, … (see SKILL.md) |
| `spec.cols` | one entry per column: `k`, `l` and display flags (`n`, `int`, `dec`, `money`, `heat`, `sel`, `wide`, `src`, `dh`, `tip`, `badge`, `tags`, `link`) |
| `spec.meta` | `asOf`, `sources: {name: fetch date}` |
| row | the column values, plus `src: [{n, u}]`, `chk`, `status`/`note`, `dis: {col: [{s, v}]}`, `disShown`, and new: `prov` |

New in the row:
- `prov: {col: [{s, id, r, f, v, at}]}`: for each value, every source that gave one, the shown value's source first. `s` source name, `id` the source's unique id, `r` the record's own id in that source, `f` the field in the source (a JSON Pointer), `v` the original value before any mapping, `at` the fetch date. The details panel shows it under each value. `src` and `dis` entries also carry the source `id`.
- `disShown` may be `{col: source}` when the shown source differs by column (it can still be one name for the row).

`build.js` now checks the spec and rows first (`validate.js`) and stops with a list of problems: missing labels, duplicate column keys, `idCols` that are not columns, text in a number column, a malformed `src`, `dis` or `prov`. Old specs that were valid still build unchanged.

## Options compared

| Option | Good | Against | Verdict |
|---|---|---|---|
| SAP CAP CDS (CDL) | Typed entities, associations, `@annotations` for labels and UI | Its own language and compiler; no unit conversion or per-source mapping; heavy for a single-file table | Not as the base; a converter can read it later |
| OData v4 CSDL / `$metadata` | Standard metadata with vocabularies (Core, Common, UI, Measures for units); also a query protocol for sources | XML or CSDL JSON is verbose; says nothing about merging sources or provenance | Good as a *source* format: a follow-up can turn `$metadata` into model fields |
| JSON Schema | Validates any JSON; editor support | Describes documents, not tables: no primary key, units or column display | Used for the file formats (`schema/`), not as the model |
| Frictionless Table Schema | A table model: `fields` with `name`, `title`, `type`, `description`, `primaryKey`, `missingValues`; extensible | No multi-source or mapping part | **Chosen for the fields.** Already used by `examples/planets/schema.json` and the ServiceNow proof of concept (`poc/servicenow/convert.js`) |
| Keep the current shape only | Nothing to learn | No types, units, mappings or validation | The output keeps it, so nothing breaks |

**Recommendation:** describe the merged table's fields as Table Schema fields (plus `unit` and the `x-table` display flags, the same extension the planets schema and the ServiceNow PoC use), and describe each source with a small declarative mapping in the same `model.json`. `merge.js` turns the model and the source files into the current spec and rows, so the template, view links and old specs are untouched.

## `model.json`

```json
{
 "name": "stations", "title": "…", "subtitle": "{count} …", "notes": "…",
 "key": "id",
 "fields": [
  {"name": "id", "title": "Station", "type": "string"},
  {"name": "elev", "title": "Elevation (m)", "type": "integer", "unit": "m"},
  {"name": "kind", "title": "Kind", "type": "string", "x-table": {"sel": 1}}
 ],
 "sources": [
  {"id": "network-a", "name": "Network A", "url": "https://…", "fetched": "2026-12-01", "file": "network-a.json", "records": "/stations",
   "key": "/id",
   "fields": {"elev": {"from": "/elev_m", "unit": "m"}, "kind": {"from": "/type", "map": {"AWS": "Automatic"}}}},
  {"id": "network-b", "name": "Network B", "url": "https://…", "fetched": "2026-12-03", "file": "network-b.csv",
   "key": {"from": "/station_code", "case": "upper"}, "ignore": ["/last_service"],
   "fields": {"elev": {"from": "/elevation_ft", "unit": "ft"}}}
 ],
 "merge": {"order": ["network-a", "network-b"], "fields": {"elev": {"tolerance": "1%"}}},
 "status": {"field": "status"},
 "config": {"rowNoun": "stations"}
}
```

`node merge.js model.json out.html [--spec s.json] [--data d.json] [--report r.json]` prints a per-source summary and writes the page. As a library: `require('./merge.js').merge(model, {baseDir, records})` returns `{spec, rows, report}`.

### Fields
Table Schema fields: `name`, `title`, `type` (`string`, `number`, `integer`, `boolean`, `date`, `array`), `description` (becomes the header tip), plus `unit` (the model's unit, see below) and `x-table` (any column flag; `"column": false` keeps the field out of the table). `key` names the field that identifies an entity across sources.

### Sources
- `id` (required, unique, lower case letters, digits, `-`, `_`, `.`): the stable id that merge rules, the report, `opts.records` and provenance use, so a source can be renamed without breaking them. `name` (the label shown in the page, also unique), `url` (the row link when there is no `link`), `fetched` (the real fetch date, `YYYY-MM-DD`; required).
- `file` (relative to the model): JSON, NDJSON (`.ndjson`, `.jsonl`, or `"format": "ndjson"`) or CSV. `records` is a JSON Pointer to the list or object of records; when it is an object, each property name is the record's `@key`.
- `key`: mapping for the model key. `recordId`: mapping for the record's own id in the source (default: the raw key value), kept in `prov` as `r`. `link`: mapping for the row's source link.
- `fields`: `{modelField: mapping}`. `ignore`: pointers (`*` one level, `**` any depth) left out of the unmapped report. `missing`: extra strings that mean "no value" (always: empty and `—`).

### Mappings
A string is short for `{"from": pointer}`. Steps run in this order:

| Key | Does |
|---|---|
| `from` | JSON Pointer (RFC 6901) into the record, or a list (first non-blank wins), or `@key` |
| `template` | builds text from several fields: `"{/year} {/make} {/model}"` |
| `const` | a fixed value |
| `missing` | values that mean blank for this field, e.g. `["0"]` |
| `match` | regex; keeps the first group (or the whole match) |
| `map` | value map `{"source code": "model value"}`; `"*"` is the default; a value not in the map is reported |
| `lookup` | replaces the value through a named table in `lookups` |
| `case` | `upper` or `lower` (text) |
| `scale`, `offset` | `v × scale + offset` (numbers) |
| `unit` | the source's unit; converted to the field's `unit` |
| `round` | decimals to keep (integers are rounded) |

Text such as `"2,198lb"` or `"997 kg"` parses as a number. Units: mass (kg, g, t, lb, oz), length (m, km, cm, mm, mi, yd, ft, in), speed (m/s, km/h, mph, kn), power (W, kW, hp, PS), torque (N·m, lb·ft), time (s, ms, min, h, d), volume (m³, L, cc, gal), pressure (Pa, kPa, bar, psi), temperature (°C, °F, K) and fraction (%, ratio), with common spellings (`lbs`, `Nm`, `ft·lb`, `kph`, `C`).

`lookups`: `{name: {from-value: to-value}}`, or `{name: {"file": …, "records": pointer, "key": pointer, "value": pointer}}` to build one from a file (for example an ID cross-reference).

### Merge rules
Modelled on ServiceNow IRE reconciliation rules (a priority per discovery source, per attribute, plus data refresh rules):
- Source `priority` (on the source; a number, lower wins). Sources without one rank after those with one, in list order.
- `merge.fields[name].priority`: `{sourceId: number}` for one field, overriding the source priorities (for example: prefer the inventory system for serial numbers but the monitoring tool for IP address). Sources not in the map rank after those in it.
- `order`: a shorter way to give precedence, as a list of source ids, in `merge` or per field.
- `rule`: `priority` (default) or `newest` (latest `fetched` first, ignoring priority). Equal priorities are broken by the latest fetch, then source order.
- Staleness: source `staleDays`, or `maxAgeDays` in `merge` or per field (it wins over `staleDays`): a value fetched more than that many days before `asOf` loses to any fresh one, whatever its priority.
- `tolerance`: when two values count as the same: a number (absolute) or `"2%"`. Default: the same at the column's display precision (`dec`, default 1; whole numbers for integers). `compare: "ci"` compares text case-insensitively.
- `flag: false`: pick a value but never mark a disagreement (e.g. names spelled differently).

The shown value is the first by those rules. When another source's value is not the same, the cell gets `dis` (all values) and `disShown`. With `status`, each row gets `status` (`Verified (n sources)`, `Sources disagree`, `Single source`) and a `note` naming the fields that disagree; the spec gets a Data Status column and colors.

### Report
For each source: records read, matched, records whose key could not be mapped, duplicate keys, value problems (`not a number`, `value not in map`, `not in lookup`, with samples) and **unmapped fields**: every leaf field the source has that no mapping reads and `ignore` does not cover, with how many records have it and a sample. Plus the number of disagreements per field. Nothing is dropped silently.

## Check against ServiceNow CMDB 360 (Multisource CMDB)

| CMDB 360 | Here |
|---|---|
| A discovery source (`discovery_source` choice) | a source with its unique `id` |
| A CI reported by several discovery sources | an entity (row) matched on `key` across sources |
| `cmdb_multisource_data`: one record per CI and discovery source with the values that source proposed | `prov[field]`: one entry per source with its value, original field and fetch date |
| `sys_object_source`: which source reported the CI, its id for the CI there (`id`), and when | `src` (source ids and links), `prov[…].r` and `chk` |
| IRE reconciliation rules: source priority per class and attribute (lower wins) | source `priority`, and `merge.fields[name].priority` per attribute |
| Data refresh (staleness) rules per source | source `staleDays`, `maxAgeDays` |
| Dynamic reconciliation ("last reported") when no rule applies | `rule: "newest"`; ties broken by the latest fetch |
| The value written to the CI | the shown value |
| Values that lost | `dis` (when they differ) and the rest of `prov` |
| Recompute after changing rules | rerun `merge.js` |

A table of one CI's per-source values and the reconciled value can be built from `cmdb_multisource_data` by treating each discovery source as a source (`records` filtered to that source, `key` the CI's `sys_id`) with one field mapping per attribute. Doing that against a live instance is a follow-up for `poc/servicenow`.

## Column flags as annotations

| Flag | Closest standard annotation |
|---|---|
| `l` | Table Schema `title`, OData `Common.Label`, CDS `@title` |
| `tip` | `description`, `Core.Description` |
| `n`, `int` | `type: number` / `integer` |
| `sel` | `Common.ValueList` / a choice field |
| `dh` | `UI.Hidden` (in the column picker, not removed) |
| `idCols` | `primaryKey`, `UI.HeaderInfo` |
| `wide`, `heat`, `tags`, `presets`, `badge` | no standard equivalent; kept under `x-table` |
| `unit` | `Measures.Unit` |

## Other standards to align with

Borrow names and ideas from these rather than adopt them whole:

| Standard | What it covers | How it applies |
|---|---|---|
| W3C PROV (PROV-O, PROV-JSON) | Provenance: entities, activities, `wasDerivedFrom`, `generatedAtTime`, `hadPrimarySource` | `prov` entries map onto it (value derived from source record `r`, field `f`, at `at`); add a PROV JSON-LD export |
| Wikidata statement model | Several values per property, each with references ("stated in", "retrieved") and a rank (preferred, normal, deprecated) | Shown value = preferred, `dis` = normal; add a *deprecated* rank to mark a source's value as known wrong |
| MDM survivorship rules (golden record) | General form of IRE reconciliation: source trust, recency, completeness, frequency | Add `mostComplete` and `majority` rules beside `priority` and `newest` |
| Frictionless Data Package | Datasets of several resources (path, format, schema, sources, licenses) | Describe `sources[]` as Data Package resources, with a license per source |
| UCUM (or QUDT) | Standard unit codes; used by OData's Measures vocabulary | Accept UCUM codes (`[lb_av]`, `km/h`, `Cel`) in `unit` |
| RML / R2RML | W3C declarative mappings from JSON, CSV or SQL sources | Same idea as the per-source mappings; too heavy here, but a model could be generated from one |
| OpenLineage | Lineage events for data pipelines | Could record each `merge.js` run (inputs, fetch dates, output) |

## Not done yet (follow-ups)
- Read OData `$metadata` or CDS into model fields.
- Build a table from `cmdb_multisource_data` in the ServiceNow PoC.
- Show `prov` in the Compare view and in JSON export.
- Majority-vote ("most reported") rule; priorities per class when a table mixes classes.
- Formula fields (computed from other model fields after the merge).
- Align with the standards above: PROV export, a deprecated rank, `mostComplete`/`majority` rules, Data Package sources with licenses, UCUM unit codes.
