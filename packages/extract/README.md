# @hdt/extract

The extract step of a multi-source table: get each source's records, save them unchanged, record how they were fetched. No dependencies, Node 18 or later.

```js
const { createExtractor } = require("html-data-table/extract.js");
const ex = createExtractor({ dir: __dirname + "/..", agent: { name: "my-table/fetch", version: "1.0.0", url: "https://github.com/me/my-table" } });

ex.run({
  cars: () => ex.save("cars", { method: "GET /v1/cars", endpoints: ["https://example.org/v1/cars"] },
                      () => ex.get("https://example.org/v1/cars", "json")),
}, process.argv.slice(2));
```

## The contract

`save(name, call, run)` calls `run()` for the records and writes two things:

| Where | What |
|---|---|
| `data/<name>.json` | `{source, url, retrieved, fetch, records}`: the records exactly as the source gave them |
| `datapackage.json`, resource `<name>` | `x-retrieved` (local date) and `x-fetch` right after it: `agent` (name, version, url), `method`, `arguments`, `endpoints`, `startedAt`, `endedAt`, `commit` (the project's git HEAD), `records`, `note` |

`agent` defaults to the one given to `createExtractor`; pass `call.agent` when each source has its own client package.

`merge.js` reads only the snapshot files (give the resource `path: "data/<name>.json"` and `x-records: "/records"`), so a build is repeatable and a refetch shows up as a data diff. `x-fetch` becomes the PROV-O fetch activity in the export, so provenance runs from the source to each cell. A fetch that throws writes nothing.

Where the records come from is the project's business: a REST API, a scraped page, a ServiceNow table read through a bridge, a file saved from a browser. Only `x-fetch.method` and `endpoints` say which.

## Cache: precache first, then build

A long fetch (ForzaGarage: a page per car at 1 page/s, about 11 minutes) is two jobs: talking to the site, and writing the snapshot. Wrap each item in `cached` and the first becomes resumable and separate from the second:

```js
const car = slug => ex.cached("forzagarage", slug, () => client.getCar(slug));
ex.save("forzagarage", call, async () => ex.pool(await listSlugs(), car, { delayMs: 1000 }));
```

```sh
node fetch.js --precache forzagarage     # slow, network: fills .cache/forzagarage/, writes no snapshot; re-run after a failure and it resumes
node fetch.js --offline  forzagarage     # fast, no network: builds data/forzagarage.json and the x-fetch record from the cache alone
node fetch.js --max-age 7d forzagarage   # refetch only the items older than a week, then write the snapshot
node fetch.js --refresh  forzagarage     # ignore the cache
```

Without flags a run uses cached items and fetches the missing ones. Add `.cache/` to the project's `.gitignore`: it holds raw responses, and the snapshot is what gets committed. `--offline` fails on a missing item and makes `get` refuse the network, so a source that forgot `cached` fails loudly instead of fetching. Values must be JSON.

The snapshot is only as fresh as its oldest item, so with cached items `x-retrieved` is the date of the oldest one (survivorship's stale-loses-first rule reads it), and `x-fetch.cache` records `{fresh, cached, oldest}`: how many items came from the network in this run, how many from the cache, and the oldest fetch time.

## Helpers

| | |
|---|---|
| `get(url, "json" \| "text", {headers, retries, delayMs})` | GET with retries on 429, 5xx and network errors (growing wait); any other status fails at once. Headers can carry credentials, so use it in scripts, never in a page |
| `pool(items, worker, {concurrency, delayMs})` | worker per item, at most `concurrency` at once, `delayMs` after each call, results in item order; the first error stops new work |
| `importFrom(file)` | records from a file saved by hand (a site that blocks scripts): a snapshot file or a bare JSON array. Pass its `retrieved` and `endpoints` on to `save` so the date stays the file's own |
| `cached(source, key, fn)` | one item through the cache (above) |
| `run(sources, argv)` | command line: `script [name ...] [--from file] [--precache \| --offline] [--refresh] [--max-age 7d]`. Runs the named sources (all when none), one failing does not stop the rest and sets `exitCode` 1 |

Checked by [selftest-extract.js](selftest-extract.js) (`npm test`): retries, pool limits, the snapshot and `x-fetch` write-back, an import, the command line, and that `merge.js` reads the result.
