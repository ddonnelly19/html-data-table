/// <reference types="node" />
// Extract step for a multi-source table. A project's fetch script gets each source's records however it likes (a REST API, a scraped page,
// a ServiceNow table through a bridge, a file saved from a browser) and hands them to save(), which writes the snapshot file
// data/<source>.json = {source, url, retrieved, fetch, records} and sets that resource's x-retrieved and x-fetch in datapackage.json.
// merge.js reads only the snapshot files, so a build is repeatable and a refetch shows up as a data diff.
//
//   const { createExtractor } = require('html-data-table/extract.js');
//   const ex = createExtractor({ dir: __dirname + '/..', agent: { name: 'my-fetch', version: '1.0.0', url: '...' } });
//   ex.run({ mysource: () => ex.save('mysource', { method: 'GET /cars', endpoints: [url] }, () => ex.get(url, 'json')) }, process.argv.slice(2));
//
// Node 18 or later, no dependencies.
const fs = require('fs'), path = require('path'), cp = require('child_process'), crypto = require('crypto');

const sleep = ms => new Promise(r => setTimeout(r, ms));
/** Local calendar date, YYYY-MM-DD: the value of x-retrieved. */
const date = iso => { const d = new Date(iso); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` };
/** '30s', '10m', '24h', '7d' as milliseconds; a number is taken as milliseconds. */
function duration(v) {
  if (typeof v === 'number') return v;
  const m = /^(\d+(?:\.\d+)?)(s|m|h|d)$/.exec(String(v));
  if (!m) throw new Error(`bad duration "${v}" (use 30s, 10m, 24h or 7d)`);
  return Number(m[1]) * { s: 1e3, m: 6e4, h: 36e5, d: 864e5 }[m[2]];
}
/** The git commit of the project, or undefined outside a repository. */
const commit = cwd => { try { return cp.execFileSync('git', ['rev-parse', 'HEAD'], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() } catch { return undefined } };

/** Seconds or an HTTP date in a Retry-After header, as milliseconds from now; null when absent or unreadable. */
function retryAfter(h) {
  if (!h) return null;
  if (/^\d+(\.\d+)?$/.test(h.trim())) return Number(h) * 1e3;
  const t = Date.parse(h); return isNaN(t) ? null : Math.max(0, t - Date.now());
}
/**
 * GET a URL as text or JSON. Retries 429 and 5xx (and network errors and timeouts) with a growing wait, or the server's
 * Retry-After on 429 and 503 (capped at maxWaitMs); any other status fails at once. Each attempt stops after timeoutMs.
 * opts: {headers, retries (3), delayMs (500), timeoutMs (30000), maxWaitMs (120000), signal}. Headers carry credentials,
 * so this is for scripts, never the page.
 */
async function get(url, as = 'text', opts = {}) {
  const { headers = {}, retries = 3, delayMs = 500, timeoutMs = 30000, maxWaitMs = 120000 } = opts;
  for (let i = 0; ; i++) {
    let r;
    const sig = AbortSignal.timeout(timeoutMs), signal = opts.signal ? AbortSignal.any([opts.signal, sig]) : sig;
    let body;
    try { r = await fetch(url, { headers, signal }); if (r.ok) body = await r.text() }
    catch (e) {
      if (opts.signal && opts.signal.aborted) throw e;  // the caller stopped it: no retry
      const why = sig.aborted ? `no answer within ${timeoutMs} ms` : e.message;
      if (i >= retries) throw new Error(`${url}: ${why}`); await sleep(delayMs * 2 ** i); continue
    }
    if (r.ok) { if (as !== 'json') return body; try { return JSON.parse(/** @type {string} */ (body)) } catch (e) { throw new Error(`${url}: not JSON (${e.message})`) } }
    if ((r.status === 429 || r.status >= 500) && i < retries) {
      const ra = (r.status === 429 || r.status === 503) ? retryAfter(r.headers.get('retry-after')) : null;
      await sleep(Math.min(maxWaitMs, ra ?? delayMs * 2 ** i)); continue
    }
    throw new Error(`${url}: HTTP ${r.status}`);
  }
}

/**
 * Runs worker(item, index) for every item with at most `concurrency` at a time, waiting `delayMs` after each call, and returns the
 * results in item order. The first error stops new work and is thrown; catch inside worker to keep going.
 */
async function pool(items, worker, { concurrency = 1, delayMs = 0 } = {}) {
  const out = new Array(items.length);
  let next = 0, failed = null;
  const run = async () => {
    while (!failed && next < items.length) {
      const i = next++;
      try { out[i] = await worker(items[i], i) } catch (e) { failed = failed || e; return }
      if (delayMs) await sleep(delayMs);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(concurrency, items.length)) }, run));
  if (failed) throw failed;
  return out;
}

/** One OData row: drops @odata.* annotations (also prop@odata.type) and turns Decimal / Int64 strings into numbers for the `numeric` fields (an Int64 beyond 2^53 stays a string). */
function odataRow(r, numeric) {
  const o = {};
  for (const [k, v] of Object.entries(r)) {
    if (k.includes('@odata.')) continue;
    const s = typeof v === 'string' ? v.trim() : '';
    o[k] = numeric.has(k) && s !== '' && Number.isFinite(Number(s)) && (!/^-?\d+$/.test(s) || Number.isSafeInteger(Number(s))) ? Number(s) : v;
  }
  return o;
}

/** Reads records from a file saved by hand (a site that blocks scripts): a snapshot file, or a bare JSON array or object. */
function importFrom(file) {
  const j = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  if (j && !Array.isArray(j) && typeof j === 'object' && 'records' in j && ('source' in j || 'fetch' in j)) return { records: j.records, retrieved: j.retrieved, endpoints: j.url ? [j.url] : undefined };
  return { records: j };
}

/**
 * opts: {dir (project folder holding data/ and datapackage.json), dataDir, packageFile, agent {name, version, url}, repoDir (for the commit),
 * cacheDir (default <dir>/.cache; keep it out of git), mode, maxAge, refresh}. The cache and its modes are described in the README.
 * Returns {save, feed, cached, run, get, pool, importFrom, date, settings}.
 */
function createExtractor(opts = {}) {
  const dir = opts.dir || process.cwd();
  const dataDir = opts.dataDir || path.join(dir, 'data');
  const packageFile = opts.packageFile || path.join(dir, 'datapackage.json');
  const repoDir = opts.repoDir || dir;
  if (!opts.agent || !opts.agent.name) throw new Error('createExtractor: agent.name is required (the software that fetched the data)');
  const agent = opts.agent;
  const cacheDir = opts.cacheDir || path.join(dir, '.cache');
  // mode: 'live' (default: use the cache, fetch what is missing or stale), 'precache' (fill the cache, write no snapshot), 'offline' (cache only)
  const settings = { mode: opts.mode || 'live', maxAge: opts.maxAge != null ? duration(opts.maxAge) : Infinity, refresh: !!opts.refresh };
  const stats = {};  // per source: items fetched now and items taken from the cache, with the oldest fetch time
  const stat = n => stats[n] || (stats[n] = { fresh: 0, cached: 0, oldest: null });
  const cacheFile = (source, key) => {
    const k = String(key), safe = k.replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 80);
    return path.join(cacheDir, source, `${safe}-${crypto.createHash('sha1').update(k).digest('hex').slice(0, 8)}.json`);
  };

  /**
   * One item of a long fetch, kept in the cache so a failed run resumes where it stopped and a later run fetches only what is stale.
   * fn() returns something JSON can hold. Live: a cached item younger than maxAge is used (unless refresh), otherwise fn() runs and
   * the result is cached. Offline: the cache only; a missing or stale item throws. Items are cached under the source name, and the
   * next save() of that source records how many came from the cache and the oldest fetch time.
   */
  async function cached(source, key, fn) {
    const file = cacheFile(source, key), st = stat(source), now = Date.now();
    let hit = null;
    if (!settings.refresh || settings.mode === 'offline') try { hit = JSON.parse(fs.readFileSync(file, 'utf8')) } catch { }
    const age = hit ? now - Date.parse(hit.fetchedAt) : 0;
    if (hit && age <= settings.maxAge) {
      st.cached++; if (!st.oldest || hit.fetchedAt < st.oldest) st.oldest = hit.fetchedAt;
      return hit.value;
    }
    if (settings.mode === 'offline') throw new Error(`"${key}" is ${hit ? 'older than --max-age' : 'not in the cache'} (offline)`);
    const value = await fn(), fetchedAt = new Date().toISOString();
    if (value === undefined) throw new Error(`${source}: "${key}" returned nothing to cache`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ key: String(key), fetchedAt, value }) + '\n');
    st.fresh++; if (!st.oldest || fetchedAt < st.oldest) st.oldest = fetchedAt;
    return value;
  }

  /** get() that refuses to touch the network in offline mode, so a source that forgot `cached` fails loudly. */
  const netGet = async (url, as, o) => { if (settings.mode === 'offline') throw new Error(`${url}: offline, and this call is not cached`); return get(url, as, o) };

  /**
   * Reads an OData v4 entity set: GET url with $select, $filter, $orderby and $top, follows @odata.nextLink, and returns the records
   * with every @odata.* annotation dropped. Each page goes through `cached` (key = page URL, never the headers), so --precache,
   * --offline and resuming work. opts: {select (array or string), filter, orderby, top, pageSize (Prefer: odata.maxpagesize),
   * maxPages (default 1000; more throws, so a truncated table is never saved quietly), headers (credentials: sent, never cached or
   * saved), source (cache folder, default 'odata'), schema (an odataSpec result or its fields: Decimal and Int64 that arrive as
   * strings become numbers)}.
   */
  async function odata(url, o = {}) {
    const list = v => encodeURIComponent(Array.isArray(v) ? v.join(',') : v).replace(/%2C/g, ',');
    const q = [];
    if (o.select) q.push('$select=' + list(o.select));
    if (o.filter) q.push('$filter=' + encodeURIComponent(o.filter));
    if (o.orderby) q.push('$orderby=' + list(o.orderby));
    if (o.top != null) q.push('$top=' + Number(o.top));
    let next = q.length ? url + (url.includes('?') ? '&' : '?') + q.join('&') : url;
    const headers = { Accept: 'application/json', ...(o.pageSize ? { Prefer: 'odata.maxpagesize=' + o.pageSize } : {}), ...o.headers };
    const fields = (o.schema && (o.schema.schema ? o.schema.schema.fields : o.schema.fields || o.schema)) || [];
    const numeric = new Set(fields.filter(f => f.type === 'number' || f.type === 'integer').map(f => f.name));
    const maxPages = o.maxPages || 1000, out = [];
    for (let page = 1; next; page++) {
      if (page > maxPages) throw new Error(`${url}: more than ${maxPages} pages (raise maxPages)`);
      const at = next;
      const got = await cached(o.source || 'odata', at, async () => {
        const j = await netGet(at, 'json', { headers });
        if (!j || !Array.isArray(j.value)) throw new Error(`${at}: no "value" array in the response`);
        const nl = j['@odata.nextLink'];
        return { rows: j.value.map(r => odataRow(r, numeric)), next: nl ? new URL(nl, at).href : null };
      });
      out.push(...got.rows);
      if (o.top != null && out.length >= o.top) return out.slice(0, o.top);
      next = got.next;
    }
    return out;
  }
  /** Table Schema fields for an entity type from $metadata (CSDL), through schema-from.js. url: the service root or the $metadata URL. opts: {entity, headers, source}. */
  async function odataSpec(url, o = {}) {
    const meta = /\$metadata$/.test(url) ? url : url.replace(/\/+$/, '') + '/$metadata';
    const xml = await cached(o.source || 'odata', meta, () => netGet(meta, 'text', { headers: { Accept: 'application/xml', ...o.headers } }));
    return require('../feed/schema-from.js').schemaFrom(xml, { format: 'csdl', entity: o.entity });
  }

  /**
   * Runs one fetch, saves data/<name>.json and records how it was fetched.
   * call: {method, endpoints[], arguments?, note?, retrieved?, feed?}; `feed` (fromRecords options, without set being required)
   * also writes the records as an OData feed, see `feed` below; `retrieved` (YYYY-MM-DD) overrides today for an imported file.
   * run(): the records (an array or an object). Nothing is written if it throws.
   */
  async function save(name, call, run) {
    if (!call || !call.method || !Array.isArray(call.endpoints) || !call.endpoints.length) throw new Error(`${name}: call needs a method and at least one endpoint`);
    const startedAt = new Date().toISOString();
    delete stats[name];
    const records = await run();
    if (records == null || typeof records !== 'object') throw new Error(`${name}: the fetch returned no records`);
    const count = Array.isArray(records) ? records.length : Object.keys(records).length;
    if (settings.mode === 'precache') { console.log(`${name}: cached ${stat(name).fresh} fetched now, ${stat(name).cached} already cached; no snapshot written`); return records }
    const { retrieved: given, feed: asFeed, ...rest } = call;
    const cs = stats[name];
    const sha = commit(repoDir);
    const fetched = { agent, ...rest, startedAt, endedAt: new Date().toISOString(), ...(sha ? { commit: sha } : {}), records: count,
      ...(cs && cs.fresh + cs.cached ? { cache: { fresh: cs.fresh, cached: cs.cached, oldest: cs.oldest } } : {}) };
    // with cached items the data is only as fresh as the oldest of them, and survivorship reads this date
    const retrieved = given || date(cs && cs.cached && cs.oldest ? cs.oldest : startedAt);
    const converted = asFeed ? convert(name, records, fetched, asFeed) : null;  // before writing: records that can't convert save nothing
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(path.join(dataDir, `${name}.json`), JSON.stringify({ source: name, url: call.endpoints[0], retrieved, fetch: fetched, records }) + '\n');
    console.log(`${name}: ${count} records`);
    if (converted) writeConverted(name, converted);
    if (!fs.existsSync(packageFile)) return records;
    const pkg = JSON.parse(fs.readFileSync(packageFile, 'utf8'));
    const i = pkg.resources.findIndex(r => r.name === name && r['x-retrieved']);
    if (i >= 0) {
      // x-fetch goes right after x-retrieved so the file stays readable
      const out = {};
      for (const [k, v] of Object.entries(pkg.resources[i])) {
        if (k === 'x-fetch') continue;
        out[k] = k === 'x-retrieved' ? retrieved : v;
        if (k === 'x-retrieved') out['x-fetch'] = fetched;
      }
      pkg.resources[i] = out;
      fs.writeFileSync(packageFile, JSON.stringify(pkg, null, 1) + '\n');
    }
    return records;
  }

  const convert = (name, records, fetched, o) => require('../feed/feed.js').fromRecords(records, { set: name, fetch: fetched, ...o });
  const writeConverted = (name, { files, notes }, to) => {
    const out = to || path.join(dataDir, 'feeds', name);
    fs.rmSync(out, { recursive: true, force: true });
    fs.mkdirSync(out, { recursive: true });
    for (const [f, text] of Object.entries(files)) fs.writeFileSync(path.join(out, f), text);
    for (const n of notes) console.log(`${name}: ${n}`);
    return notes;
  };

  /**
   * Converts the saved snapshot data/<name>.json into an OData feed in data/feeds/<name>/ (opts.dir overrides the folder,
   * which is replaced). opts are fromRecords options (packages/feed/feed.js); set defaults to the source name. Returns the
   * notes: what was left out, blank in every row or written as text.
   */
  function feed(name, o) {
    const snap = JSON.parse(fs.readFileSync(path.join(dataDir, `${name}.json`), 'utf8'));
    const { dir: to, ...rest } = o;
    return writeConverted(name, convert(name, snap.records, snap.fetch, rest), to);
  }

  /**
   * Command line: `<script> [name ...] [--from <saved file>] [--precache | --offline] [--refresh] [--max-age 7d]`. Runs the named sources (all when none are named), one after another;
   * a failure is printed, sets exitCode 1 and does not stop the others. sources: {name: () => Promise}. With --from the sources
   * receive the file as `run(from)`, so a source can import it instead of fetching. Cache flags: --precache fills the cache and writes no
   * snapshot; --offline builds the snapshot from the cache alone and never uses the network; --refresh ignores cached items; --max-age
   * refetches items older than that (30s, 10m, 24h, 7d).
   */
  async function run(sources, argv = []) {
    const val = f => { const j = argv.indexOf(f); if (j >= 0 && (argv[j + 1] === undefined || argv[j + 1].startsWith('--'))) throw new Error(`${f} needs a value`); return j }, i = val('--from'), from = i >= 0 ? argv[i + 1] : undefined, mi = val('--max-age');
    if (argv.includes('--precache') && argv.includes('--offline')) throw new Error('--precache and --offline cannot be combined');
    if (argv.includes('--precache')) settings.mode = 'precache'; else if (argv.includes('--offline')) settings.mode = 'offline';
    if (argv.includes('--refresh')) settings.refresh = true;
    if (mi >= 0) settings.maxAge = duration(argv[mi + 1]);
    const wanted = argv.filter((a, k) => !a.startsWith('--') && !(i >= 0 && k === i + 1) && !(mi >= 0 && k === mi + 1));
    const unknown = wanted.filter(n => !(n in sources));
    if (unknown.length) throw new Error(`unknown source: ${unknown.join(', ')} (have: ${Object.keys(sources).join(', ')})`);
    if (from && wanted.length !== 1) throw new Error('--from needs exactly one named source');
    for (const [name, fn] of Object.entries(sources)) {
      if (wanted.length && !wanted.includes(name)) continue;
      try { await fn(from) } catch (e) { console.error(`${name}: ${e.message}`); process.exitCode = 1 }
    }
  }

  return { save, feed, cached, run, odata, odataSpec, get: netGet, pool, importFrom, date, dir, dataDir, packageFile, cacheDir, settings };
}

module.exports = { createExtractor, get, pool, importFrom, date, commit, duration };
