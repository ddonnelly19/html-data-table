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

A long fetch (for example a catalog site read one item page per second, about 11 minutes for 650 items) is two jobs: talking to the site, and writing the snapshot. Wrap each item in `cached` and the first becomes resumable and separate from the second:

```js
const item = slug => ex.cached("catalog", slug, () => client.getItem(slug));
ex.save("catalog", call, async () => ex.pool(await listSlugs(), item, { delayMs: 1000 }));
```

```sh
node fetch.js --precache catalog     # slow, network: fills .cache/catalog/, writes no snapshot; re-run after a failure and it resumes
node fetch.js --offline  catalog     # fast, no network: builds data/catalog.json and the x-fetch record from the cache alone
node fetch.js --max-age 7d catalog   # refetch only the items older than a week, then write the snapshot
node fetch.js --refresh  catalog     # ignore the cache
```

Without flags a run uses cached items and fetches the missing ones. Add `.cache/` to the project's `.gitignore`: it holds raw responses, and the snapshot is what gets committed. `--offline` fails on a missing item and makes `get` refuse the network, so a source that forgot `cached` fails loudly instead of fetching. Values must be JSON.

The snapshot is only as fresh as its oldest item, so with cached items `x-retrieved` is the date of the oldest one (survivorship's stale-loses-first rule reads it), and `x-fetch.cache` records `{fresh, cached, oldest}`: how many items came from the network in this run, how many from the cache, and the oldest fetch time.

## Writing a feed

A snapshot can also be written as an OData feed, the form the table reads ([source contract](../../docs/source-contract.md#records-to-a-feed)). Add `feed` to the `save` call, or convert a saved snapshot later:

```js
ex.save("cars", { method: "GET /v1/cars", endpoints: [url], feed: { key: "id", set: "Cars" } }, run);
ex.feed("cars", { key: "id", set: "Cars" });   // data/cars.json -> data/feeds/cars/
```

The options are those of `fromRecords`; `set` defaults to the source name. The folder is replaced, and what was left out or written as text is printed. Records that cannot be converted save nothing.

## OData v4 sources

An OData service is one more source. `ex.odata(url, opts)` reads an entity set and follows `@odata.nextLink` (relative links too), and each page goes through `cached` (key = page URL), so the snapshot gets `x-fetch`, `--precache` and `--offline` like any other source:

```js
const spec = await ex.odataSpec("https://example.org/odata", { entity: "Orders" });   // $metadata -> Table Schema fields
ex.save("orders", { method: "GET Orders", endpoints: [url], arguments: { orderby: "ID" } },
  () => ex.odata(url, { select: ["ID", "Name", "Total"], orderby: "ID", pageSize: 500, schema: spec, headers: { Authorization: "Bearer " + process.env.ODATA_TOKEN } }));
```

- Options: `select`, `filter`, `orderby`, `top` (stops paging at that many rows), `pageSize` (`Prefer: odata.maxpagesize`), `maxPages` (default 1000; more throws, so a cut-off table is never saved), `headers`, `source` (cache folder, default `odata`), `schema`.
- Records: `@odata.*` annotations (`@odata.etag`, `Prop@odata.type`) are dropped; Edm.Date and DateTimeOffset arrive as ISO strings and stay as they are; `Collection(...)` stays an array. With `schema` (the `odataSpec` result), Decimal and Int64 values that arrive as strings in number or integer fields become numbers; an Int64 beyond 2^53 stays a string. Without `schema` the service's values are kept as sent.
- `odataSpec(url, {entity})` reads `$metadata` (the service root or the `$metadata` URL) through `schema-from.js` and returns `{name, title, schema: {fields, primaryKey}, notes}`. It is cached too. Write the fields into `datapackage.json` once; it is not part of every fetch.
- Credentials go in `headers`: they are sent, never put in the cache key, the cache or the snapshot. Pass them from the environment, and give `save` the URL without credentials as the endpoint.
- Not here: OData in the browser, and column filters turned into `$filter` (a follow-up on the run-time loader).

## Helpers

| | |
|---|---|
| `get(url, "json" \| "text", {headers, retries, delayMs, timeoutMs, maxWaitMs, signal})` | GET with retries on 429, 5xx, network errors and timeouts (growing wait, or the server's `Retry-After` on 429 and 503, capped at `maxWaitMs`, default 2 minutes); each attempt stops after `timeoutMs` (default 30 s); any other status fails at once. Headers can carry credentials, so use it in scripts, never in a page |
| `pool(items, worker, {concurrency, delayMs})` | worker per item, at most `concurrency` at once, `delayMs` after each call, results in item order; the first error stops new work |
| `importFrom(file)` | records from a file saved by hand (a site that blocks scripts): a snapshot file or a bare JSON array. Pass its `retrieved` and `endpoints` on to `save` so the date stays the file's own |
| `odata(url, opts)`, `odataSpec(url, opts)` | an OData v4 entity set as records, and its columns from `$metadata` (above) |
| `cached(source, key, fn)` | one item through the cache (above) |
| `run(sources, argv)` | command line: `script [name ...] [--from file] [--precache \| --offline] [--refresh] [--max-age 7d]`. Runs the named sources (all when none), one failing does not stop the rest and sets `exitCode` 1 |

Checked by [selftest-extract.js](selftest-extract.js) (`npm test`): retries, pool limits, the snapshot and `x-fetch` write-back, an import, OData paging, annotations, types and offline mode against a mock service, the command line, and that `merge.js` reads the result.
