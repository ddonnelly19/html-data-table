#!/usr/bin/env node
// Benchmark: memory and speed of per-value claims (provenance) on a large run-time feed (config.source).
// Usage: node --expose-gc packages/table/bench-provenance.js [--rows 10000] [--cols 24] [--browsers chromium,firefox,webkit] [--json out.json]
//        node packages/table/bench-provenance.js --page built-table.html [--browsers ...]   (a page you built, for example from merge.js)
// Not part of npm test. Generates a feed (or opens --page), then measures:
//  - Node (V8): heap and time of mapRows with and without claims (run node with --expose-gc for heap numbers)
//  - each browser: load time, and how long the details panel, Source values, compare view and JSON export take on the loaded page
//  - Chromium only: page heap after garbage collection (Playwright has no heap API for Firefox or WebKit)
// Each browser opens the page twice: as built (rows carry claims), and without claims (mapRows called without provenance;
// with --page, every row's claims deleted after load, so load time is the same in both).
const path=require('path'),fs=require('fs'),os=require('os'),http=require('http');
const M=require('../model/mapping.js');
const {build}=require('./build.js');
/** @param {string} n @param {string} d */
const arg=(n,d)=>{const i=process.argv.indexOf('--'+n);return i>0?process.argv[i+1]:d};
const PAGE=arg('page',''),ROWS=Number(arg('rows','10000')),NCOLS=Math.max(8,Number(arg('cols','24'))),BROWSERS=arg('browsers','chromium,firefox,webkit').split(',');
const MB=(/** @type {number} */ b)=>Math.round(b/1048576*10)/10;
const ms=(/** @type {number} */ t)=>Math.round(t*10)/10;

// ---- Feed: nested records with numbers as text with thousands commas, units, yes/no, lists, dates and categories ----
/** @type {any[]} */
const cols=[{k:'id',l:'Id'},{k:'name',l:'Name'}];
/** @type {Record<string,any>} */
const fields={};
const kinds=['num','cat','bool','list','date','text'];
for(let i=0;cols.length<NCOLS;i++){const t=kinds[i%kinds.length],k=t+i;
  if(t==='num'){cols.push({k,l:'Number '+i,n:1,unit:'kg'});fields[k]={from:'/specs/'+k,unit:'[lb_av]'}}
  else if(t==='cat'){cols.push({k,l:'Category '+i,sel:1});fields[k]='/info/'+k}
  else if(t==='bool'){cols.push({k,l:'Flag '+i,bool:1});fields[k]='/flags/'+k}
  else if(t==='list'){cols.push({k,l:'List '+i,list:1});fields[k]={from:'/'+k,split:';'}}
  else if(t==='date'){cols.push({k,l:'Date '+i});fields[k]='/'+k}
  else{cols.push({k,l:'Text '+i});fields[k]='/'+k}}
let seed=1;const rnd=()=>(seed=(seed*16807)%2147483647)/2147483647;
/** @type {any[]} */
const items=[];
for(let r=0;r<(PAGE?0:ROWS);r++){
  /** @type {any} */
  const o={id:'r'+r,name:'Item '+r+' '+Math.floor(rnd()*1e6).toString(36),specs:{},info:{},flags:{}};
  for(const c of cols.slice(2)){const k=c.k;
    if(c.n)o.specs[k]=rnd()<0.05?'n/a':(rnd()*5000).toFixed(1).replace(/\B(?=(\d{3})+(?!\d))/g,',');
    else if(c.sel)o.info[k]='Group '+Math.floor(rnd()*12);
    else if(c.bool)o.flags[k]=rnd()<0.5?'yes':'no';
    else if(c.list)o[k]=['a','b','c','d','e'].filter(()=>rnd()<0.4).join(';');
    else if(k.startsWith('date'))o[k]='20'+(10+Math.floor(rnd()*16))+'-0'+(1+Math.floor(rnd()*9))+'-1'+Math.floor(rnd()*9);
    else o[k]='Some text value '+Math.floor(rnd()*1e5)}
  items.push(o)}
const feed=JSON.stringify({items}),source={url:'/feed.json',records:'/items',fields};
if(!PAGE)console.log(`Feed: ${ROWS} rows x ${NCOLS} columns, ${MB(feed.length)} MB of JSON`);

// ---- Node: mapRows with and without claims ----
/** @type {any} */ const report=PAGE?{page:path.basename(PAGE),browsers:{}}:{rows:ROWS,cols:NCOLS,feedMB:MB(feed.length),node:{},browsers:{}};
if(!PAGE){const g=/** @type {any} */ (global).gc,data=JSON.parse(feed),prov={source:'example.org',retrieved:'2026-01-01',idCols:['id'],keyCol:'id'};
  /** @param {any} p */
  const run=p=>{if(g)g();const h0=process.memoryUsage().heapUsed,t0=performance.now();const out=M.mapRows(source,data,cols,p);const t=performance.now()-t0;if(g)g();return{out,t,heap:process.memoryUsage().heapUsed-h0}};
  run(undefined);run(prov);  // warm up
  const a=run(undefined),aHeap=a.heap;a.out=null;const b=run(prov);
  let claims=0;for(const r of b.out.rows)claims+=Object.keys(r.claims).length;
  report.node={claims,mapMsWithout:ms(a.t),mapMsWith:ms(b.t),heapMBWithout:g?MB(aHeap):null,heapMBWith:g?MB(b.heap):null,
    bytesPerClaim:g?Math.round((b.heap-aHeap)/claims):null};
  console.log(`Node: mapRows ${ms(a.t)} ms without claims, ${ms(b.t)} ms with (${claims} claims)`+(g?`; rows ${MB(aHeap)} MB without, ${MB(b.heap)} MB with, ${report.node.bytesPerClaim} bytes per claim`:'; run node with --expose-gc for heap'));}

