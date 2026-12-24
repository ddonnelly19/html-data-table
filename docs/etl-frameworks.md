# ETL frameworks: adopt, borrow or keep

Research for [#200](https://github.com/ddonnelly19/html-data-table/issues/200), done 2026-12-24. The question was whether an existing ETL framework should take over part of the pipeline in `packages/extract`, `packages/feed` and `packages/multisource`.

## Recommendation

**Keep the pipeline and adopt no framework now.** We found none that writes the OData feed of the [source contract](source-contract.md) or documents provenance for each value. Each would add a large dependency or a second runtime and still need our own code for those two parts.

| Step | Recommendation | Why |
|---|---|---|
| Extract | Keep | `packages/extract` already has retries, a resumable cache, OData paging and a fetch record, with no dependencies. Consider Crawlee inside a project's own fetch script when a site needs a browser, proxies or link discovery. |
| Snapshot to feed | Write it once, in `packages/feed` ([#201](https://github.com/ddonnelly19/html-data-table/issues/201)) | We found no framework that writes this format. `packages/feed` owns the contract, and `packages/extract` can call it. |
| Schema changes | Borrow from dlt ([#202](https://github.com/ddonnelly19/html-data-table/issues/202)) | Its schema contracts can stop a load when a source changes shape. We don't report that. |
| Map and merge | Keep | The merge rules can be written in SQL, but the statements, ranks and reasons would still be ours to write. |
| Validate | Keep | Frictionless already reads our `datapackage.json`, so a project can run it as an extra check. |
| Provenance | Keep PROV-O | See [ETL and PROV-O](#etl-and-prov-o). |

Look again if a source grows past what fits in memory, if there are dozens of sources on a schedule, or if a project already runs Python. DuckDB is the first one to try for size, and dlt for many API sources.

## Comparison

"Provenance" is the finest level the linked documentation describes.

| Candidate | Covers | Provenance | Output for our contract | Runtime and cost | License | Latest release |
|---|---|---|---|---|---|---|
| [dlt](https://dlthub.com/docs/general-usage/destination-tables) | Extract, schema inference, flattening, load | Row and load (`_dlt_id`, `_dlt_load_id`) | [Parquet, CSV, JSONL or SQL](https://dlthub.com/docs/dlt-ecosystem/file-formats.md), no OData | Python library, 56 MB installed | Apache-2.0 | 1.34.0, 2026-12-22 |
| [Singer and Meltano](https://sdk.meltano.com/en/main/stream_maps.html) | Extract and load through taps and targets. The mappers don't join or aggregate. | [Row timestamps](https://sdk.meltano.com/en/main/implementation/record_metadata.html) (`_sdc_*`) | Would need our own target | Python | MIT (Meltano), Apache-2.0 (SDK) | 4.5.0, 2026-12-24 |
| [Airbyte](https://docs.airbyte.com/platform/using-airbyte/getting-started/oss-quickstart) | Extract and load through connectors | Not checked | Would need our own destination | A server on Kubernetes in Docker, 4 CPUs and 8 GB recommended | [ELv2](https://docs.airbyte.com/developer-guides/licenses), protocol MIT | Python CDK 7.53.0, 2026-12-21 |
| [Apache Hop](https://hop.apache.org/dev-manual/next/lineage.html) | Extract, map, merge, load | Run, transform, file and column. Its docs rule out facts that exist only per row. | [Reads OData v4](https://hop.apache.org/manual/next/pipeline/transforms/odata-input.html) with paging. We found no OData output. | [Java, 4 GB RAM](https://hop.apache.org/manual/next/installation-configuration.html) | Apache-2.0 | [2.20.0](https://hop.apache.org/download/) |
| [Frictionless Framework](https://pypi.org/project/frictionless/) | Describe, extract, validate, transform | None found | Shares our `datapackage.json` | Python. The JavaScript packages were last released in 2020 to 2022. | MIT | 5.21.0, 2026-10-15 |
| [DuckDB](https://duckdb.org/docs/2.0/data/json/overview) | Read JSON and CSV, map, merge in SQL | [Column](https://www.duckdb.org/community_extensions/extensions/duck_lineage), through a community extension | Would need our own feed writer | Node or Python, 95 MB in Node | MIT | 2.0.1, 2026-11-20 |
| [dbt Core](https://docs.getdbt.com/docs/explore/column-level-lineage) | SQL transforms on data already loaded | Column. Local use needs v2, whose [alpha came out in June 2026](https://docs.getdbt.com/blog/dbt-core-v2-is-here). | Would need our own feed writer | Python (v1) or Rust (v2), plus a database | Apache-2.0 | 1.12.8, 2026-12-02 |
| [SQLMesh](https://sqlmesh.readthedocs.io/en/latest/_readthedocs/html/sqlmesh/core/lineage.html) | SQL transforms on data already loaded | Column | Would need our own feed writer | Python, plus a database. A [Linux Foundation project](https://www.linuxfoundation.org/press/linux-foundation-welcomes-sqlmesh-project) since March 2026. | Apache-2.0 | 0.237.0, 2026-12-11 |
| [Crawlee](https://cdn.jsdelivr.net/npm/@crawlee/http@4.0.0/README.md) | Extract from web pages: queue, retries, storage, proxies | None found | Would need our own feed writer | Node 22.15 or later | Apache-2.0 | 4.0.2, 2026-12-18 |

Versions, dates and most licenses come from the PyPI and npm registries. Among smaller Node ETL libraries, `openetl` last released in April 2025 and `etl` in May 2024, so neither was taken further.

## What we tried

Small trials on synthetic data. They show behavior, not speed at scale.

**dlt 1.34.0**, loading a two-record snapshot with nested objects and lists into DuckDB:

- It flattened nested objects into columns and lists into child tables, much like the feeds our projects write.
- A number column holding `300` and `250.5` became two columns, `engine__power_hp` and `engine__power_hp__v_double`, each blank where the other had the value. A text value in a number column was split the same way. This is its documented [variant column](https://dlthub.com/docs/general-usage/schema-evolution) behavior, and declaring types avoids it. JSON has one number type, so every such field would need a declaration.
- A field blank in every row was dropped, with a warning.

**DuckDB 2.0.1**, redoing the merge of [`examples/multisource`](../examples/multisource/datapackage.json) for elevation, temperature and wind:

- One query gave the same shown value as `merge.js` in all 13 cells, including unit conversion, source priority and one deprecated value. The deprecated value was written into the query by hand.
- It kept a list of each source's value only because the query built one. Ranks, reasons, original values, record links and tolerance were not reproduced.

**Frictionless 5.21.0**, run as `frictionless validate examples/multisource/datapackage.json`: it read the package despite our `x-` properties and passed both sources. It failed the merged resource because `stations.json` is not committed.

## ETL and PROV-O

Yes, they tie in. [PROV-O](https://www.w3.org/TR/prov-o/) describes entities, the activities that use and generate them, and the agents responsible. An ETL run fits that directly:

| ETL | PROV-O | In `prov.jsonld` today |
|---|---|---|
| Source, snapshot, feed, merged table | `prov:Entity` | Sources, records, values and merged cells |
| Fetch, convert, merge | `prov:Activity` with start and end times | Fetch and merge |
| Tool and version | `prov:SoftwareAgent` | The fetch agent |
| Step input and output | `prov:used`, `prov:wasGeneratedBy` | Yes |
| Shown value traced to a source value | `prov:wasDerivedFrom` | Yes, for each cell |

Two pieces are missing. A project's own snapshot-to-feed step is not recorded as an activity, and the merge activity names no software agent. The first is part of #201.

We found no PROV-O export in the documentation we read for these frameworks. The common format among them is [OpenLineage](https://openlineage.io/docs/spec/object-model), which describes jobs, runs and datasets. [Hop](https://hop.apache.org/manual/next/technology/openlineage/index.html) emits it, and dlt has an [add-on](https://pypi.org/project/dlt-openlineage/). Its terms map onto PROV-O by our reading: a run is an activity, a dataset is an entity, and a job is the plan the run followed. That covers the run and dataset levels, with columns as an extra. It would not replace our per-value statements.

So if a project ever uses a framework for a step, record that run as an `x-fetch` record, or link its own PROV-O document with `x-prov`. Both already end up in the export.

## Limits of this research

- The converters in downstream projects were not compared line by line. #201 describes the behavior they need to share.
- Airbyte, Hop, Meltano, dbt, SQLMesh and Crawlee were judged from their documentation and were not run.
