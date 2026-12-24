// Tests the extract step: snapshot file, x-fetch in the package, retries, pool, --from, the command line, and that merge.js reads the result.
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const { createExtractor, get, pool, importFrom } = require('./index.js');
const { merge } = require('../multisource/merge.js');
let bad = 0;
/** @param {any} c @param {string} m @param {any} [x] */
const ok = (c, m, x) => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c || x === undefined ? '' : '  ' + JSON.stringify(x))); if (!c) bad++ };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hdt-extract-'));
/** @param {() => any} f */
const quiet = async f => { const l = console.log; console.log = () => {}; try { return await f() } finally { console.log = l } };

/** @type {Record<string, number>} */
let hits = {};
const srv = http.createServer((/** @type {import('http').IncomingMessage} */ q, /** @type {import('http').ServerResponse} */ s) => {
  const qurl = /** @type {string} */ (q.url);
  hits[qurl] = (hits[qurl] || 0) + 1;
  if (q.url === '/flaky') return hits[q.url] < 3 ? (s.statusCode = 503, s.end('busy')) : s.end(JSON.stringify([{ id: 'a', n: 'Alpha' }, { id: 'b', n: 'Beta' }]));
  if (q.url === '/stall') return;  // never answers
  if (q.url === '/slowdown') return hits[q.url] < 2 ? (s.statusCode = 429, s.setHeader('Retry-After', '1'), s.end('wait')) : s.end('[1]');
  if (q.url === '/missing') return (s.statusCode = 404, s.end('no'));
  if (q.url === '/auth') return q.headers.authorization === 'Bearer t' ? s.end('{"ok":1}') : (s.statusCode = 401, s.end('no'));
  const u = new URL(qurl, 'http://x');
  if (u.pathname === '/odata/Orders') {
    if (q.headers.authorization !== 'Bearer o') return (s.statusCode = 401, s.end(JSON.stringify({ error: { code: '401', message: 'no token' } })));
    const skip = Number(u.searchParams.get('skip') || 0), top = Number(u.searchParams.get('$top') || 100), size = 2, all = [1, 2, 3, 4, 5].map(n => ({ '@odata.etag': 'W/"' + n + '"', ID: n, Name: 'o' + n, Total: String(n) + '.50', Big: n === 5 ? '9007199254740993' : String(n), 'Date@odata.type': '#Date', Date: '2026-01-0' + n, Tags: ['a', 'b'], Note: u.searchParams.get('$select') || null }));
    const rows = all.slice(skip, skip + Math.min(size, top)), more = skip + size < all.length;
    s.setHeader('content-type', 'application/json');
    return s.end(JSON.stringify({ '@odata.context': '$metadata#Orders', value: rows, ...(more ? { '@odata.nextLink': 'Orders?skip=' + (skip + size) + (u.searchParams.has('$select') ? '&$select=' + u.searchParams.get('$select') : '') } : {}) }));
  }
  if (u.pathname === '/odata/loop') return s.end(JSON.stringify({ value: [{ ID: 1 }], '@odata.nextLink': 'loop?p=' + (Number(u.searchParams.get('p') || 0) + 1) }));
  if (u.pathname === '/odata/bad') return s.end('{"x":1}');
  if (u.pathname === '/odata/$metadata') return s.end('<?xml version="1.0"?><edmx:Edmx xmlns:edmx="http://docs.oasis-open.org/odata/ns/edmx" Version="4.0"><edmx:DataServices><Schema xmlns="http://docs.oasis-open.org/odata/ns/edm" Namespace="S"><EntityType Name="Orders"><Key><PropertyRef Name="ID"/></Key><Property Name="ID" Type="Edm.Int32" Nullable="false"/><Property Name="Name" Type="Edm.String"/><Property Name="Total" Type="Edm.Decimal"/><Property Name="Big" Type="Edm.Int64"/><Property Name="Tags" Type="Collection(Edm.String)"/></EntityType></Schema></edmx:DataServices></edmx:Edmx>');
  s.end('[]');
});