// ---- Browsers ----
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'hdt-bench-'));
if(PAGE)fs.copyFileSync(PAGE,path.join(dir,'bench.html'));
else fs.writeFileSync(path.join(dir,'bench.html'),build({title:'Bench',notes:'',config:{key:'bench',idCols:['id'],keyCol:'id',source},cols,meta:{asOf:'2026-01-01',sources:{}}},[]));
const server=http.createServer((req,res)=>{const u=String(req.url).split(/[?#]/)[0];
  if(u==='/bench.html'){res.writeHead(200,{'content-type':'text/html'});res.end(fs.readFileSync(path.join(dir,'bench.html')));return}
  if(u==='/feed.json'){res.writeHead(200,{'content-type':'application/json'});res.end(feed);return}
  res.writeHead(404);res.end()});
(async()=>{
 const pw=require('playwright');
 await new Promise(r=>server.listen(0,'127.0.0.1',()=>r(undefined)));const base='http://127.0.0.1:'+/** @type {import('net').AddressInfo} */ (server.address()).port;
 for(const name of BROWSERS){
  const browser=await pw[/** @type {'chromium'} */ (name)].launch();report.browsers[name]={};
  for(const mode of['with','without']){
  const ctx=await browser.newContext({acceptDownloads:true}),p=await ctx.newPage(),/** @type {string[]} */ errs=[];
  p.on('pageerror',e=>errs.push(e.message));
  // "without": the same page with mapRows called without provenance, so rows carry no claims
  if(mode==='without'&&!PAGE)await p.addInitScript(()=>{let m=/** @type {any} */ (null);Object.defineProperty(window,'HDTMapping',{configurable:true,get:()=>m,
    set:v=>{const f=v.mapRows;v.mapRows=(/** @type {any} */ s,/** @type {any} */ d,/** @type {any} */ c)=>f(s,d,c);m=v}})});
  /** @type {any} */ const r={};
  const t0=Date.now();await p.goto(base+'/bench.html');await p.waitForFunction(n=>{const w=/** @type {any} */ (window);return w._shown&&(n<0||w._shown.length===n)},PAGE?-1:ROWS,{timeout:300000});
  r.loadMs=Date.now()-t0;
  if(mode==='without'&&PAGE)await p.evaluate(()=>{for(const d of /** @type {any[]} */ ((0,eval)('DATA')))delete d.claims});
  r.rows=await p.evaluate(()=>(0,eval)('DATA').length);
  // rows to open: the first, middle and last two, by the page's own row key
  const keys=await p.evaluate(()=>{const D=(0,eval)('DATA'),f=(0,eval)('rowKey'),n=D.length;return[1,n>>1,n-2,n-1].map(i=>f(D[Math.max(0,i)]))});
  r.claims=await p.evaluate(()=>/** @type {any} */ (window)._shown.reduce((/** @type {number} */ n,/** @type {any} */ d)=>n+(d.claims?Object.keys(d.claims).length:0),0));
  // one action, timed in the page from the call to the next frame (so layout and paint are counted)
  /** @param {string} code */
  const once=code=>p.evaluate(c=>new Promise(res=>{const t=performance.now();(0,eval)(c);requestAnimationFrame(()=>setTimeout(()=>res(performance.now()-t),0))}),code);
  // five runs: the median, and the first (which includes any one-time work, such as a garbage collection after load)
  /** @param {string} code */
  const time=async code=>{/** @type {number[]} */ const t=[];for(let i=0;i<5;i++)t.push(await once(code));const first=t[0];t.sort((a,b)=>a-b);return{median:ms(t[2]),first:ms(first)}};
  const k=JSON.stringify(keys[1]);
  r.detailMs=(await time(`openDetail(${k})`));
  if(mode==='with')r.sourceValuesMs=(await time(`openSrcView(${k})`));
  await p.keyboard.press('Escape');await p.keyboard.press('Escape');
  r.compareMs=(await time(`${JSON.stringify(keys)}.forEach(x=>toggleCmp(x,true));drawCmp()`));
  await p.keyboard.press('Escape');
  {await p.click('#exp summary');const t=Date.now(),[d]=await Promise.all([p.waitForEvent('download',{timeout:300000}),p.click('#json')]);
    const f=await d.path();r.jsonExportMs=Date.now()-t;r.jsonExportMB=f?MB(fs.statSync(f).size):null}
  if(name==='chromium'){const cdp=await ctx.newCDPSession(p);
    await cdp.send('HeapProfiler.collectGarbage');await cdp.send('HeapProfiler.collectGarbage');r.heapMB=MB((await cdp.send('Runtime.getHeapUsage')).usedSize)}
  r.errors=errs;report.browsers[name][mode]=r;
  console.log(name+' '+mode+' claims: '+JSON.stringify(r));
  await ctx.close()}
  const w=report.browsers[name];if(w.with.heapMB!=null){w.claimsMB=Math.round((w.with.heapMB-w.without.heapMB)*10)/10;w.bytesPerClaim=Math.round(w.claimsMB*1048576/w.with.claims);
    console.log(`${name}: claims add ${w.claimsMB} MB of heap, about ${w.bytesPerClaim} bytes per value`)}
  await browser.close()}
 server.close();
 const out=arg('json','');if(out)fs.writeFileSync(out,JSON.stringify(report,null,2)+'\n');
})().catch(e=>{console.error(e);process.exit(1)});
