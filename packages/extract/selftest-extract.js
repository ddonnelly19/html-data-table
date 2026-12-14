// Tests the extract step: snapshot file, x-fetch in the package, retries, pool, --from, the command line, and that merge.js reads the result.
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const { createExtractor, get, pool, importFrom } = require('./index.js');
const { merge } = require('../model/merge.js');
let bad = 0;
const ok = (c, m, x) => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c || x === undefined ? '' : '  ' + JSON.stringify(x))); if (!c) bad++ };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hdt-extract-'));
const quiet = async f => { const l = console.log; console.log = () => {}; try { return await f() } finally { console.log = l } };

let hits = {};
const srv = http.createServer((q, s) => {
  hits[q.url] = (hits[q.url] || 0) + 1;
  if (q.url === '/flaky') return hits[q.url] < 3 ? (s.statusCode = 503, s.end('busy')) : s.end(JSON.stringify([{ id: 'a', n: 'Alpha' }, { id: 'b', n: 'Beta' }]));
  if (q.url === '/missing') return (s.statusCode = 404, s.end('no'));
  if (q.url === '/auth') return q.headers.authorization === 'Bearer t' ? s.end('{"ok":1}') : (s.statusCode = 401, s.end('no'));
  s.end('[]');
});

(async () => {
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + srv.address().port;

  // get
  ok((await get(base + '/flaky', 'json', { delayMs: 1 })).length === 2 && hits['/flaky'] === 3, 'get retries a 503 and returns JSON');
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
  ok(await ex.save('one', { endpoints: [] }, async () => []).then(() => false, e => /method and at least one endpoint/.test(e.message)), 'save refuses a call without method or endpoint');
  ok(await ex.save('one', { method: 'm', endpoints: ['u'] }, async () => null).then(() => false, e => /no records/.test(e.message)), 'save refuses an empty result');
  ok(await Promise.resolve().then(() => createExtractor({ dir })).then(() => false, e => /agent/.test(e.message)), 'createExtractor needs an agent');

  // import a saved file
  const saved = path.join(tmp, 'saved.json');
  fs.writeFileSync(saved, JSON.stringify([{ id: 'c', n: 'Gamma' }]));
  ok(importFrom(saved).records.length === 1, 'importFrom reads a bare array');
  fs.writeFileSync(saved, '\uFEFF' + JSON.stringify({ source: 'two', url: 'https://example.org/two', retrieved: '2026-01-02', fetch: {}, records: [{ id: 'c', n: 'Gamma' }, { id: 'd', n: 'Delta' }] }));
  const im = importFrom(saved);
  ok(im.records.length === 2 && im.retrieved === '2026-01-02' && im.endpoints[0] === 'https://example.org/two', 'importFrom reads a snapshot file (and a BOM)');
  await quiet(() => ex.save('two', { method: 'import of a file saved in a browser', endpoints: im.endpoints, retrieved: im.retrieved }, async () => im.records));
  const two = JSON.parse(fs.readFileSync(pkgFile, 'utf8')).resources[2];
  ok(two['x-retrieved'] === '2026-01-02' && two['x-fetch'].method.startsWith('import'), 'an imported file keeps its own retrieved date');

  // command line
  const ran = [];
  const sources = { one: async f => { ran.push(['one', f]) }, two: async f => { ran.push(['two', f]) }, bad: async () => { throw new Error('nope') } };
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

  // merge reads what was saved
  const res = merge(JSON.parse(fs.readFileSync(pkgFile, 'utf8')), { baseDir: dir });
  ok(res.rows.length === 3, 'merge.js reads the snapshots', res.rows.length);
  ok(JSON.stringify(res.prov()).includes('selftest'), 'the PROV-O export names the fetch agent');

  srv.close();
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(bad ? `\n${bad} FAILED` : '\nALL PASSED');
  process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1) });