(async () => {
  await new Promise(r => srv.listen(0, '127.0.0.1', /** @type {any} */ (r)));
  const base = 'http://127.0.0.1:' + /** @type {import('net').AddressInfo} */ (srv.address()).port;

  // get
  ok((await get(base + '/flaky', 'json', { delayMs: 1 })).length === 2 && hits['/flaky'] === 3, 'get retries a 503 and returns JSON');
  { const t0 = Date.now(); ok(await get(base + '/stall', 'json', { timeoutMs: 200, retries: 1, delayMs: 1 }).then(() => false, e => /no answer within 200 ms/.test(e.message)) && hits['/stall'] === 2 && Date.now() - t0 < 2000, 'get times out a server that never answers, and retries it once'); }
  { const t0 = Date.now(); ok((await get(base + '/slowdown', 'json', { delayMs: 1 })).length === 1 && Date.now() - t0 >= 900, 'get waits for Retry-After on a 429', `${Date.now() - t0} ms`); }
  ok(await get(base + '/slowdown', 'json', { signal: AbortSignal.abort() }).then(() => false, () => true), 'get stops at once when the caller aborts');
  ok(await get(base + '/missing', 'json', { delayMs: 1 }).then(() => false, e => /HTTP 404/.test(e.message)) && hits['/missing'] === 1, 'get fails a 404 at once, with no retry');
  ok((await get(base + '/auth', 'json', { headers: { authorization: 'Bearer t' } })).ok === 1, 'get sends headers');
  ok(await get(base + '/auth', 'json', { retries: 0 }).then(() => false, e => /HTTP 401/.test(e.message)), 'get without the header gets 401');

  // pool
  let live = 0, peak = 0;
  const r = await pool([1, 2, 3, 4, 5, 6], async x => { live++; peak = Math.max(peak, live); await new Promise(z => setTimeout(z, 5)); live--; return x * 2 }, { concurrency: 3 });
  ok(JSON.stringify(r) === '[2,4,6,8,10,12]' && peak === 3, 'pool keeps item order and the concurrency limit', { r, peak });
  const t0 = Date.now();
  await pool([1, 2, 3], async () => 0, { delayMs: 30 });
  ok(Date.now() - t0 >= 80, 'pool waits delayMs after each call');
  const started = [];
  ok(await pool([1, 2, 3, 4], async x => { started.push(x); if (x === 1) throw new Error('boom') }, { concurrency: 1 }).then(() => false, e => e.message === 'boom') && started.length === 1, 'pool stops new work after an error');

  // save
  const dir = path.join(tmp, 'proj');
  fs.mkdirSync(dir);
  const pkgFile = path.join(dir, 'datapackage.json');
  fs.writeFileSync(pkgFile, JSON.stringify({
    name: 't', resources: [
      { name: 'table', path: 'data/table.json', schema: { fields: [{ name: 'id', type: 'string' }, { name: 'name', type: 'string' }], primaryKey: ['id'] }, 'x-merge': { from: ['one', 'two'] } },
      { name: 'one', path: 'data/one.json', format: 'json', 'x-retrieved': '2000-01-01', 'x-priority': 10, 'x-records': '/records', 'x-map': { key: '/id', fields: { name: '/n' } } },
      { name: 'two', path: 'data/two.json', format: 'json', 'x-retrieved': '2000-01-01', 'x-priority': 20, 'x-records': '/records', 'x-map': { key: '/id', fields: { name: '/n' } } },
    ],
  }));
  const ex = createExtractor({ dir, agent: { name: 'selftest', version: '0.0.1', url: 'https://example.org/x' } });
  const recs = await quiet(() => ex.save('one', { method: 'GET /flaky', endpoints: [base + '/flaky'], note: 'n' }, () => ex.get(base + '/flaky', 'json', { delayMs: 1 })));
  const snap = JSON.parse(fs.readFileSync(path.join(dir, 'data', 'one.json'), 'utf8'));
  ok(recs.length === 2 && snap.source === 'one' && snap.url === base + '/flaky' && snap.records.length === 2, 'save writes the snapshot file');
  ok(snap.fetch.agent.name === 'selftest' && snap.fetch.method === 'GET /flaky' && snap.fetch.records === 2 && snap.fetch.note === 'n' && !!snap.fetch.startedAt && !!snap.fetch.endedAt, 'the snapshot carries the fetch record', snap.fetch);
  ok(/^\d{4}-\d\d-\d\d$/.test(snap.retrieved) && snap.retrieved === ex.date(snap.fetch.startedAt), 'retrieved is the local date');
  const pkg = JSON.parse(fs.readFileSync(pkgFile, 'utf8'));
  const r1 = pkg.resources[1], keys = Object.keys(r1);
  ok(r1['x-retrieved'] === snap.retrieved && JSON.stringify(r1['x-fetch']) === JSON.stringify(snap.fetch) && keys.indexOf('x-fetch') === keys.indexOf('x-retrieved') + 1, 'x-retrieved and x-fetch are set in the package, x-fetch right after x-retrieved');
  ok(pkg.resources[2]['x-retrieved'] === '2000-01-01' && !('x-fetch' in pkg.resources[2]), 'other resources are untouched');
  ok(r1['x-map'].key === '/id' && r1['x-priority'] === 10, 'mapping and priority are kept');
  await quiet(() => ex.save('one', { method: 'GET /flaky', endpoints: [base + '/flaky'] }, async () => [{ id: 'a', n: 'Alpha' }]));
  const again = JSON.parse(fs.readFileSync(pkgFile, 'utf8')).resources[1];
  ok(Object.keys(again).filter(k => k === 'x-fetch').length === 1 && again['x-fetch'].records === 1 && !('note' in again['x-fetch']), 'a second save replaces x-fetch, no duplicate');

  await quiet(() => ex.save('two', { method: 'm', endpoints: ['u'], agent: { name: 'other-client', version: '2.0.0' } }, async () => [{ id: 'z' }]));
  ok(JSON.parse(fs.readFileSync(path.join(dir, 'data', 'two.json'), 'utf8')).fetch.agent.name === 'other-client', 'call.agent overrides the default agent (one client package per source)');

  const before = fs.readFileSync(path.join(dir, 'data', 'one.json'), 'utf8');
  ok(await ex.save('one', { method: 'm', endpoints: ['u'] }, async () => { throw new Error('down') }).then(() => false, e => e.message === 'down') && fs.readFileSync(path.join(dir, 'data', 'one.json'), 'utf8') === before, 'a failed fetch leaves the snapshot as it was');
  ok(await ex.save('one', /** @type {any} */ ({ endpoints: [] }), async () => []).then(() => false, e => /method and at least one endpoint/.test(e.message)), 'save refuses a call without method or endpoint');
  ok(await ex.save('one', { method: 'm', endpoints: ['u'] }, async () => null).then(() => false, e => /no records/.test(e.message)), 'save refuses an empty result');
  ok(await Promise.resolve().then(() => createExtractor(/** @type {any} */ ({ dir }))).then(() => false, e => /agent/.test(e.message)), 'createExtractor needs an agent');

  // import a saved file
  const saved = path.join(tmp, 'saved.json');
  fs.writeFileSync(saved, JSON.stringify([{ id: 'c', n: 'Gamma' }]));
  ok(/** @type {any[]} */ (importFrom(saved).records).length === 1, 'importFrom reads a bare array');
  fs.writeFileSync(saved, '\uFEFF' + JSON.stringify({ source: 'two', url: 'https://example.org/two', retrieved: '2026-01-02', fetch: {}, records: [{ id: 'c', n: 'Gamma' }, { id: 'd', n: 'Delta' }] }));
  const im = /** @type {{ records: any[], retrieved: string, endpoints: string[] }} */ (importFrom(saved));
  ok(im.records.length === 2 && im.retrieved === '2026-01-02' && im.endpoints[0] === 'https://example.org/two', 'importFrom reads a snapshot file (and a BOM)');
  await quiet(() => ex.save('two', { method: 'import of a file saved in a browser', endpoints: im.endpoints, retrieved: im.retrieved }, async () => im.records));
  const two = JSON.parse(fs.readFileSync(pkgFile, 'utf8')).resources[2];
  ok(two['x-retrieved'] === '2026-01-02' && two['x-fetch'].method.startsWith('import'), 'an imported file keeps its own retrieved date');

  // command line
  /** @type {any[]} */
  const ran = [];
  const sources = { one: async (/** @type {any} */ f) => { ran.push(['one', f]) }, two: async (/** @type {any} */ f) => { ran.push(['two', f]) }, bad: async () => { throw new Error('nope') } };
  const err = console.error; console.error = () => {};
  process.exitCode = 0;
  await ex.run(sources, []);
  ok(ran.length === 2 && process.exitCode === 1, 'run runs every source; a failure sets exitCode and does not stop the others', ran);
  process.exitCode = 0; ran.length = 0;
  await ex.run(sources, ['two']);
  ok(ran.length === 1 && ran[0][0] === 'two' && process.exitCode === 0, 'run runs only the named source');
  await ex.run(sources, ['two', '--from', saved]);
  ok(ran[1][1] === saved, 'run passes --from to the source');
  ok(await ex.run(sources, ['nope']).then(() => false, e => /unknown source: nope/.test(e.message)), 'run refuses an unknown name');
  ok(await ex.run(sources, ['--from', saved]).then(() => false, e => /exactly one/.test(e.message)), 'run refuses --from without one named source');
  console.error = err;


  // cache: precache first, then build offline
  const cdir = path.join(tmp, 'cache-proj');
  fs.mkdirSync(cdir);
  const cx = createExtractor({ dir: cdir, agent: { name: 'selftest', version: '1' } });
  const slugs = ['a', 'b', 'c', 'd'];
  let calls = 0, /** @type {string | null} */ failOn = null;
  const car = (/** @type {string} */ slug) => cx.cached('cars', slug, async () => { calls++; if (slug === failOn) throw new Error('page down'); return { slug, n: slug.toUpperCase() } });
  const fetchCars = () => cx.save('cars', { method: 'listCars, then getCar(slug)', endpoints: ['https://example.org/'] }, () => cx.pool(slugs, car));
  failOn = 'c';
  ok(await quiet(fetchCars).then(() => false, e => e.message === 'page down') && !fs.existsSync(path.join(cdir, 'data', 'cars.json')), 'a failed run writes no snapshot');
  const kept = fs.readdirSync(path.join(cdir, '.cache', 'cars')).length;
  ok(kept === 2, 'the items fetched before the failure are cached', kept);
  failOn = null; calls = 0;
  const done = await quiet(fetchCars);
  ok(done.length === 4 && calls === 2, 'the next run fetches only the missing items', calls);
  const csnap = JSON.parse(fs.readFileSync(path.join(cdir, 'data', 'cars.json'), 'utf8'));
  ok(csnap.fetch.cache.fresh === 2 && csnap.fetch.cache.cached === 2 && !!csnap.fetch.cache.oldest, 'x-fetch.cache counts fresh and cached items', csnap.fetch.cache);
  calls = 0; await quiet(fetchCars);
  ok(calls === 0, 'a second run fetches nothing');

  // an old item makes the snapshot as old as that item
  const old = fs.readdirSync(path.join(cdir, '.cache', 'cars'))[0], of = path.join(cdir, '.cache', 'cars', old), oj = JSON.parse(fs.readFileSync(of, 'utf8'));
  oj.fetchedAt = '2026-01-05T10:00:00.000Z'; fs.writeFileSync(of, JSON.stringify(oj));
  await quiet(fetchCars);
  const c2 = JSON.parse(fs.readFileSync(path.join(cdir, 'data', 'cars.json'), 'utf8'));
  ok(c2.retrieved === ex.date('2026-01-05T10:00:00.000Z') && c2.fetch.cache.oldest === '2026-01-05T10:00:00.000Z', 'retrieved is the date of the oldest cached item', c2.retrieved);

  cx.settings.maxAge = 1000 * 60 * 60 * 24; calls = 0;
  await quiet(fetchCars);
  ok(calls === 1, 'an item older than maxAge is fetched again', calls);
  cx.settings.maxAge = Infinity; cx.settings.refresh = true; calls = 0;
  await quiet(fetchCars);
  ok(calls === 4, 'refresh fetches every item again', calls);
  cx.settings.refresh = false;

  // precache and offline, as the command line sets them
  fs.rmSync(path.join(cdir, '.cache', 'cars'), { recursive: true }); fs.rmSync(path.join(cdir, 'data'), { recursive: true });
  const src = { cars: () => fetchCars() };
  calls = 0;
  await quiet(() => cx.run(src, ['--precache']));
  ok(calls === 4 && !fs.existsSync(path.join(cdir, 'data', 'cars.json')) && fs.readdirSync(path.join(cdir, '.cache', 'cars')).length === 4, '--precache fills the cache and writes no snapshot');
  calls = 0;
  await quiet(() => cx.run(src, ['--offline']));
  ok(calls === 0 && JSON.parse(fs.readFileSync(path.join(cdir, 'data', 'cars.json'), 'utf8')).records.length === 4, '--offline builds the snapshot from the cache with no fetch');
  fs.rmSync(path.join(cdir, '.cache', 'cars', fs.readdirSync(path.join(cdir, '.cache', 'cars'))[0]));
  process.exitCode = 0;
  await quiet(() => cx.run(src, ['--offline']));
  ok(process.exitCode === 1 && calls === 0, '--offline with a missing item fails and does not fetch'); process.exitCode = 0;
  ok(await cx.get(base + '/flaky', 'json').then(() => false, e => /offline/.test(e.message)), 'get refuses the network offline');
  cx.settings.mode = 'live';
  ok(await cx.run(src, ['--precache', '--offline']).then(() => false, e => /cannot be combined/.test(e.message)), '--precache and --offline cannot be combined');
  ok(await cx.run(src, ['--max-age']).then(() => false, e => /needs a value/.test(e.message)), '--max-age needs a value');
  ok(await cx.run(src, ['--max-age', 'soon']).then(() => false, e => /bad duration/.test(e.message)), '--max-age takes 30s, 10m, 24h or 7d');
  cx.settings.mode = 'live'; cx.settings.maxAge = Infinity;

  // OData v4: paging, query options, annotations, types, credentials, offline
  const odir = path.join(tmp, 'odata-proj');
  fs.mkdirSync(odir);
  const ox = createExtractor({ dir: odir, agent: { name: 'selftest', version: '1' } });
  const O = base + '/odata/Orders', auth = { authorization: 'Bearer o' };
  const spec = await ox.odataSpec(base + '/odata', { entity: 'Orders' });
  ok(spec.schema.fields.map(f => f.type).join() === 'integer,string,number,integer,array' && spec.schema.primaryKey[0] === 'ID', 'odataSpec reads $metadata into Table Schema fields', spec.schema.fields);
  const rows = /** @type {any[]} */ (await ox.odata(O, { headers: auth, schema: spec }));
  ok(rows.length === 5 && rows[4].ID === 5, 'odata follows @odata.nextLink (a relative link) to the last page', rows.length);
  ok(rows.every(r => Object.keys(r).every(k => !k.includes('@odata'))) && rows[0].Date === '2026-01-01' && rows[0].Tags.length === 2, 'odata drops @odata.* annotations and keeps dates and collections');
  ok(rows[0].Total === 1.5 && rows[0].Big === 1 && rows[4].Big === '9007199254740993', 'odata turns Decimal and Int64 strings into numbers when the schema says so (an unsafe Int64 stays a string)', rows.map(r => [r.Total, r.Big]));
  ok((await ox.odata(O, { headers: auth, source: 'plain' }))[0].Total === '1.50', 'without a schema the service\'s strings are kept');
  const top = await ox.odata(O, { headers: auth, top: 3, source: 'top' });
  ok(top.length === 3, 'top stops paging and returns exactly that many', top.length);
  const sel = await ox.odata(O, { headers: auth, select: ['ID', 'Name'], filter: "Name ne 'x'", orderby: 'ID desc', source: 'sel' });
  ok(sel[0].Note === 'ID,Name' && sel.length === 5, 'select reaches the service as $select=ID,Name and survives the next link', sel[0]);
  ok(await ox.odata(O, { source: 'noauth' }).then(() => false, e => /HTTP 401/.test(e.message)), 'a service error fails the fetch');
  ok(await ox.odata(base + '/odata/bad', { source: 'bad' }).then(() => false, e => /no "value" array/.test(e.message)), 'a response without value fails');
  ok(await ox.odata(base + '/odata/loop', { source: 'loop', maxPages: 3 }).then(() => false, e => /more than 3 pages/.test(e.message)), 'maxPages stops a paging loop with an error, not a short table');
  // snapshot through save, then offline from the cache
  const osave = () => ox.save('orders', { method: 'GET Orders', endpoints: [O], arguments: { orderby: 'ID' } }, () => ox.odata(O, { headers: auth, source: 'orders', schema: spec }));
  await quiet(osave);
  const osnap = JSON.parse(fs.readFileSync(path.join(odir, 'data', 'orders.json'), 'utf8'));
  ok(osnap.records.length === 5 && osnap.fetch.cache.fresh === 3 && !JSON.stringify(osnap).includes('Bearer'), 'the snapshot records the fetch and holds no credentials', osnap.fetch.cache);
  ox.settings.mode = 'offline';
  const before2 = JSON.stringify(osnap.records);
  await quiet(osave);
  ok(JSON.stringify(JSON.parse(fs.readFileSync(path.join(odir, 'data', 'orders.json'), 'utf8')).records) === before2, 'offline rebuilds identical records from the cached pages (the headers are not needed)');
  ok(await ox.odata(O, { source: 'never-fetched' }).then(() => false, e => /offline/.test(e.message)), 'odata refuses the network offline');
  ox.settings.mode = 'live';

  // merge reads what was saved
  const res = merge(JSON.parse(fs.readFileSync(pkgFile, 'utf8')), { baseDir: dir });
  ok(res.rows.length === 3, 'merge.js reads the snapshots', res.rows.length);
  ok(JSON.stringify(res.prov()).includes('selftest'), 'the PROV-O export names the fetch agent');

  // feed: a saved snapshot as an OData feed, from save() or afterwards
  const fdir = path.join(tmp, 'feedproj'), fx = createExtractor({ dir: fdir, agent: { name: 'selftest', version: '1' } });
  await quiet(() => fx.save('cars', { method: 'GET /cars', endpoints: ['https://example.org/cars'], feed: { key: 'id', set: 'Cars' } }, async () => [{ id: 1, spec: { hp: 100 } }]));
  const page = () => JSON.parse(fs.readFileSync(path.join(fdir, 'data', 'feeds', 'cars', 'Cars.json'), 'utf8'));
  ok(page().value[0].spec_hp === 100 && page()['@hdt.fetch'].method === 'GET /cars' && !('feed' in page()['@hdt.fetch']) && page()['@hdt.convert'].records === 1, 'save writes the feed with its fetch record', page());
  const notes = await quiet(async () => fx.feed('cars', { key: 'id', set: 'Cars', dir: path.join(tmp, 'elsewhere') }));
  ok(notes.length === 0 && fs.existsSync(path.join(tmp, 'elsewhere', '$metadata')), 'feed() converts a saved snapshot into the folder given');
  const bad2 = await quiet(() => fx.save('dup', { method: 'x', endpoints: ['https://example.org/d'], feed: { key: 'id' } }, async () => [{ id: 1 }, { id: 1 }])).then(() => false, e => /not unique/.test(e.message));
  ok(bad2 && !fs.existsSync(path.join(fdir, 'data', 'dup.json')), 'records that cannot convert save nothing');

  srv.close();
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(bad ? `\n${bad} FAILED` : '\nALL PASSED');
  process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1) });
