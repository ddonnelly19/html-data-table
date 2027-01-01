#!/usr/bin/env node
/// <reference types="node" />
// Self-test for multi-value (list) columns: cells, search, filters, sort, details, cards, virtual rows, export, validation and merge.js.
// Usage: node selftest-list.js   (needs Playwright, like selftest.js)
const path=require('path'),fs=require('fs'),os=require('os'),url=require('url');
// Page-side globals used inside page.evaluate callbacks (serialized, run in the browser); declared only so the type checker knows them.
/** @type {any} */ var document;
/** @type {any} */ var window;
/** @type {any} */ var COLS;
/** @type {any} */ var virtNow;
const pw=require('playwright');
const {build}=require('./build.js'),{validate}=require('./validate.js'),{merge}=/** @type {any} */ (require('../multisource/merge.js'));
let fails=0;const ok=(/** @type {string} */ name,/** @type {any} */ cond,info='')=>{console.log((cond?'PASS ':'FAIL ')+name+(info?'  ('+info+')':''));if(!cond)fails++};
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'hdt-list-'));
const cols=[{k:'name',l:'Name'},{k:'spots',l:'Spots',list:1,listMax:2},{k:'sellers',l:'Sellers',list:1,sel:1},{k:'n',l:'Count',n:1,int:1}];
const rows=[
 {name:'Vitello',spots:['Little Havana','Vice Beach','Port Gellhorn','Grassrivers',{v:'Ocean Beach',url:'https://example.com/ocean',note:'night only'}],sellers:['Legendary','Southern SA'],n:5},
 {name:'Banshee',spots:['Vice Beach'],sellers:['Legendary'],n:1},
 {name:'Comet',spots:[],sellers:['Benny'],n:0},
 {name:'Sentinel',spots:'Downtown',sellers:[],n:1},
 {name:'Faggio',spots:null,sellers:['Southern SA','Benny'],n:0}];
