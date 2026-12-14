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
const fs = require('fs'), path = require('path'), cp = require('child_process');

const sleep = ms => new Promise(r => setTimeout(r, ms));
/** Local calendar date, YYYY-MM-DD: the value of x-retrieved. */
const date = iso => { const d = new Date(iso); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` };
/** The git commit of the project, or undefined outside a repository. */
const commit = cwd => { try { return cp.execFileSync('git', ['rev-parse', 'HEAD'], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() } catch { return undefined } };

/**
 * GET a URL as text or JSON. Retries 429 and 5xx (and network errors) with a growing wait; any other status fails at once.
 * opts: {headers, retries (3), delayMs (500), signal}. Headers carry credentials, so this is for scripts, never the page.
 */
async function get(url, as = 'text', opts = {}) {
  const { headers = {}, retries = 3, delayMs = 500 } = opts;
  for (let i = 0; ; i++) {
    let r;
    try { r = await fetch(url, { headers, signal: opts.signal }) } catch (e) { if (i >= retries) throw new Error(`${url}: ${e.message}`); await sleep(delayMs * 2 ** i); continue }
    if (r.ok) return as === 'json' ? r.json() : r.text();
    if ((r.status === 429 || r.status >= 500) && i < retries) { await sleep(delayMs * 2 ** i); continue }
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

/** Reads records from a file saved by hand (a site that blocks scripts): a snapshot file, or a bare JSON array or object. */
function importFrom(file) {
  const j = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  if (j && !Array.isArray(j) && typeof j === 'object' && 'records' in j && ('source' in j || 'fetch' in j)) return { records: j.records, retrieved: j.retrieved, endpoints: j.url ? [j.url] : undefined };
  return { records: j };
}

/**
 * opts: {dir (project folder holding data/ and datapackage.json), dataDir, packageFile, agent {name, version, url}, repoDir (for the commit)}.
 * Returns {save, run, get, pool, importFrom, date}.
 */
function createExtractor(opts = {}) {
  const dir = opts.dir || process.cwd();
  const dataDir = opts.dataDir || path.join(dir, 'data');
  const packageFile = opts.packageFile || path.join(dir, 'datapackage.json');
  const repoDir = opts.repoDir || dir;
  if (!opts.agent || !opts.agent.name) throw new Error('createExtractor: agent.name is required (the software that fetched the data)');
  const agent = opts.agent;

  /**
   * Runs one fetch, saves data/<name>.json and records how it was fetched.
   * call: {method, endpoints[], arguments?, note?, retrieved?}; `retrieved` (YYYY-MM-DD) overrides today for an imported file.
   * run(): the records (an array or an object). Nothing is written if it throws.
   */
  async function save(name, call, run) {
    if (!call || !call.method || !Array.isArray(call.endpoints) || !call.endpoints.length) throw new Error(`${name}: call needs a method and at least one endpoint`);
    const startedAt = new Date().toISOString();
    const records = await run();
    if (records == null || typeof records !== 'object') throw new Error(`${name}: the fetch returned no records`);
    const count = Array.isArray(records) ? records.length : Object.keys(records).length;
    const { retrieved: given, ...rest } = call;
    const sha = commit(repoDir);
    const fetched = { agent, ...rest, startedAt, endedAt: new Date().toISOString(), ...(sha ? { commit: sha } : {}), records: count };
    const retrieved = given || date(startedAt);
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(path.join(dataDir, `${name}.json`), JSON.stringify({ source: name, url: call.endpoints[0], retrieved, fetch: fetched, records }) + '\n');
    console.log(`${name}: ${count} records`);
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

  /**
   * Command line: `<script> [name ...] [--from <saved file>]`. Runs the named sources (all when none are named), one after another;
   * a failure is printed, sets exitCode 1 and does not stop the others. sources: {name: () => Promise}. With --from the sources
   * receive the file as `run(from)`, so a source can import it instead of fetching.
   */
  async function run(sources, argv = []) {
    const i = argv.indexOf('--from'), from = i >= 0 ? argv[i + 1] : undefined;
    if (i >= 0 && !from) throw new Error('--from needs a file');
    const wanted = argv.filter((a, k) => !a.startsWith('--') && !(i >= 0 && k === i + 1));
    const unknown = wanted.filter(n => !(n in sources));
    if (unknown.length) throw new Error(`unknown source: ${unknown.join(', ')} (have: ${Object.keys(sources).join(', ')})`);
    if (from && wanted.length !== 1) throw new Error('--from needs exactly one named source');
    for (const [name, fn] of Object.entries(sources)) {
      if (wanted.length && !wanted.includes(name)) continue;
      try { await fn(from) } catch (e) { console.error(`${name}: ${e.message}`); process.exitCode = 1 }
    }
  }

  return { save, run, get, pool, importFrom, date, dir, dataDir, packageFile };
}

module.exports = { createExtractor, get, pool, importFrom, date, commit };
