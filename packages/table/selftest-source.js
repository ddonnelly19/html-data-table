#!/usr/bin/env node
// Self-test for config.source (rows loaded when the page opens) and the default view.
// Usage: node selftest-source.js   (needs Playwright, like selftest.js). Serves test data from a local HTTP server.
const path=require('path'),fs=require('fs'),os=require('os'),http=require('http');
const pw=require('playwright');
const {build}=require('./build.js');
let fails=0;
/** @param {string} name @param {any} cond @param {string} [info] */
const ok=(name,cond,info='')=>{console.log((cond?'PASS ':'FAIL ')+name+(info?'  ('+info+')':''));if(!cond)fails++};
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'hdt-source-'));
const items=[{id:'a',kind:'Rock',mass:{kg:'1,200'},tags:'x;y'},{id:'b',kind:'Gas',mass:{kg:'30'},tags:''},{id:'c',kind:'Rock',mass:{kg:'450.5'},tags:'z'}];
const csv='id,kind,mass\r\nd,Ice,"2,000"\r\ne,Rock,15\r\n';
const dups=[{id:'a',kind:'Rock'},{id:'a',kind:'Gas'}];
/** @type {Record<string, string[]>} */
/** @type {Record<string, string[]>} */
const files={'/data.json':[JSON.stringify({items}),'application/json'],'/data.csv':[csv,'text/csv'],'/dups.json':[JSON.stringify(dups),'application/json'],
  '/data.ndjson':[items.map(i=>JSON.stringify(i)).join('\n'),'application/x-ndjson'],
  // an OData v4 entity set served in three pages (relative @odata.nextLink), with annotations and Decimal values as strings
  '/od/p1':[JSON.stringify({'@odata.context':'$metadata#Items','value':[{'@odata.etag':'W/"1"',id:'o1',kind:'Rock',mass:'1200'},{id:'o2',kind:'Gas',mass:'30.5'}],'@odata.nextLink':'p2?$skiptoken=2'}),'application/json'],
  '/od/p2':[JSON.stringify({'@odata.context':'$metadata#Items','value':[{id:'o3',kind:'Ice',mass:'7'},{id:'o4',kind:'Rock',mass:'8'}],'@odata.nextLink':'/od/p3'}),'application/json'],
  '/od/p3':[JSON.stringify({'@odata.context':'$metadata#Items','value':[{id:'o5',kind:'Gas',mass:'9'}]}),'application/json']};
const server=http.createServer((/** @type {import('http').IncomingMessage} */ req,/** @type {import('http').ServerResponse} */ res)=>{const f=files[/** @type {string} */ (req.url).split('?')[0]];if(!f){res.writeHead(404);res.end('nope');return}
  res.writeHead(200,{'content-type':f[1],'access-control-allow-origin':'*'});res.end(f[0])});
const cols=[{k:'id',l:'Id'},{k:'kind',l:'Kind',sel:1},{k:'mass',l:'Mass',n:1,int:1,unit:'kg'}];
const snapshot=[{id:'old1',kind:'Old',mass:1},{id:'old2',kind:'Old',mass:2}];
/** @param {string} name @param {any} source @param {Record<string, any>} [extra] */
/** @param {string} name @param {any} source @param {Record<string, any>} [extra] */
const page=(name,source,extra={},scripts=/** @type {string[]} */ ([]),subtitle='')=>{const f=path.join(dir,name+'.html');
  fs.writeFileSync(f,build({title:name,subtitle,notes:'',config:Object.assign({key:name,idCols:['id'],source},extra),cols,meta:{asOf:'2026-01-01',sources:{}}},snapshot,undefined,{scripts}));return f};
