#!/usr/bin/env node
/// <reference types="node" />
// Self-test for the Data window: the data management page in its tabs, and where values came from: counts per source and column, drill-down, search and filters, the trace of one value, keyboard, escaping
// and pages without statements. Rows come from the multisource example. Needs Playwright.
'use strict';
const fs=require('fs'),os=require('os'),path=require('path');
const pw=require('playwright');
const ENGINE=/** @type {'chromium'|'firefox'|'webkit'} */ (process.env.HDT_BROWSER||'chromium');
const {build}=require('./build.js'),{merge}=require('../multisource/merge.js');
let bad=0;const ok=(/** @type {string} */ n,/** @type {any} */ c,/** @type {any} */ x='')=>{console.log((c?'PASS ':'FAIL ')+n+(c||x===''?'':' ('+x+')'));if(!c)bad++};
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'hdt-prov-')),ex=path.join(__dirname,'..','..','examples','multisource');
const pkg=JSON.parse(fs.readFileSync(path.join(ex,'datapackage.json'),'utf8'));
const write=(/** @type {string} */ n,/** @type {any} */ spec,/** @type {any} */ rows)=>{const f=path.join(dir,n+'.html');fs.writeFileSync(f,build(spec,rows));return 'file://'+f};

(async()=>{
 const m=merge(pkg,{baseDir:ex});
 ok('merge.js: meta.sourceInfo has the source address and fetch record',m.spec.meta.sourceInfo['network-a'].fetch.agent.name==='station-export'&&m.spec.meta.sourceInfo['network-b'].url==='https://example.org/network-b'&&!m.spec.meta.sourceInfo['network-b'].fetch);
 const many=JSON.parse(JSON.stringify(pkg));many.resources[0]['x-fetch'].endpoints=Array.from({length:9},(_,i)=>'https://example.org/'+i);
 const mi=merge(many,{baseDir:ex}).spec.meta.sourceInfo['network-a'].fetch;ok('merge.js: at most three endpoints in the page, with their number',mi.endpoints.length===3&&mi.endpointCount===9);

 const browser=await pw[ENGINE].launch();
 const open=async(/** @type {string} */ url,/** @type {any} */ o={})=>{const p=await browser.newPage({viewport:{width:1300,height:850},...o});const errs=/** @type {string[]} */ ([]);p.on('pageerror',(/** @type {Error} */ e)=>errs.push(e.message));await p.goto(url);await p.waitForSelector('#t tbody tr');return{p,errs}};
 const url=write('merged',m.spec,m.rows);let{p,errs}=await open(url);
 const text=(/** @type {string} */ s)=>p.locator(s).innerText();

 await p.click('#pvbtn');
 ok('opens as a modal dialog on Sources; without a data management page there is no Problems tab or Edit settings',await p.evaluate(()=>{const d=/** @type {any} */ (document.getElementById('pvd'));return d.open&&d.matches(':modal')&&[...d.querySelectorAll('[data-tab]')].map(x=>x.dataset.tab+(x.getAttribute('aria-pressed')==='true'?'*':'')).join()==='sources*,columns,values'&&!d.querySelector('[data-a="edit"]')}));
 const want={n:0,a:0,b:0,shownB:0,dep:0,differ:0};
 for(const r of m.rows)for(const C of Object.values(/** @type {Record<string,any[]>} */ (r.claims))){want.n++;if(C.filter(x=>x.rank!=='deprecated').length>1)want.differ++;
  for(const x of C)for(const f of x.refs){if(f.source==='network-a')want.a++;else{want.b++;if(x.rank==='preferred')want.shownB++;if(x.rank==='deprecated')want.dep++}}}
 const cells=(await p.locator('.pvt').first().locator('tbody tr').allInnerTexts()).map(t=>t.split(/\t|\n/).map(x=>x.trim()));
 ok('sources: counts per source match the statements',cells[0][0]==='Network A'&&cells[0][3]===String(want.a)&&cells[1][3]===String(want.b)&&cells[1][4].startsWith(want.shownB+' ')&&cells[1][6]===String(want.dep),JSON.stringify(cells));
 ok('sources: how a source was fetched',/station-export 1\.4\.0, GET \/v1\/stations/.test(await text('.pvt >> nth=0'))&&/not recorded/.test(await text('.pvt >> nth=0')));

 // a count opens the values behind it, with the first one traced
 await p.click('[data-tab="columns"]');await p.locator('.pvt').locator('tbody tr',{hasText:'Elevation'}).locator('td').last().locator('button').click();
 ok('a count lists its values',await p.locator('.pvi').count()===1&&await p.inputValue('#pvkind')==='differ'&&await p.inputValue('#pvcol')==='elev');
 let t=await text('#pvtrace');
 ok('trace: shown value, why it won, both sources with record, field and original',/1,200 m/.test(t)&&/Source priority → Network A/.test(t)&&/1,219 m\s*not shown/.test(t)&&/#st-001/.test(t)&&/field elevation_ft/.test(t)&&/\b4000\b/.test(t),t);
 await p.selectOption('#pvcol','');await p.selectOption('#pvkind','deprecated');await p.locator('.pvi').first().click();
 ok('trace: a deprecated value with its reason',/deprecated: Sensor sat in direct sun/.test(await text('#pvtrace')));
 await p.selectOption('#pvkind','computed');await p.locator('.pvi').first().click();await p.click('#pvtrace [data-in="temp"]');
 ok('trace: a computed value leads to its inputs',/Mean Temperature/.test(await text('#pvtrace .pvs.shown'))&&/field temp_c/.test(await text('#pvtrace')));

 await p.selectOption('#pvkind','');
 ok('values: all of them listed',await text('#pvcount')===want.n+' values',await text('#pvcount'));
 await p.selectOption('#pvsrc','network-b');
 ok('values: source filter',await text('#pvcount')===want.b+' values',await text('#pvcount'));await p.selectOption('#pvsrc','');
 for(const[q,n]of /** @type {[string,number][]} */ ([['4000',1],['1,200',1],['no such value',0]])){await p.fill('#pvq',q);await p.waitForTimeout(200);const c=await p.locator('.pvi').count();ok('values: search "'+q+'"',n?c>=n:c===0&&/No values match/.test(await text('#pvcount')),c)}
 await p.fill('#pvq','');await p.keyboard.press('Escape');
 if(await p.evaluate(()=>/** @type {any} */ (document.getElementById('pvd')).open))await p.keyboard.press('Escape');
 ok('Esc closes it and focus returns to the button',await p.evaluate(()=>!(/** @type {any} */ (document.getElementById('pvd')).open)&&document.activeElement?.id==='pvbtn'));

 // only the rows the table shows now; p opens it
 await p.fill('#q','ST-001');await p.waitForFunction(()=>/** @type {any} */ (window)._shown.length===1);await p.evaluate(()=>/** @type {any} */ (document.activeElement).blur());
 await p.keyboard.press('p');await p.click('[data-tab="values"]');await p.check('#pvonly');
 ok('p opens it; "Only rows in the table now" follows the filter',(await p.locator('.pvi').allInnerTexts()).every(x=>x.startsWith('ST-001'))&&await p.locator('.pvi').count()===Object.keys((m.rows.find((/** @type {any} */ r)=>r.id==='ST-001')||{claims:{}}).claims).length);
 await p.locator('.pvi').first().focus();await p.keyboard.press('ArrowDown');ok('↓ moves to the next value',await p.evaluate(()=>/** @type {any} */ (document.activeElement).dataset.i==='1'));
 await p.locator('.pvi').first().click();await p.click('[data-row="srcv"]');
 ok('Source values opens from a trace',await p.locator('#cmpm.open .srcv').count()===1&&!await p.evaluate(()=>/** @type {any} */ (document.getElementById('pvd')).open));
 await p.click('#cmpm [data-tr="elev"]');ok('Trace in Source values opens that value',/Elevation/.test(await text('#pvtrace .pvs.shown')));
 let axeSrc=null;try{axeSrc=fs.readFileSync(require.resolve('axe-core/axe.min.js',{paths:[process.cwd(),__dirname]}),'utf8')}catch(e){}
 if(!axeSrc)console.log('SKIP Data window accessibility audit (npm i -D axe-core)');
 else for(const scheme of /** @type {('light'|'dark')[]} */ (['light','dark']))for(const tab of['sources','columns','values']){await p.emulateMedia({colorScheme:scheme});await p.click(`[data-tab="${tab}"]`);await p.addScriptTag({content:axeSrc});
  const v=await p.evaluate(async()=>(await /** @type {any} */ (window).axe.run('#pvd',{runOnly:['wcag2a','wcag2aa','wcag22aa']})).violations.map((/** @type {any} */ x)=>`${x.id} (${x.nodes.length}): ${x.nodes[0].target}`));ok(`accessibility: ${tab}, ${scheme}`,!v.length,v.join(' | '))}
 ok('no page errors',!errs.length,errs.join('; '));await p.close();

 ({p,errs}=await open(url,{viewport:{width:390,height:800}}));await p.click('#pvbtn');await p.click('[data-tab="values"]');await p.locator('.pvi').nth(3).click();
 ok('phone: fits the width, and Back to the list returns to the picked value',await p.evaluate(()=>{const d=/** @type {any} */ (document.querySelector('.pvbody'));return d.scrollWidth<=d.clientWidth+1})&&await p.click('.pvback').then(()=>p.evaluate(()=>/** @type {any} */ (document.activeElement).dataset.i==='3')));await p.close();

 // text from sources is escaped and only web addresses become links; no why, no source names, no fetch record
 const evil='<img src=x onerror="window.__x=1">';
 ({p,errs}=await open(write('evil',{title:'E',config:{key:'e',idCols:['id'],fileName:'e'},cols:[{k:'id',l:'Id'},{k:'v',l:'V'}],meta:{asOf:'2026-01-01',sources:{S:'2026-01-01'},sourceInfo:{s:{url:'javascript:alert(1)',fetch:{agent:{name:evil},endpoints:['javascript:alert(2)'],note:evil}}}}},
  [{id:evil,v:evil,claims:{v:[{value:evil,rank:'preferred',refs:[{source:'s',record:evil,field:evil,original:evil,retrieved:evil}]},{value:'b',rank:'deprecated',reason:evil,refs:[{source:evil}]}]}}])));
 await p.click('#pvbtn');await p.click('[data-tab="values"]');await p.locator('.pvi').first().click();await p.waitForTimeout(100);
 ok('source text is escaped; a javascript: address is not a link',await p.evaluate(()=>!(/** @type {any} */ (window).__x)&&!document.querySelector('#pvd img')&&!document.querySelector('#pvd a'))&&!errs.length,errs.join('; '));await p.close();

 ({p}=await open(write('plain',{title:'P',config:{key:'p',idCols:['id'],fileName:'p'},cols:[{k:'id',l:'Id'}],meta:{asOf:'2026-01-01',sources:{S:'2026-01-01'}}},[{id:'a'}])));await p.keyboard.press('p');
 ok('a table without statements has no button and p does nothing',await p.locator('#pvbtn').count()===0&&!await p.evaluate(()=>/** @type {any} */ (document.getElementById('pvd')).open));
 // the data management page in the window: fetched from a server, framed from disk, and kept inside the page
 const {manage}=require('../multisource/manage.js'),http=require('http');
 const spec=(/** @type {string|null} */ href)=>({...m.spec,links:href?[{href,text:'Data'}]:[]}),man=manage(pkg,m,{tableHref:'stations.html'});
 fs.writeFileSync(path.join(dir,'manage.html'),man);write('stations',spec('manage.html'),m.rows);write('gone',spec('gone/manage.html'),m.rows);write('own',spec('#manage'),m.rows);
 fs.writeFileSync(path.join(dir,'one.html'),build(m.spec,m.rows,undefined,{manage:man}));
 const srv=http.createServer((q,a)=>{const f=path.join(dir,path.basename(q.url||''));if(q.url==='/gone/manage.html'||!fs.existsSync(f)){a.statusCode=404;a.end('no');return}a.setHeader('content-type','text/html');a.end(fs.readFileSync(f))});
 await new Promise(r=>srv.listen(0,'127.0.0.1',()=>r(0)));const web='http://127.0.0.1:'+/** @type {any} */ (srv.address()).port+'/';
 for(const[how,u]of [['fetched',web+'stations.html'],['from disk','file://'+path.join(dir,'stations.html')],['inside the page',web+'one.html']]){
  ({p,errs}=await open(u));const F=p.frameLocator('#pvframe iframe'),tabs=()=>p.evaluate(()=>[...document.querySelectorAll('#pvd [data-tab]')].map((/** @type {any} */ x)=>x.dataset.tab+(x.getAttribute('aria-pressed')==='true'?'*':'')).join());
  const on=(/** @type {string} */ t)=>p.waitForFunction(t=>document.querySelector(`#pvd [data-tab="${t}"]`)?.getAttribute('aria-pressed')==='true',t),seen=async()=>(await Promise.all(['sources','rules','flow','mapping','unmapped','problems','conflicts','deprecated'].map(async i=>await F.locator('#'+i).isVisible()?i:''))).filter(Boolean).join();
  await p.click('.hlinks a');await F.locator('#t-sources').waitFor();
  ok(how+': the header link opens the window on Sources',await tabs()==='sources*,columns,values,problems'&&await seen()==='sources,rules'&&!await F.locator('h1').isVisible()&&p.url().startsWith(u),await tabs()+' '+await seen());
  await p.click('[data-tab="columns"]');await F.locator('#flowcol').waitFor();const a=await seen();await p.click('[data-tab="problems"]');await F.locator('#t-deprecated').waitFor();
  ok(how+': Columns and Problems show their sections',a==='flow,mapping,unmapped'&&await seen()==='problems,conflicts,deprecated',a+' '+await seen());
  await F.locator('#t-byfield a').click();await p.waitForSelector('#pvtrace .pvs.shown');
  ok(how+': a conflict count lists its values in Values',await tabs()==='sources,columns,values*,problems'&&await p.inputValue('#pvcol')==='elev'&&await p.inputValue('#pvkind')==='differ'&&await p.locator('.pvi').count()===1);
  await p.locator('#pvtrace .pvset',{hasText:'Column flow'}).click();await F.locator('#flowbox').waitFor();await on('columns');
  ok(how+': Column flow opens that column',await F.locator('#flowcol').inputValue()==='elev');
  await p.click('[data-tab="values"]');await p.locator('#pvtrace .pvset',{hasText:'Column settings'}).count()||await p.locator('.pvi').first().click();await p.locator('#pvtrace .pvset',{hasText:'Column settings'}).click();await F.locator('#field-elev.target').waitFor();
  await F.locator('#field-elev a',{hasText:'Its rules'}).click();await on('sources');ok(how+': a link to another tab\'s row goes there',await F.locator('#rule-elev.target').isVisible());
  // Edit settings from Values goes to the picked column, and stays on across the tabs
  await p.click('[data-tab="values"]');await p.locator('.pvi').first().click();await p.click('[data-a="edit"]');await F.locator('#editor').waitFor();await on('columns');
  await F.locator('.tg[data-f="elev"] input').fill('Height');await F.locator('.tg[data-f="elev"] input').press('Enter');
  await p.click('[data-tab="values"]');await p.click('[data-tab="sources"]');const pr=F.locator('.ev[data-src="network-a"][data-p="x-priority"] input');await pr.fill('30');await pr.press('Tab');
  ok(how+': Edit settings covers the tabs and lists the changes',await p.locator('[data-a="edit"]').innerText()==='Done editing'&&await F.locator('.chg li').count()===2,await F.locator('#changes').innerText());
  const[dl]=await Promise.all([p.waitForEvent('download'),F.locator('#mdl').click()]);const j=JSON.parse(fs.readFileSync(/** @type {string} */ (await dl.path()),'utf8'));
  ok(how+': the edited package downloads from the window',dl.suggestedFilename()==='datapackage.json'&&j.resources[0]['x-priority']===30,dl.suggestedFilename());
  await F.locator('#mdiscard').click();await p.click('[data-a="edit"]');await F.locator('#editor').waitFor({state:'hidden'});
  if(axeSrc&&how==='inside the page')for(const scheme of /** @type {('light'|'dark')[]} */ (['light','dark'])){await p.emulateMedia({colorScheme:scheme});for(const tab of['sources','columns','problems']){await p.click(`[data-tab="${tab}"]`);await p.waitForTimeout(100);
   const fr=p.frames().find(f=>f!==p.mainFrame());if(!fr)continue;await fr.addScriptTag({content:axeSrc});const v=await fr.evaluate(async()=>(await /** @type {any} */ (window).axe.run(document,{runOnly:['wcag2a','wcag2aa','wcag22aa']})).violations.map((/** @type {any} */ x)=>`${x.id} (${x.nodes.length}): ${x.nodes[0].target}`));
   ok(`accessibility: ${tab} in the window, ${scheme}`,!v.length,v.join(' | '))}}
  await p.click('[data-tab="sources"]');await F.locator('#t-sources').click();await p.keyboard.press('Escape');await p.waitForFunction(()=>!(/** @type {any} */ (document.getElementById('pvd')).open));
  ok(how+': Esc inside the settings closes the window; no page errors',!errs.length,errs.join('; '));
  if(how!=='from disk'){await p.setViewportSize({width:390,height:800});await p.evaluate(()=>/** @type {any} */ (document.activeElement).blur());await p.keyboard.press('p');await F.locator('#t-sources').waitFor();
   const fits=await F.locator('html').evaluate(e=>e.scrollWidth<=e.clientWidth+1);ok(how+': fits a phone',fits&&await p.evaluate(()=>{const d=/** @type {any} */ (document.getElementById('pvd'));return d.scrollWidth<=d.clientWidth+1}))}
  await p.close()}
 // in the claude.ai artifact viewer only the table page has the downloads capability: the frame hands it the file
 {const c=await browser.newContext();await c.addInitScript(()=>{if(window===window.top)Object.assign(window,{__saved:[],__log:[],claude:{use:async()=>({save:async(/** @type {any} */ o)=>{const W=/** @type {any} */ (window);W.__log.push('save '+o.filename+' '+o.data.size);try{const t=await o.data.text();W.__log.push('read '+t.length);W.__saved.push([o.filename,t])}catch(e){W.__log.push('read failed '+e)}}})}})});
  p=await c.newPage();await p.goto(web+'stations.html');await p.click('.hlinks a');const F=p.frameLocator('#pvframe iframe');await F.locator('#t-sources').waitFor();await p.click('[data-a="edit"]');
  const pr=F.locator('.ev[data-src="network-a"][data-p="x-priority"] input');await pr.fill('30');await pr.press('Tab');const errs2=/** @type {string[]} */ ([]);p.on('console',(/** @type {any} */ m)=>errs2.push(m.text()));p.on('pageerror',(/** @type {Error} */ e)=>errs2.push(e.message));
  await p.evaluate(()=>window.addEventListener('message',e=>/** @type {any} */ (window).__log.push('message '+(e.data&&e.data.hdt)+' '+(e.source===/** @type {any} */ (document.querySelector('#pvframe iframe')).contentWindow))));
  await F.locator('#mdl').click();await p.waitForFunction(()=>/** @type {any} */ (window).__saved.length,null,{timeout:10000}).catch(()=>{});
  const sv=await p.evaluate(()=>/** @type {any} */ (window).__saved);
  const why=JSON.stringify({saved:sv.length,top:await p.evaluate('typeof dlReady+" "+(typeof dlNs)+" "+String(dlNs&&typeof dlNs.save)+" "+typeof (window.claude&&window.claude.use)'),frame:await F.locator('html').evaluate(()=>typeof /** @type {any} */ (window).hdtSave+' '+(document.getElementById('mmsg')||{}).textContent),errs:errs2,log:await p.evaluate(()=>/** @type {any} */ (window).__log)});
  ok('artifact viewer: the table page saves the edited package',sv.length===1&&sv[0][0]==='datapackage.json'&&JSON.parse(sv[0][1]).resources[0]['x-priority']===30,why);await c.close()}
 ({p}=await open(web+'one.html#manage/field-wind'));await p.frameLocator('#pvframe iframe').locator('#field-wind.target').waitFor();ok('#manage/<id> in the address opens that row',true);await p.close();
 ({p}=await open(web+'gone.html'));await p.click('.hlinks a');await p.waitForSelector('#pvmain .pvt');
 ok('a data management page that does not load: Sources and Columns count from the statements, with a link',await p.locator('#pvd [data-tab]').count()===3&&await p.locator('#pvmain a[href="gone/manage.html"]').count()===1);await p.close();
 ({p}=await open(web+'own.html'));await p.click('#pvbtn');await p.click('[data-tab="columns"]');
 ok('a page with its own #manage copy keeps its links',await p.locator('.pvset[href="#manage/flow-elev"]').count()===1&&await p.locator('#pvframe').isHidden());await p.close();
 srv.close();
 await browser.close();fs.rmSync(dir,{recursive:true,force:true});
 if(bad){console.error(bad+' failed');process.exit(1)}
})().catch(e=>{console.error(e);process.exit(1)});