/** @param {any} [extra] */
const spec=extra=>({title:'Lists',notes:'',config:Object.assign({key:'lists',idCols:['name'],fileName:'lists',freeze:1,toggles:[{label:'Benny',filter:{col:'sellers',match:'^Benny$'}}]},extra),cols,meta:{asOf:'2026-12-14',sources:{}}});
const file=path.join(dir,'lists.html'),vfile=path.join(dir,'lists-virtual.html');
fs.writeFileSync(file,build(spec(),JSON.parse(JSON.stringify(rows))));
fs.writeFileSync(vfile,build(spec({virtual:true}),JSON.parse(JSON.stringify(rows))));
// validation
const bad=validate(spec(),[{name:'x',spots:[{note:'no v'}],sellers:'ok',n:1}]);
ok('validate: a list item needs a value',bad.errors.some((/** @type {any} */ e)=>/spots must be a list/.test(e)),bad.errors.join('; '));
const bad2=validate(Object.assign(spec(),{cols:[{k:'name',l:'Name'},{k:'x',l:'X',list:1,n:1,listMax:0}]}),[{name:'a',x:[]}]);
ok('validate: list cannot be a number column; listMax above 0',bad2.errors.some((/** @type {any} */ e)=>/list \(several values/.test(e))&&bad2.errors.some((/** @type {any} */ e)=>/listMax/.test(e)));
ok('validate: strings, {v, url, note}, a lone string and null are fine',!validate(spec(),rows).errors.length,validate(spec(),rows).errors.join('; '));
// merge.js: a type:array field becomes a list column; x-map split makes items
{const msDir=path.join(__dirname,'..','..','examples','multisource'),pkg=JSON.parse(fs.readFileSync(path.join(msDir,'datapackage.json'),'utf8'));
 const T=pkg.resources.find((/** @type {any} */ r)=>r['x-merge']);T.schema.fields.push({name:'owners',title:'Owners',type:'array'});
 pkg.resources.find((/** @type {any} */ r)=>r.name==='network-a')['x-map'].fields.owners={from:'/owner',split:'/'};
 const {spec:ms,rows:mr}=merge(pkg,{baseDir:msDir,now:'2026-12-14T00:00:00Z'});const c=ms.cols.find((/** @type {any} */ c)=>c.k==='owners');
 ok('merge.js: array field is a list column',!!c&&c.list===1&&!ms.cols.find((/** @type {any} */ c)=>c.src).list);
 ok('merge.js: array values are lists',mr.every((/** @type {any} */ r)=>Array.isArray(r.owners)),JSON.stringify(mr.map((/** @type {any} */ r)=>r.owners)))}
let mergedFile;
// merge.js: "*" pointers, duplicates: "combine", itemLink and combine: "union" (#104, #105)
{const pkg=(/** @type {any} */ n)=>({name:'t',resources:[
  {name:'a',title:'A',path:'a.json',format:'json','x-retrieved':'2026-12-01','x-priority':10,'x-map':{key:'/id',fields:{loc:'/locs/*/label'}}},
  {name:'b',title:'B',path:'b.json',format:'json','x-retrieved':'2026-12-01','x-priority':20,'x-map':Object.assign({key:'/id',link:{template:'https://b.example/{/slug}'},fields:{loc:{from:'/where',itemLink:n.note?'/page':true,...(n.note?{itemNote:'/slug'}:{})},memo:'/memo'}},n.dup?{duplicates:'combine'}:{})},
  {name:'c',title:'C',path:'c.json',format:'json','x-retrieved':'2026-12-01','x-priority':30,'x-map':{key:'/id',fields:{loc:'/where'}}},
  {name:'m',title:'Merged',path:'m.json',schema:{fields:[{name:'id',type:'string'},{name:'loc',title:'Where',type:'array'},{name:'memo',type:'string'}],primaryKey:['id']},
   'x-merge':{from:['a','b','c'],survivorship:{fields:{loc:n.union?{combine:'union'}:{}}},deprecated:[{source:'c',field:'loc',key:'x',reason:'wrong spot'}],status:{}}}]});
 const data={a:[{id:'x',locs:[{label:'Beach'},{label:null},{label:'Dock'}]},{id:'y',locs:[]}],
  b:[{id:'x',where:'Harbor',slug:'harbor',memo:'first',page:'https://p.example/1'},{id:'x',where:'beach',slug:'beach',memo:'second'},{id:'y',where:'Hill',slug:'hill'}],c:[{id:'x',where:'Wrong'},{id:'y',where:'Hill'}]};
 const run=(/** @type {any} */ n)=>merge(pkg(n),{data:JSON.parse(JSON.stringify(data)),now:'2026-12-14T00:00:00Z'});
 const u=run({dup:1,union:1}),x=u.rows.find((/** @type {any} */ r)=>r.id==='x'),y=u.rows.find((/** @type {any} */ r)=>r.id==='y');
 ok('merge.js: "*" pointer collects every non-blank match',JSON.stringify(x.claims.loc.find((/** @type {any} */ c)=>c.refs[0].source==='a').value)==='["Beach","Dock"]');
 ok('merge.js: itemNote gives each item its note, and an itemLink pointer its address, else the record link',JSON.stringify(run({dup:1,note:1}).rows.find((/** @type {any} */ r)=>r.id==='x').claims.loc.find((/** @type {any} */ c)=>c.refs[0].source==='b').value)==='[{"v":"Harbor","url":"https://p.example/1","note":"harbor"},{"v":"beach","url":"https://b.example/beach","note":"beach"}]');
 ok('merge.js: duplicates combine adds items; itemLink gives each its record link',JSON.stringify(x.claims.loc.find((/** @type {any} */ c)=>c.refs[0].source==='b').value)==='[{"v":"Harbor","url":"https://b.example/harbor"},{"v":"beach","url":"https://b.example/beach"}]'&&x.memo==='first'&&u.report.sources.b.combined===1&&!u.report.sources.b.duplicates);
 ok('merge.js: union shows distinct items of every live source, best first, deprecated left out',JSON.stringify(x.loc)==='["Beach","Dock",{"v":"Harbor","url":"https://b.example/harbor"}]',JSON.stringify(x.loc));
 ok('merge.js: union statements are preferred (why union), the deprecated one stays',x.claims.loc.filter((/** @type {any} */ c)=>c.rank==='preferred'&&c.why==='union').length===2&&x.claims.loc.some((/** @type {any} */ c)=>c.rank==='deprecated'));
 ok('merge.js: union is not a disagreement',!x.dis&&!y.dis&&!/disagree/i.test(x.status),x.status);
 ok('merge.js: union matches items case-insensitively across sources',JSON.stringify(y.loc)==='[{"v":"Hill","url":"https://b.example/hill"}]',JSON.stringify(y.loc));
 const cf=merge((()=>{const k=/** @type {any} */ (pkg({dup:1,union:1}));k.resources[3]['x-merge'].survivorship.fields.loc.combineFrom=['b'];return k})(),{data:JSON.parse(JSON.stringify(data))});
 ok('merge.js: combineFrom combines only those sources',JSON.stringify(cf.rows.find((/** @type {any} */ r)=>r.id==='x').loc.map((/** @type {any} */ x)=>x.v||x))==='["Harbor","beach"]',JSON.stringify(cf.rows.find((/** @type {any} */ r)=>r.id==='x').loc));
 const cf2=merge((()=>{const k=/** @type {any} */ (pkg({dup:1,union:1}));k.resources[3]['x-merge'].survivorship.fields.loc.combineFrom=['c'];return k})(),{data:JSON.parse(JSON.stringify(data))});
 ok('merge.js: combineFrom falls back to the usual rules when those sources are blank',JSON.stringify(cf2.rows.find((/** @type {any} */ r)=>r.id==='x').loc)==='["Beach","Dock"]',JSON.stringify(cf2.rows.find((/** @type {any} */ r)=>r.id==='x').loc));
 const d=run({}),dx=d.rows.find((/** @type {any} */ r)=>r.id==='x');
 ok('merge.js: without them, duplicates are reported and one source wins',d.report.sources.b.duplicates.length===1&&JSON.stringify(dx.loc)==='["Beach","Dock"]'&&!!dx.dis);
 const html=build(u.spec,u.rows);const f=path.join(dir,'merged.html');fs.writeFileSync(f,html);mergedFile=f}
(async()=>{
 const b=await pw[/** @type {'chromium'|'firefox'|'webkit'} */ (process.env.HDT_BROWSER||'chromium')].launch(),ctx=await b.newContext({viewport:{width:1300,height:800},acceptDownloads:true}),p=await ctx.newPage(),errs=/** @type {string[]} */ ([]);
 p.on('pageerror',(/** @type {any} */ e)=>errs.push(e.message));p.on('console',(/** @type {any} */ m)=>{if(m.type()==='error')errs.push(m.text())});
 await p.goto(url.pathToFileURL(file).href);await p.evaluate(()=>localStorage.clear());await p.reload();
 const q=(/** @type {any} */ f)=>p.evaluate(f),shown=()=>q(()=>window._shown.map((/** @type {any} */ d)=>d.name).join());
 const cell=(/** @type {any} */ name,/** @type {any} */ k)=>p.evaluate((/** @type {any} */ [n,k])=>{const i=COLS.findIndex((/** @type {any} */ c)=>c.k===k);const td=document.querySelector(`#t tbody tr[data-k="${n}"]`).children[i];return {text:td.innerText.replace(/\s+/g,' ').trim(),title:td.title,items:td.querySelectorAll('li').length}},[name,k]);
 const v=await cell('Vitello','spots');
 ok('cell: first listMax items, then "+N more"',v.items===2&&/\+3 more/.test(v.text),v.text);
 ok('cell: tooltip counts and lists every item',/^5 items: Little Havana; .*Ocean Beach$/.test(v.title),v.title);
 ok('cell: empty list and null show a dash',(await cell('Comet','spots')).text==='—'&&(await cell('Faggio','spots')).text==='—');
 ok('cell: a lone string is one item',(await cell('Sentinel','spots')).items===1);
 // search and text filter
 await p.fill('#q','grassrivers');ok('search matches any item',await shown()==='Vitello');await p.fill('#q','');
 const setF=(/** @type {any} */ v)=>p.evaluate((/** @type {any} */ v)=>{const i=COLS.findIndex((/** @type {any} */ c)=>c.k==='spots');const inp=document.querySelector(`#t thead tr.f th:nth-child(${i+1}) input`);inp.value=v;inp.dispatchEvent(new Event('input',{bubbles:true}))},v);
 await setF('beach');ok('text filter matches any item',await shown()==='Banshee,Vitello',await shown());
 await setF('#>1');ok('text filter #>1: rows with more than one item',await shown()==='Vitello');
 await setF('#0');ok('text filter #0: rows with no items',await shown()==='Comet,Faggio',await shown());
 await setF('');
 // choice filter on a list column
 const si=await q(()=>COLS.findIndex((/** @type {any} */ c)=>c.k==='sellers'));
 await p.click(`#t thead tr.f th:nth-child(${si+1}) button.ms`);
 const opts=await q(()=>[...document.querySelectorAll('.mspop .mslist label')].map(l=>l.textContent.replace(/\s+/g,' ').trim()).join('|'));
 ok('choice filter offers each distinct item with counts',opts==='Benny 2|Legendary 2|Southern SA 2|— 1',opts);
 await p.check('.mspop .mslist input[value="Benny"]');ok('choice filter matches rows holding the item',await shown()==='Comet,Faggio');
 await p.check('.mspop .mslist input[value="Legendary"]');ok('choice filter: any ticked item',await shown()==='Banshee,Comet,Faggio,Vitello',await shown());
 await p.keyboard.press('Escape');
 ok('view link carries the list filter',await q(()=>decodeURIComponent(location.hash).includes('"sellers":["Benny","Legendary"]')));
 await p.click('#reset');
 await p.check('#toggles input[data-t="0"]');ok('filter toggle on a list column',await shown()==='Comet,Faggio'&&await q(()=>document.querySelector('#toggles .tcnt').textContent==='2'));
 await p.click('#reset');
 // breakdown
 await p.focus(`#t thead tr.h th:nth-child(${si+1})`);await p.keyboard.press('ArrowDown');
 ok('breakdown counts each item',await q(()=>[...document.querySelectorAll('.histpop .hrow')].map((/** @type {any} */ r)=>r.querySelector('.hl').textContent+' '+r.querySelector('.hn').textContent).join('|'))==='Benny 2|Legendary 2|Southern SA 2|— 1');
 await p.keyboard.press('Escape');
 // sort by the first item, empty lists last
 const pi=await q(()=>COLS.findIndex((/** @type {any} */ c)=>c.k==='spots'));
 await p.click(`#t thead tr.h th:nth-child(${pi+1})`);ok('sort uses the first item, empty last',await shown()==='Sentinel,Vitello,Banshee,Comet,Faggio',await shown());
 await p.click(`#t thead tr.h th:nth-child(${pi+1})`);ok('sort descending keeps empty last',(await shown()).startsWith('Banshee,Vitello,Sentinel'),await shown());
 await p.click('#reset');
 ok('summary row counts distinct items',await p.evaluate((/** @type {any} */ i)=>document.querySelector('#t tfoot tr').children[i].textContent==='6 values',pi));
 // details panel and compare
 await p.click('#t tbody tr[data-k="Vitello"] td:nth-child(4)');await p.waitForTimeout(150);
 ok('details panel lists every item, with notes',await q(()=>{const li=[...document.querySelectorAll('#detail li')].map(l=>l.textContent);return li.length===7&&li.includes('Ocean Beach (night only)')&&!/more/.test(document.getElementById('detail').textContent)}));
 await p.keyboard.press('Escape');
 // export
 const dl=async (/** @type {any} */ id)=>{const [d]=await Promise.all([p.waitForEvent('download'),p.evaluate((/** @type {any} */ id)=>{document.getElementById('exp').open=true;document.getElementById(id).click()},id)]);return fs.readFileSync(await d.path(),'utf8')};
 const csv=await dl('csv');ok('CSV joins items with "; "',csv.includes('Little Havana; Vice Beach; Port Gellhorn; Grassrivers; Ocean Beach'),csv.split('\n')[1]);
 const md=await dl('md');ok('Markdown joins items with "; "',md.includes('| Little Havana; Vice Beach; Port Gellhorn; Grassrivers; Ocean Beach |')&&/\| Comet \| — \|/.test(md));
 const js=JSON.parse(await dl('json')),jv=js.find((/** @type {any} */ r)=>r.Name==='Vitello');
 ok('JSON keeps the list; items with a url or note are {name, url, note}',Array.isArray(jv.Spots)&&jv.Spots[0]==='Little Havana'&&jv.Spots[4].name==='Ocean Beach'&&jv.Spots[4].url==='https://example.com/ocean'&&jv.Spots[4].note==='night only'&&Array.isArray(js.find((/** @type {any} */ r)=>r.Name==='Comet').Spots));
 // cards show every item
 await q(()=>{document.getElementById('disp').open=true});await p.selectOption('#layoutsel','cards');await p.waitForTimeout(150);
 const cv=await cell('Vitello','spots');ok('cards list every item',cv.items===5&&!/more/.test(cv.text),cv.text);
 await q(()=>{document.getElementById('disp').open=true});await p.selectOption('#layoutsel','table');
 // virtual rows: one line per row, items inline
 const p2=await ctx.newPage();p2.on('pageerror',(/** @type {any} */ e)=>errs.push(e.message));await p2.goto(url.pathToFileURL(vfile).href);
 const vv=await p2.evaluate(()=>{const i=COLS.findIndex((/** @type {any} */ c)=>c.k==='spots');const td=document.querySelector('#t tbody tr[data-k="Vitello"]').children[i];const hs=[...document.querySelectorAll('#t tbody tr[data-k]')].map((/** @type {any} */ r)=>Math.round(r.getBoundingClientRect().height));return {virt:virtNow,text:td.textContent,same:new Set(hs).size===1}});
 ok('virtual rows: items inline on one line',vv.virt&&vv.text==='Little Havana, Vice Beach +3 more'&&vv.same,vv.text);
 await p2.close();
 // item links (#62): each item with an http(s) url is its own link; other addresses stay text
 {const lr=[{name:'Vitello',spots:[{v:'Little Havana',url:'https://example.com/lh',note:'day'},'Vice Beach',{v:'Ocean Beach',url:'https://example.com/ocean'},{v:'Bad',url:'javascript:alert(1)'}],sellers:[],n:1},{name:'Plain',spots:['Dock'],sellers:[],n:0}];
  const lf=path.join(dir,'links.html');fs.writeFileSync(lf,build(spec({}),lr));
  const vl=validate(spec({}),lr);ok('validate: a url that is not http(s) is a warning',vl.warnings.some((/** @type {any} */ w)=>/not an http/.test(w)),vl.warnings.join('; '));
  const p3=await ctx.newPage();p3.on('pageerror',(/** @type {any} */ e)=>errs.push(e.message));await p3.goto(url.pathToFileURL(lf).href);
  const li=()=>p3.evaluate(()=>{const i=COLS.findIndex((/** @type {any} */ c)=>c.k==='spots');return [...document.querySelector('#t tbody tr[data-k="Vitello"]').children[i].querySelectorAll('li')].map((/** @type {any} */ l)=>{const a=l.querySelector('a');return {t:l.textContent,href:a&&a.getAttribute('href'),target:a&&a.target,rel:a&&a.rel}})});
  let L=await li();
  ok('item with a url is a link (new tab, noopener); items without one are text',L[0].href==='https://example.com/lh'&&L[0].target==='_blank'&&L[0].rel==='noopener'&&L[1].href===null,JSON.stringify(L));
  ok('a javascript: address is not made a link',L.length===2&&!/Bad/.test(L.map((/** @type {any} */ x)=>x.t).join()),JSON.stringify(L.map((/** @type {any} */ x)=>x.t)));
  await p3.click('#t tbody tr[data-k="Plain"] td:nth-child(1)');await p3.waitForTimeout(150);await p3.keyboard.press('Escape');
  const pg=p3.context().waitForEvent('page');await p3.click('#t tbody tr[data-k="Vitello"] a.ref');const np=await pg;await np.close();
  ok('clicking an item link opens it without opening the details panel',!await p3.evaluate(()=>document.getElementById('detail').classList.contains('open')));
  await p3.keyboard.press('Tab');await p3.focus('#t tbody tr[data-k="Vitello"] a.ref');
  ok('item links take focus from the keyboard and show a focus ring',await p3.evaluate(()=>document.activeElement.matches('a.ref:focus-visible')&&getComputedStyle(document.activeElement).outlineStyle!=='none'));
  await p3.evaluate(()=>{openDetail('Vitello')});await p3.waitForTimeout(200);
  ok('details panel links the items too',await p3.evaluate(()=>document.querySelectorAll('#detail li a[href]').length===2));
  await p3.evaluate(()=>{document.getElementById('disp').open=true});await p3.selectOption('#layoutsel','cards');await p3.waitForTimeout(200);
  ok('cards link the items too',await p3.evaluate(()=>document.querySelectorAll('#t tbody tr[data-k="Vitello"] li a[href]').length===2));
  await p3.close();
  const lv=path.join(dir,'links-virtual.html');fs.writeFileSync(lv,build(spec({virtual:true}),lr));const p4=await ctx.newPage();await p4.goto(url.pathToFileURL(lv).href);
  ok('virtual rows: inline items are links too',await p4.evaluate(()=>{const i=COLS.findIndex((/** @type {any} */ c)=>c.k==='spots');const td=document.querySelector('#t tbody tr[data-k="Vitello"]').children[i];return virtNow&&td.querySelectorAll('a[href]').length===1&&/^Little Havana, Vice Beach/.test(td.textContent)}));
  await p4.close()}
 // valueLinks: links under a text value; the value itself stays plain for filters and groups
 {const vs=(/** @type {any} */ x)=>({...spec(x),cols:[{k:'name',l:'Name'},{k:'shop',l:'Shop',sel:1,valueLinks:{Tuner:[{t:'Vice Auto',url:'https://example.com/va'}],Offroad:[{t:'East',url:'https://example.com/e'},{t:'West',url:'https://example.com/w'}]}}],config:{key:'vl',idCols:['name'],fileName:'vl',...x}});
  const vr=[{name:'A',shop:'Tuner'},{name:'B',shop:'Offroad'},{name:'C',shop:'Other'},{name:'D',shop:null}];
  ok('validate: valueLinks needs http(s) addresses and a text column',!validate(vs({}),vr).errors.length&&validate({...vs({}),cols:[{k:'name',l:'N'},{k:'shop',l:'S',list:1,valueLinks:{x:[{t:'x',url:'javascript:1'}]}}]},[{name:'A',shop:[]}]).errors.filter((/** @type {any} */ e)=>/valueLinks/.test(e)).length===2,validate(vs({}),vr).errors.join('; '));
  const links=()=>['A','B','C','D'].map(n=>[...document.querySelectorAll(`#t tbody tr[data-k="${n}"] td:nth-child(2) a.ref`)].map((/** @type {any} */ a)=>a.href.slice(-2)).join()).join('|');
  for(const virtual of [false,true]){const f=path.join(dir,`vl-${virtual}.html`);fs.writeFileSync(f,build(vs({virtual}),JSON.parse(JSON.stringify(vr))));const p5=await ctx.newPage();p5.on('pageerror',(/** @type {any} */ e)=>errs.push(e.message));await p5.goto(url.pathToFileURL(f).href);
   const got=await p5.evaluate(links);ok('valueLinks: each value shows its links'+(virtual?' (virtual rows)':''),got==='va|/e,/w||',got);
   if(!virtual){await p5.evaluate(()=>{openDetail('B')});ok('valueLinks: the details panel has them too, and the value stays plain',await p5.evaluate(()=>document.querySelectorAll('#detail a.ref').length===2&&window._shown.find((/** @type {any} */ d)=>d.name==='B').shop==='Offroad'))}
   await p5.close()}}
 // linkTo: the reader picks the site that links holding a position open in
 {const lt={label:'Open positions in',match:['#P,(-?\\d+),(-?\\d+)','(-?\\d+), (-?\\d+)$'],options:[{name:'Map A',url:'https://a.example/?x=$1&y=$2'},{name:'Map B',url:'https://b.example/$2/$1'}]};
  const r=[{name:'R',spots:[{v:'One: -5, 7',url:'https://x.example/m1'},{v:'Two',url:'https://p.example/#P,3,-4,6'}],sellers:[{v:'Shop',url:'https://s.example/'},{v:'Yard',url:'https://s.example/y',note:'8, 9'}],n:1}];
  ok('validate: linkTo needs patterns and http(s) addresses',!validate(spec({linkTo:lt}),r).errors.length&&validate(spec({linkTo:{match:['('],options:[{name:'x',url:'https://x'}]}}),r).errors.length===1&&validate(spec({linkTo:{match:[],options:[{name:'x',url:'javascript:1'}]}}),r).errors.length===1,validate(spec({linkTo:lt}),r).errors.join('; '));
  const f=path.join(dir,'linkto.html');fs.writeFileSync(f,build(spec({key:'lt',linkTo:lt}),JSON.parse(JSON.stringify(r))));const p6=await ctx.newPage();p6.on('pageerror',(/** @type {any} */ e)=>errs.push(e.message));await p6.goto(url.pathToFileURL(f).href);
  const hrefs=(/** @type {string} */ q)=>p6.evaluate((/** @type {string} */ q)=>[...document.querySelectorAll(q+' a.ref')].map((/** @type {any} */ a)=>a.getAttribute('href')).join(' '),q),own='https://x.example/m1 https://p.example/#P,3,-4,6 https://s.example/ https://s.example/y',a='https://a.example/?x=-5&y=7 https://a.example/?x=3&y=-4 https://s.example/ https://a.example/?x=8&y=9';
  ok('linkTo: links open their own site until the reader picks one',await hrefs('#t tbody')===own,await hrefs('#t tbody'));
  await p6.evaluate(()=>{document.getElementById('disp').open=true});await p6.selectOption('#linktosel','Map A');ok('linkTo: links with a position open in the chosen site, others stay',await hrefs('#t tbody')===a,await hrefs('#t tbody'));
  await p6.evaluate(()=>{openDetail('R')});ok('linkTo: the details panel follows',(await hrefs('#detail')).startsWith(a),await hrefs('#detail'));
  ok('linkTo: a note that is only a position is not shown, others are',await p6.evaluate(()=>!document.getElementById('detail').textContent.includes('8, 9')&&!itemHtml({v:'Pin',url:'https://c.example/',note:'8, 9'}).includes('8, 9')&&itemHtml({v:'Pin',url:'https://c.example/',note:'at 8, 9 by night'}).includes('by night')));
 ok('linkTo: the view link carries it',/"lk":"Map A"/.test(await p6.evaluate(()=>decodeURIComponent(location.hash))));
  await p6.reload();ok('linkTo: remembered after reload',await hrefs('#t tbody')===a&&await p6.evaluate(()=>document.getElementById('linktosel').value)==='Map A');
  await p6.evaluate(()=>{document.getElementById('disp').open=true});await p6.selectOption('#linktosel','Map B');ok('linkTo: a link already on the chosen site keeps its address',await p6.evaluate(()=>itemHtml({v:'Pin: 1, 2',url:'https://b.example/pin'}).includes('href="https://b.example/pin"')&&itemHtml({v:'Pin: 1, 2',url:'https://c.example/pin'}).includes('href="https://b.example/2/1"')));await p6.selectOption('#linktosel','');ok('linkTo: back to each own site',await hrefs('#t tbody')===own);
  await p6.setViewportSize({width:390,height:844});for(const id of ['colpick','views','disp']){const r=await p6.evaluate((/** @type {string} */ id)=>{for(const x of ['colpick','views','disp'])document.getElementById(x).open=x===id;const b=document.querySelector('#'+id+'>div').getBoundingClientRect();return [Math.round(b.left),Math.round(b.right),document.documentElement.scrollWidth]},id);ok(`phone: the ${id} menu fits the screen`,r[0]>=0&&r[1]<=390&&r[2]<=390,r.join())}
  await p6.close();ok('linkTo: no choice in the menu without the option',await p.evaluate(()=>document.getElementById('linktolbl').hidden))}
 // a merged union list in the page: the cell, and the Source values view says why
 await p.goto(url.pathToFileURL(mergedFile).href);
 ok('merged list cell shows the combined items',/Beach.*Dock/.test(await p.evaluate(()=>document.querySelector('#t tbody tr[data-k="x"]').children[COLS.findIndex((/** @type {any} */ c)=>c.k==='loc')].innerText.replace(/\s+/g,' '))));
 await p.click('#t tbody tr[data-k="x"] td:first-child');await p.click('#detail [data-a="srcv"]');
 ok('Source values: lists as text, "Combined from every source"',await p.evaluate(()=>{const t=document.querySelector('#cmpm .srcv').innerText;return /Combined from every source/.test(t)&&/Harbor; beach/.test(t)&&!/\[object|\{"v"/.test(t)}));
 ok('no console errors',!errs.length,errs.join('; '));
 await b.close();
 console.log(fails?fails+' FAILED':'ALL PASSED');process.exit(fails?1:0);
})().catch(e=>{console.error(e);process.exit(1)});