let hits=0;
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',()=>r(undefined)));const base='http://127.0.0.1:'+/** @type {import('net').AddressInfo} */ (server.address()).port;
 const browser=await pw[/** @type {'chromium'} */ (process.env.HDT_BROWSER||'chromium')].launch();
 /** @param {string} file */
 const open=async(file,hash='')=>{const ctx=await browser.newContext(),p=await ctx.newPage(),/** @type {string[]} */ errs=[];p.on('pageerror',e=>errs.push(e.message));
   await p.goto(base+'/__page/'+path.basename(file)+hash);return{ctx,p,errs}};
 // serve the built pages from the same server (fetch needs http, and a relative URL then works)
 server.removeAllListeners('request');
 server.on('request',(/** @type {import('http').IncomingMessage} */ req,/** @type {import('http').ServerResponse} */ res)=>{const u=/** @type {string} */ (req.url).split(/[?#]/)[0];
   if(u.startsWith('/__page/')){const f=path.join(dir,decodeURIComponent(u.slice(8)));res.writeHead(200,{'content-type':'text/html'});res.end(fs.readFileSync(f));return}
   if(u==='/m/flaky.json'&&hits++===0){res.writeHead(500);res.end('first call fails');return}  // succeeds on the retry
   const f=files[u];if(!f){res.writeHead(404);res.end('nope');return}res.writeHead(200,{'content-type':f[1]});res.end(f[0])});
 /** @param {import('playwright').Page} p */
 const rowsOf=p=>p.evaluate(()=>/** @type {any} */ (window)._shown.map((/** @type {any} */ d)=>d.id).join());

 // JSON, records pointer, nested field, text number with a thousands comma, list column
 let f=page('json',{url:'/data.json',records:'/items',fields:{mass:'/mass/kg'}});
 let s=await open(f);await s.p.waitForSelector('#t tbody tr');
 ok('JSON: rows come from the URL, not the snapshot',await rowsOf(s.p)==='a,b,c',await rowsOf(s.p));
 ok('JSON: "1,200" becomes the number 1200, and filters as one',await s.p.evaluate(()=>/** @type {any} */ (window)._shown[0].mass===1200&&/** @type {any} */ (window)._shown[2].mass===451));
 ok('JSON: freshness line names the host and today',await s.p.evaluate(()=>/Data as of/.test(/** @type {any} */ (document.getElementById('fresh')).textContent)&&/127\.0\.0\.1/.test(/** @type {any} */ (document.getElementById('fresh')).textContent)));
 ok('JSON: no banner when everything loads',await s.p.locator('#hdt-load').count()===0);
 ok('JSON: no page errors',s.errs.length===0,s.errs.join('; '));
 // per-value statements on fetched rows
 {const c=await s.p.evaluate(()=>/** @type {any} */ (window)._shown[0].claims);const r=c&&c.mass&&c.mass[0];
 ok('claims: a fetched value has one preferred statement with its source, record, field, original and fetch date',!!r&&r.value===1200&&r.rank==='preferred'&&r.refs.length===1&&/127\.0\.0\.1/.test(r.refs[0].source)&&r.refs[0].record==='a'&&r.refs[0].field==='/mass/kg'&&r.refs[0].original==='1,200'&&/^\d{4}-\d\d-\d\d$/.test(r.refs[0].retrieved),JSON.stringify(r));
 ok('claims: every shown value has one',!!c&&!!c.kind&&!!c.mass)}
 await s.p.click('#t tbody tr:first-child td:nth-child(2)');await s.p.waitForTimeout(250);
 ok('claims: the details panel shows the source, original value and date, and offers Source values',await s.p.evaluate(()=>{const d=/** @type {any} */ (document.getElementById('detail')).innerHTML;return /127\.0\.0\.1:\d+ #a/.test(d)&&/1,200/.test(d)&&!!document.querySelector('#detail [data-a="srcv"]')}),await s.p.evaluate(()=>/** @type {any} */ (document.getElementById('detail')).className+' '+/** @type {any} */ (document.getElementById('detail')).innerHTML.replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').slice(0,300)));
 await s.p.keyboard.press('Escape');
 await s.p.fill('thead tr.f th:nth-child(3) input','>100');
 ok('JSON: number filter works on loaded rows',await rowsOf(s.p)==='a,c',await rowsOf(s.p));
 await s.ctx.close();
 // OData (#163): the loader follows @odata.nextLink, drops annotations, reads Decimal strings as numbers; maxPages stops it with a warning
 f=page('odata',{url:'/od/p1'});s=await open(f);await s.p.waitForSelector('#t tbody tr');
 ok('OData: every page is loaded, annotations dropped, numbers read',await rowsOf(s.p)==='o1,o2,o3,o4,o5'&&await s.p.evaluate(()=>{const d=/** @type {any} */ (window)._shown;return d[0].mass===1200&&!Object.keys(d[0]).some(k=>k.includes('@odata'))&&/** @type {any} */ (window).__HDT_LOAD.pages===3})&&await s.p.locator('#hdt-load').count()===0,await rowsOf(s.p));
 await s.ctx.close();
 f=page('odatamax',{url:'/od/p1',format:'odata',maxPages:2});s=await open(f);await s.p.waitForSelector('#t tbody tr');
 ok('OData: maxPages stops paging and the banner says more rows are on the server',await rowsOf(s.p)==='o1,o2,o3,o4'&&/stopped after 2 pages/.test(await s.p.locator('#hdt-load').innerText()),await rowsOf(s.p));
 await s.ctx.close();
 // keyCol: the key column is the record id, so it gets no statement of its own
 f=page('keycol',{url:'/data.json',records:'/items',fields:{mass:'/mass/kg'}},{keyCol:'id'});s=await open(f);await s.p.waitForSelector('#t tbody tr');
 ok('claims: with keyCol, the key column has no statement and names the record',await s.p.evaluate(()=>{const c=/** @type {any} */ (window)._shown[0].claims;return !!c&&!c.id&&c.mass[0].refs[0].record==='a'}));
 await s.ctx.close();

 // CSV
 f=page('csv',{url:'/data.csv'});s=await open(f);await s.p.waitForSelector('#t tbody tr');
 ok('CSV: rows loaded and numbers read',await s.p.evaluate(()=>/** @type {any} */ (window)._shown.map((/** @type {any} */ d)=>d.id+':'+d.mass).join())==='d:2000,e:15');await s.ctx.close();

 // NDJSON, format guessed from the file name
 f=page('nd',{url:'/data.ndjson',fields:{mass:'/mass/kg'}});s=await open(f);await s.p.waitForSelector('#t tbody tr');
 ok('NDJSON: format guessed from the extension',await rowsOf(s.p)==='a,b,c');await s.ctx.close();

 // failure: HTTP 404 keeps the snapshot and says so
 f=page('missing',{url:'/nope.json'});s=await open(f);await s.p.waitForSelector('#t tbody tr');
 ok('404: the saved copy is shown',await rowsOf(s.p)==='old1,old2');
 ok('404: saved-copy rows carry statements that name the saved copy, not a fetch',await s.p.evaluate(()=>{const c=/** @type {any} */ (window)._shown[0].claims,r=c&&c.mass&&c.mass[0].refs[0];return !!r&&r.source==='snapshot'&&r.retrieved==='2026-01-01'&&eval('META').sourceIds.snapshot.includes('Saved copy')}));
 ok('404: a banner says what failed',/HTTP 404/.test(await s.p.locator('#hdt-load').innerText())&&/saved in this page/.test(await s.p.locator('#hdt-load').innerText()));
 ok('404: no page errors',s.errs.length===0,s.errs.join('; '));await s.ctx.close();

 // duplicate ids are refused
 f=page('dups',{url:'/dups.json'});s=await open(f);await s.p.waitForSelector('#t tbody tr');
 ok('duplicate ids: refused, snapshot shown',await rowsOf(s.p)==='old1,old2'&&/repeat an id/.test(await s.p.locator('#hdt-load').innerText()));await s.ctx.close();

 // validation of config.source
 let msg='';const die=process.exit;process.exit=()=>{throw new Error('exit')};const ce=console.error;console.error=m=>{msg+=m};
 try{page('bad',{url:'file:///etc/passwd',headers:{a:'b'}})}catch(e){}console.error=ce;process.exit=die;
 ok('validation: file: URLs and headers are refused',/only http\(s\)/.test(msg)&&/headers/.test(msg),msg.replace(/\s+/g,' ').slice(0,120));

 // default view: saved view, star it, reopen with no hash
 f=page('dv',{url:'/data.json',records:'/items',fields:{mass:'/mass/kg'}});
 const ctx=await browser.newContext(),p=await ctx.newPage();await p.goto(base+'/__page/dv.html');await p.waitForSelector('#t tbody tr');
 await p.fill('#q','rock');await p.evaluate(()=>{/** @type {any} */ (document.getElementById('views')).open=true});
 await p.fill('#vname','Rocks');await p.click('#vsave');
 await p.click('#vlist button[data-f="0"]');
 const star=await p.locator('#vlist button[data-f="0"]').textContent();ok('default view: the star shows it is the default',star==='★',JSON.stringify(star));
 await p.goto(base+'/__page/dv.html');await p.waitForSelector('#t tbody tr');
 ok('default view: a fresh open applies it',await rowsOf(p)==='a,c'&&await p.inputValue('#q')==='rock',await rowsOf(p));
 await p.goto(base+'/__page/dv.html#view='+encodeURIComponent(JSON.stringify({q:'gas'})));await p.waitForSelector('#t tbody tr');
 ok('default view: a #view= link wins',await rowsOf(p)==='b',await rowsOf(p));
 await p.goto(base+'/__page/dv.html');await p.waitForSelector('#t tbody tr');await p.evaluate(()=>{/** @type {any} */ (document.getElementById('views')).open=true});
 await p.click('#vlist button[data-f="0"]');await p.goto(base+'/__page/dv.html');await p.waitForSelector('#t tbody tr');
 ok('default view: clicking the star again clears it',await rowsOf(p)==='a,b,c',await rowsOf(p));
 await ctx.close();

 // default view written in the spec, no source needed
 f=page('dv2',undefined,{defaultView:{f:{kind:['Gas']}}});
 s=await open(f);await s.p.waitForFunction(()=>/** @type {any} */ (window)._shown);
 ok('spec default view: applies on a first open (here the saved snapshot rows are shown)',await s.p.evaluate(()=>/** @type {any} */ (window)._shown.length===0&&/** @type {any} */ (document.getElementById('count')).textContent.includes('of 2')));
 await s.ctx.close();

 // a feed merge.js wrote, loaded live: rows keep their statements, sources, disagreements and status; the page links the PROV-O
 {const {merge}=require('../multisource/merge.js'),{parseFeed}=require('../feed/feed.js'),{fromFeed}=require('./from-feed.js'),ex=path.join(__dirname,'..','..','examples','multisource');
  const res=merge(JSON.parse(fs.readFileSync(path.join(ex,'datapackage.json'),'utf8')),{baseDir:ex}),fd=res.feed({provenance:'prov.jsonld'});
  files['/mf/stations.json']=[fd.files['stations.json'],'application/json'];files['/mf/prov.jsonld']=[JSON.stringify(res.prov()),'application/ld+json'];
  const pg=fromFeed(parseFeed(fd.files,'stations'),res.view);pg.spec.config.source={url:'/mf/stations.json',format:'odata'};
  const mf=path.join(dir,'merged-live.html');fs.writeFileSync(mf,build(pg.spec,pg.rows.slice(0,1)));
  s=await open(mf);await s.p.waitForSelector('#t tbody tr');
  const got=await s.p.evaluate(()=>{const W=/** @type {any} */ (window),r=W.__HDT_ROWS.find((/** @type {any} */ x)=>x.id==='ST-001');
    return{n:W.__HDT_ROWS.length,elev:r.claims.elev.length,refs:r.claims.name[0].refs.map((/** @type {any} */ x)=>x.source).join(),src:r.src.map((/** @type {any} */ x)=>x.id).join(),dis:!!(r.dis&&r.dis.elev),shown:r.disShown&&r.disShown.elev,status:r.status,note:r.note,chk:r.chk,
      ids:W.__HDT_META.sourceIds&&W.__HDT_META.sourceIds['network-a'],prov:W.__HDT_META.provenance,link:/** @type {any} */ (document.querySelector('#fresh a.provlink')||{}).href||''}});
  ok('live merged feed: every row loaded with its own statements (two for a disagreement, both sources on an agreed value)',got.n===res.rows.length&&got.elev===2&&got.refs==='network-a,network-b',JSON.stringify(got));
  ok('live merged feed: sources, disagreement, shown source, status, note and last checked from the annotations',got.src==='network-a,network-b'&&got.dis&&got.shown==='Network A'&&/disagree/.test(got.status)&&/Disagree on/.test(got.note)&&got.chk==='2026-12-03',JSON.stringify(got));
  ok('live merged feed: META from @hdt.meta, PROV-O link resolved against the feed URL and shown',got.ids==='Network A'&&/\/mf\/prov\.jsonld$/.test(got.prov)&&got.link===got.prov,JSON.stringify(got));
  await s.p.evaluate(()=>/** @type {any} */ (window).openSrcView('ST-001'));
  ok('live merged feed: Source values shows both networks for the row',await s.p.locator('#cmpm tbody').innerText({timeout:5000}).then(t=>/1,?200/.test(t)&&/1,?219/.test(t),()=>false));
  ok('live merged feed: no page errors',!s.errs.length,s.errs.join('; '));
  await s.ctx.close();
  // artifact viewer: a new tab can't open the page's files, so the PROV-O link fetches the document and saves it through downloads
  for(const on of [true,false]){const ctx=await browser.newContext(),v=await ctx.newPage();
   await v.addInitScript(on=>{const w=/** @type {any} */ (window);w.__saved=[];w.claude={use:()=>Promise.resolve(on?{save:async(/** @type {any} */ o)=>{w.__saved.push({f:o.filename,t:await o.data.text()});return{status:'saved'}}}:null)}},on);
   await v.goto(base+'/__page/merged-live.html');await v.waitForSelector('#t tbody tr');
   if(on){await v.click('#fresh a.provlink');await v.waitForFunction(()=>/** @type {any} */ (window).__saved.length).catch(()=>{});
    const sv=await v.evaluate(()=>/** @type {any} */ (window).__saved),want=JSON.stringify(res.prov());
    ok('artifact viewer: the PROV-O link saves the document as .json and opens no tab',sv.length===1&&/-provenance\.json$/.test(sv[0].f)&&sv[0].t.length===want.length&&ctx.pages().length===1&&await v.locator('#fresh a.provlink').textContent()==='Provenance (PROV-O)',JSON.stringify(sv.map((/** @type {any} */ x)=>[x.f,x.t.length])));
    const keep=files['/mf/prov.jsonld'];delete files['/mf/prov.jsonld'];await v.click('#fresh a.provlink');
    ok('artifact viewer: a PROV-O document that fails to load says so and saves nothing',await v.waitForFunction(()=>/could not be loaded/.test(/** @type {any} */ (document.querySelector('#fresh a.provlink')).textContent),null,{timeout:5000}).then(()=>true,()=>false)&&await v.evaluate(()=>/** @type {any} */ (window).__saved.length)===1);
    files['/mf/prov.jsonld']=keep}
   else ok('artifact viewer without downloads: the PROV-O link is plain text',await v.locator('#fresh a.provlink').count()===0&&/Provenance \(PROV-O\)/.test(await v.locator('#fresh').innerText()));
   await ctx.close()}
  // a crawler feed with @hdt.fetch: the fetch record is shown beside the data date
  files['/cf/Stations.json']=[fs.readFileSync(path.join(__dirname,'..','..','examples','feed','site-b','Stations.json'),'utf8'),'application/json'];
  const cf=page('crawler-live',{url:'/cf/Stations.json',format:'odata',fields:{id:'/Id',kind:'/Name',mass:'/Elevation'}});
  s=await open(cf);await s.p.waitForSelector('#t tbody tr');
  const fr=await s.p.evaluate(()=>({t:/** @type {any} */ (document.querySelector('#fresh .fetchrec')||{}).textContent||'',p:/** @type {any} */ (window).__HDT_META.provenance||'',rows:/** @type {any} */ (window).__HDT_ROWS.length}));
  ok('live crawler feed: "fetched by crawler 1.8.0 (GET …)" from @hdt.fetch, and its PROV-O link',fr.rows===3&&/fetched by crawler 1\.8\.0 \(GET \/odata\/Stations\)/.test(fr.t)&&/\/cf\/prov\.jsonld#fetch-Stations$/.test(fr.p),JSON.stringify(fr));
  await s.ctx.close()}

 // manifest: a list of files, each read on its own, joined into one set; a page script turns each file into records
 files['/m/list.json']=[JSON.stringify(['one.json','two.json','flaky.json']),'application/json'];
 files['/m/list-files.json']=[JSON.stringify({files:['one.json','two.json']}),'application/json'];
 files['/m/list-bad.json']=[JSON.stringify(['one.json','gone.json']),'application/json'];
 files['/m/list-empty.json']=[JSON.stringify([]),'application/json'];
 files['/m/one.json']=[JSON.stringify({name:'one',things:[{n:'p',w:'5'},{n:'q',w:'6'}]}),'application/json'];
 files['/m/two.json']=[JSON.stringify({name:'two',things:[{n:'r',w:'7'}]}),'application/json'];
 files['/m/flaky.json']=[JSON.stringify({name:'flaky',things:[{n:'s',w:'8'}]}),'application/json'];
 files['/m/plain-a.json']=[JSON.stringify([{id:'x1',kind:'A',mass:'1'}]),'application/json'];
 files['/m/plain-b.json']=[JSON.stringify([{id:'x2',kind:'B',mass:'2'}]),'application/json'];
 files['/m/plain.json']=[JSON.stringify(['plain-a.json','plain-b.json']),'application/json'];
 const tx=`HDT_TRANSFORM.things=(d,{file})=>d.things.map(t=>({id:d.name+':'+t.n,kind:file,mass:t.w}));`;
 f=page('manifest',{manifest:'/m/list.json',base:'/m/',transform:'things',provenance:false},{},[tx],'{count} things');
 s=await open(f);await s.p.waitForSelector('#t tbody tr');
 ok('manifest: every file is read (one failed once and was retried), joined in manifest order',await s.p.evaluate(()=>/** @type {any} */ (window).__HDT_ROWS.map((/** @type {any} */ r)=>r.id).join())==='one:p,one:q,two:r,flaky:s');
 ok('manifest: the transform got the file name; numbers read',await s.p.evaluate(()=>{const d=/** @type {any} */ (window).__HDT_ROWS;return d[0].kind==='one.json'&&d[3].mass===8&&/** @type {any} */ (window).__HDT_LOAD.pages===3}));
 ok('manifest: provenance false leaves the rows without statements',await s.p.evaluate(()=>/** @type {any} */ (window).__HDT_ROWS.every((/** @type {any} */ r)=>!r.claims)));
 ok('manifest: {count} in the subtitle shows the loaded count, not the saved copy',await s.p.evaluate(()=>/** @type {any} */ (document.querySelector('.hdt-count')).textContent==='4'));
 ok('manifest: no banner, no page errors',await s.p.locator('#hdt-load').count()===0&&s.errs.length===0,s.errs.join('; '));await s.ctx.close();
 // a manifest {files: [...]} and no transform: each file is a list of records; default provenance keeps the statements
 f=page('manifest-plain',{manifest:'/m/plain.json',base:'/m/'});s=await open(f);await s.p.waitForSelector('#t tbody tr');
 ok('manifest: no transform reads each file as records; statements kept by default',await rowsOf(s.p)==='x1,x2'&&await s.p.evaluate(()=>/** @type {any} */ (window).__HDT_ROWS.every((/** @type {any} */ r)=>!!r.claims)),await rowsOf(s.p));await s.ctx.close();
 f=page('manifest-obj',{manifest:'/m/list-files.json',base:'/m/',transform:'things'},{},[tx]);s=await open(f);await s.p.waitForSelector('#t tbody tr');
 ok('manifest: {files: [...]} is accepted',await rowsOf(s.p)==='one:p,one:q,two:r',await rowsOf(s.p));await s.ctx.close();
 // one file missing: fail (default) keeps the saved copy; skip shows the rest with a warning
 f=page('manifest-fail',{manifest:'/m/list-bad.json',base:'/m/',transform:'things'},{},[tx]);s=await open(f);await s.p.waitForSelector('#t tbody tr');
 ok('manifest: a failed file fails the load by default, naming the file; saved copy shown',await rowsOf(s.p)==='old1,old2'&&/gone\.json: HTTP 404/.test(await s.p.locator('#hdt-load').innerText()),await s.p.locator('#hdt-load').innerText());await s.ctx.close();
 f=page('manifest-skip',{manifest:'/m/list-bad.json',base:'/m/',transform:'things',onError:'skip'},{},[tx]);s=await open(f);await s.p.waitForSelector('#t tbody tr');
 ok('manifest: onError skip shows the files that loaded and warns about the rest',await rowsOf(s.p)==='one:p,one:q'&&/1 of 2 files could not be loaded \(gone\.json\)/.test(await s.p.locator('#hdt-load').innerText()),await s.p.locator('#hdt-load').innerText());await s.ctx.close();
 f=page('manifest-empty',{manifest:'/m/list-empty.json'});s=await open(f);await s.p.waitForSelector('#t tbody tr');
 ok('manifest: an empty list falls back to the saved copy with a message',await rowsOf(s.p)==='old1,old2'&&/lists no files/.test(await s.p.locator('#hdt-load').innerText()));await s.ctx.close();
 f=page('manifest-notx',{manifest:'/m/list.json',base:'/m/',transform:'nothere'});s=await open(f);await s.p.waitForSelector('#t tbody tr');
 ok('manifest: an unregistered transform is reported',/not registered/.test(await s.p.locator('#hdt-load').innerText()));await s.ctx.close();
 // a column's link target is a row key that is not a column: live rows keep it, so the value is a link; source.cache reaches fetch
 files['/m/link.json']=[JSON.stringify([{id:'l1',kind:'K',mass:'3',href:'https://example.org/l1'}]),'application/json'];
 {const lf=path.join(dir,'link.html');
  fs.writeFileSync(lf,build({title:'link',notes:'',config:{key:'link',idCols:['id'],source:{url:'/m/link.json',cache:'default'}},cols:cols.map(c=>c.k==='id'?Object.assign({link:'href'},c):c),meta:{asOf:'2026-01-01',sources:{}}},snapshot));
  s=await open(lf);await s.p.waitForSelector('#t tbody tr');
  ok('link: a column link target is kept on live rows and the value is a link',await s.p.evaluate(()=>/** @type {any} */ (window).__HDT_ROWS[0].href==='https://example.org/l1')&&await s.p.locator('#t tbody tr:first-child a[href="https://example.org/l1"]').count()===1);
  await s.ctx.close()}
 msg='';process.exit=()=>{throw new Error('exit')};console.error=m=>{msg+=m};
 for(const bad of[{url:'/a',cache:'always'},{url:'/a',manifest:'/b'},{manifest:'/b',concurrency:0,onError:'x',transform:'a b'},{url:'/a',transform:'t'},{url:'/a',provenance:'no'}])try{page('bad2',bad)}catch(e){}
 console.error=ce;process.exit=die;
 ok('validation: url and manifest together, manifest-only keys without a manifest, bad concurrency, onError, transform and provenance are refused',/not both/.test(msg)&&/cache: must be/.test(msg)&&/concurrency/.test(msg)&&/onError/.test(msg)&&/transform: must be/.test(msg)&&/only with a manifest/.test(msg)&&/provenance/.test(msg),msg.replace(/\s+/g,' ').slice(0,300));

 await browser.close();server.close();
 console.log(fails?fails+' FAILED':'ALL PASSED');process.exit(fails?1:0);
})().catch(e=>{console.error(e);process.exit(1)});
