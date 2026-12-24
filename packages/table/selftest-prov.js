#!/usr/bin/env node
/// <reference types="node" />
// Self-test for the provenance viewer: overview counts, drill-down, search and filters, the trace of one value, keyboard, escaping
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
 ok('opens as a modal dialog on the overview',await p.evaluate(()=>{const d=/** @type {any} */ (document.getElementById('pvd'));return d.open&&d.matches(':modal')}));
 const want={n:0,a:0,b:0,shownB:0,dep:0,differ:0};
 for(const r of m.rows)for(const C of Object.values(/** @type {Record<string,any[]>} */ (r.claims))){want.n++;if(C.filter(x=>x.rank!=='deprecated').length>1)want.differ++;
  for(const x of C)for(const f of x.refs){if(f.source==='network-a')want.a++;else{want.b++;if(x.rank==='preferred')want.shownB++;if(x.rank==='deprecated')want.dep++}}}
 const cells=(await p.locator('.pvt').first().locator('tbody tr').allInnerTexts()).map(t=>t.split(/\t|\n/).map(x=>x.trim()));
 ok('overview: counts per source match the statements',cells[0][0]==='Network A'&&cells[0][3]===String(want.a)&&cells[1][3]===String(want.b)&&cells[1][4].startsWith(want.shownB+' ')&&cells[1][6]===String(want.dep),JSON.stringify(cells));
 ok('overview: how a source was fetched',/station-export 1\.4\.0, GET \/v1\/stations/.test(await text('.pvt >> nth=0'))&&/not recorded/.test(await text('.pvt >> nth=0')));

 // a count opens the values behind it, with the first one traced
 await p.locator('.pvt').nth(1).locator('tbody tr',{hasText:'Elevation'}).locator('td').last().locator('button').click();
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
 if(!axeSrc)console.log('SKIP provenance viewer accessibility audit (npm i -D axe-core)');
 else for(const scheme of /** @type {('light'|'dark')[]} */ (['light','dark']))for(const tab of['overview','values']){await p.emulateMedia({colorScheme:scheme});await p.click(`[data-tab="${tab}"]`);await p.addScriptTag({content:axeSrc});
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
 await browser.close();fs.rmSync(dir,{recursive:true,force:true});
 if(bad){console.error(bad+' failed');process.exit(1)}
})().catch(e=>{console.error(e);process.exit(1)});
