#!/usr/bin/env node
// Self-test for a page built from template.html. Usage: node selftest.js page.html [--shots dir]
// Needs Playwright: npm i -D playwright && npx playwright install chromium
/// <reference types="node" />
// The p.evaluate callbacks below run inside the page, where these globals and the DOM exist. Declaring them here as any
// only tells the type checker about them; node never reads them.
/* eslint-disable no-var */
/** @type {any[]} */ var DATA;
/** @type {any[]} */ var COLS;
/** @type {any} */ var META;
/** @type {any[]} */ var TOGGLES;
/** @type {Record<string, any[]>} */ var SPEC_TAGS;
/** @type {any} */ var CONFIG;
/** @type {any[]} */ var ID;
/** @type {Set<any>} */ var hidden;
/** @type {any[]} */ var sortL;
/** @type {any} */ var filt;
/** @type {any} */ var frz;
/** @type {any} */ var detail;
/** @type {any} */ var cmpm;
/** @type {any} */ var cmp;
/** @type {any} */ var utags;
/** @type {Set<any>} */ var thide;
/** @type {Set<string>} */ var stars;
/** @type {(t: any) => any[]} */ var tagCols;
/** @type {any} */ var tval;
/** @type {any} */ var tover;
/** @type {any} */ var tgOn;
/** @type {any} */ var keys;
/** @type {any} */ var isProv;
/** @type {any} */ var drawCols;
/** @type {any} */ var applyCols;
/** @type {any} */ var printFit;
/** @type {any} */ var setTheme;
/** @type {any} */ var editTag;
/** @type {() => void} */ var render;
/** @type {any} */ var axe;
/** @type {any} */ var h;
/** @type {any} */ var document;
/** @type {any} */ var window;
/** @type {any} */ var location;
/** @type {any} */ var localStorage;
/** @type {any} */ var grpBin;
/** @type {any} */ var grpK;
/** @type {any} */ var markRows;
/** @type {any} */ var fmtVal;
/** @type {any} */ var drawCmp;
/** @type {any} */ var heat;
/** @type {any} */ var heatOf;
/** @type {any} */ var fmtNum;
/** @type {any} */ var COLBY;
/** @type {any} */ var minMax;
/** @type {any} */ var buildSummary;
/** @type {any} */ var rowKey;
/** @type {any} */ var toggleStar;
/** @type {any} */ var dispatchEvent;
/** @type {any} */ var Event;
const path=require('path');/** @type {any} */let pw;try{pw=require('playwright')}catch(e){try{pw=require(process.env.PLAYWRIGHT_PATH||'playwright-core')}catch(_){console.error('Install Playwright: npm i -D playwright && npx playwright install chromium');process.exit(2)}}
const file=process.argv[2];if(!file){console.error('Usage: node selftest.js page.html [--shots dir]');process.exit(2)}
const si=process.argv.indexOf('--shots'),shots=si>0?process.argv[si+1]:null;
const url='file://'+path.resolve(file);let fails=0;
/**
 * @param {string} name
 * @param {unknown} cond
 * @param {string} [info]
 */
const ok=(name,cond,info='')=>{console.log((cond?'PASS ':'FAIL ')+name+(info?'  ('+info+')':''));if(!cond)fails++};
// HDT_BROWSER picks the engine (chromium, firefox, webkit). Only Chromium can make a PDF; the others just fire the print events.
const ENGINE=process.env.HDT_BROWSER||'chromium';
/**
 * @param {import('playwright').Page} p
 * @param {any} o
 */
const toPdf=async(p,o)=>{if(ENGINE==='chromium')return p.pdf(o);await p.evaluate(()=>{dispatchEvent(new Event('beforeprint'));dispatchEvent(new Event('afterprint'))});return null};
(async()=>{const b=/** @type {import('playwright').Browser} */(await pw[ENGINE].launch());const ctx=await b.newContext({viewport:{width:1400,height:850},acceptDownloads:true});const p=await ctx.newPage();
 /** @type {string[]} */const errs=[];p.on('pageerror',e=>errs.push(e.message));p.on('console',m=>{if(m.type()==='error')errs.push(m.text())});
 await p.goto(url);await p.evaluate(()=>localStorage.clear());await p.reload();
 const n=await p.evaluate(()=>({rows:document.querySelectorAll('#t tbody tr').length,total:DATA.length,cols:COLS.length}));
 ok('rows render',n.rows===n.total&&n.rows>0,`${n.rows}/${n.total}`);
 ok('freeze applied',await p.evaluate(()=>frz===0||document.querySelectorAll('#t thead tr.h th.fz').length===Math.min(frz,COLS.filter(c=>!hidden.has(c.k)).length)));
 ok('summary row',await p.evaluate(()=>document.querySelector('#t tfoot td')!==null));
 ok('freshness line',await p.evaluate(()=>typeof META==='undefined'||/Data as of/.test(document.getElementById('fresh').textContent)));
 // Typing in the search box or a column filter waits TYPE_WAIT ms on big tables (150 over 2,000 rows); let it pass before checking
 const typeWait=await p.evaluate(()=>TYPE_WAIT+100);const settle=()=>p.waitForTimeout(typeWait);
 // search filter
 const term=await p.evaluate(()=>{const c=COLS.find(c=>!c.n&&!c.src&&!c.img);return String(DATA.find(d=>d[c.k]&&d[c.k]!=="—")[c.k]).slice(0,6)});
 await p.fill('#q',term);await settle();const nf=await p.evaluate(()=>document.querySelectorAll('#t tbody tr').length);ok('search filters',nf>0&&nf<=n.total,`"${term}" -> ${nf}`);
 // sort by first number column
 const ni=await p.evaluate(()=>COLS.findIndex(c=>c.n&&!hidden.has(c.k)));
 if(ni>=0){await p.click(`#t thead tr.h th:nth-child(${ni+1})`);ok('sort',await p.evaluate(()=>sortL.length===1))}
 // view link
 const href=await p.evaluate(()=>location.href);ok('view in URL',href.includes('#view='));
 const p2=await ctx.newPage();await p2.goto(href);ok('view link reopens',await p2.evaluate(t=>document.getElementById('q').value===t&&sortL.length===1,term));await p2.close();
 // named view
 await p.click('#views summary');await p.fill('#vname','selftest');await p.click('#vsave');await p.click('#reset');
 await p.click('#views summary');await p.click('#vlist a');ok('named view applies',await p.evaluate(t=>document.getElementById('q').value===t,term));
 await p.click('#reset');
 // filter chips
 await p.click('#reset');
 ok('chips: none when nothing active',await p.evaluate(()=>document.querySelectorAll('#chips button').length===0));
 await p.fill('#q',term);await settle();
 ok('chips: search chip',await p.evaluate(t=>[...document.querySelectorAll('#chips button')].some(b=>b.textContent.includes('Search: '+t)),term));
 await p.click('#chips button');
 ok('chips: x clears search',await p.evaluate(()=>document.getElementById('q').value===''&&document.querySelectorAll('#chips button').length===0&&document.querySelectorAll('#t tbody tr').length===DATA.length));
 const ck=await p.evaluate(()=>{const c=COLS.find(c=>c.n&&!c.src);return c&&c.k});
 if(ck){await p.evaluate(k=>{const i=COLS.findIndex(c=>c.k===k);const inp=document.querySelector(`#t thead tr.f th:nth-child(${i+1}) input`);inp.value='>0';inp.dispatchEvent(new Event('input',{bubbles:true}))},ck);await settle();
  ok('chips: column filter chip',await p.evaluate(k=>{const c=COLS.find(c=>c.k===k);return [...document.querySelectorAll('#chips button')].some(b=>b.textContent.startsWith(c.l+': >0'))},ck));
  await p.evaluate(k=>{hidden.add(k);render()},ck);
  ok('chips: hidden-column flag',await p.evaluate(()=>/hidden column/.test(document.querySelector('#chips button').textContent)));
  await p.evaluate(k=>{hidden.delete(k);render()},ck);
  await p.click('#chips button');
  ok('chips: x clears column filter and its input',await p.evaluate(k=>{const i=COLS.findIndex(c=>c.k===k);return !filt[k]&&document.querySelector(`#t thead tr.f th:nth-child(${i+1}) input`).value===''&&document.querySelectorAll('#chips button').length===0},ck))}
 const sk=await p.evaluate(()=>{const c=COLS.find(c=>!c.src);return c.k});
 await p.evaluate(k=>{sortL=[[k,1]];render()},sk);
 ok('chips: sort chip',await p.evaluate(()=>/^Sort: /.test(document.querySelector('#chips button').textContent)));
 await p.click('#chips button');
 ok('chips: x removes sort',await p.evaluate(()=>sortL.length===0&&document.querySelectorAll('#chips button').length===0));
 // quick filters share the chip bar
 if(await p.evaluate(()=>TOGGLES.length))ok('chip bar: quick filters sit in it, not in the toolbar',await p.evaluate(()=>document.querySelectorAll('#chipbar #toggles input[data-t]').length>0&&document.querySelectorAll('.bar input[data-t]').length===0&&!document.getElementById('chipbar').hidden));
 if(await p.evaluate(()=>TOGGLES.some(t=>t.filter&&t.filter.col==='type'))){
  const ti=await p.evaluate(()=>TOGGLES.findIndex(t=>t.filter&&t.filter.col==='type'));
  await p.check(`#toggles input[data-t="${ti}"]`);await p.waitForTimeout(150);
  ok('chip bar: a pressed quick filter is not repeated as a chip',await p.evaluate(()=>window._shown.length<DATA.length&&document.querySelectorAll('#chips button').length===0));
  await p.evaluate(()=>{filt.type=['Gas giant'];render()});
  ok('chip bar: a hand-made filter on that column gets a chip, the toggle unticks',await p.evaluate(i=>document.querySelectorAll('#chips button').length===1&&!document.querySelector(`#toggles input[data-t="${i}"]`).checked,ti));
  await p.click('#reset');await p.waitForTimeout(100)}
 // multi-select filter chips: pick values in the popup, see one chip, remove it
 const msf=await p.evaluate(()=>{const c=COLS.find(c=>c.sel&&!c.src&&!hidden.has(c.k)&&new Set(DATA.map(d=>String(d[c.k]))).size>=3);return c&&{k:c.k,l:c.l,i:COLS.indexOf(c),vals:[...new Set(DATA.map(d=>String(d[c.k])))].sort((a,b)=>a==="—"?1:b==="—"?-1:a.localeCompare(b))}});
 if(msf){
  await p.click(`#t thead tr.f th:nth-child(${msf.i+1}) button.ms`);
  const boxes=await p.$$('.mspop .mslist input');await boxes[0].check();await boxes[1].check();
  const want=msf.vals.slice(0,2).join(', ');
  const chip=()=>p.evaluate(l=>[...document.querySelectorAll('#chips button')].map(b=>b.textContent).filter(t=>t.startsWith(l+': ')),msf.l);
  ok('multi-select chip: one chip lists the picked values',(await chip()).join('|')===`${msf.l}: ${want} ×`,(await chip()).join('|'));
  ok('multi-select chip: the filter button agrees',await p.evaluate(i=>document.querySelector(`#t thead tr.f th:nth-child(${i+1}) button.ms`).textContent==='2 selected',msf.i));
  await p.keyboard.press('Escape');
  await p.evaluate(k=>{hidden.add(k);render()},msf.k);
  ok('multi-select chip: flagged when the column is hidden',await p.evaluate(l=>[...document.querySelectorAll('#chips button')].some(b=>b.textContent.startsWith(l+': ')&&/hidden column/.test(b.textContent)),msf.l));
  await p.evaluate(k=>{hidden.delete(k);render()},msf.k);
  await p.click(`#chips button:has-text("${msf.l}: ")`);
  ok('multi-select chip: x clears the filter, the button and the rows',await p.evaluate(([k,i])=>!(filt[k]||[]).length&&document.querySelector(`#t thead tr.f th:nth-child(${i+1}) button.ms`).textContent==='All'&&document.querySelectorAll('#chips button').length===0&&window._shown.length===DATA.length,[msf.k,msf.i]));
 }
 // print layout
 await p.fill('#q',term);await settle();
 await p.emulateMedia({media:'print'});
 const pr=await p.evaluate(()=>{const v=(/** @type {string} */ s)=>{const e=document.querySelector(s);return e?getComputedStyle(e):/** @type {CSSStyleDeclaration} */(/** @type {unknown} */(null))};const vis=(/** @type {string} */ s)=>{const e=document.querySelector(s);return !!e&&getComputedStyle(e).display!=='none'};
  const bar=[...document.querySelectorAll('.bar>*')].filter(e=>getComputedStyle(e).display!=='none');
  return {barOnlyCount:bar.length===1&&bar[0].id==='count',filterRow:vis('#t thead tr.f'),thPos:v('#t thead tr.h th').position,tfPos:v('#t tfoot td')&&v('#t tfoot td').position,
   thead:v('#t thead').display,wrapOverflow:v('.wrap').overflow,howto:vis('.hint .howto'),title:vis('h1'),chips:vis('#chips button'),bg:v('body').backgroundColor,cmpb:vis('.cmpb')}});
 ok('print: toolbar hidden, row count kept',pr.barOnlyCount);
 ok('print: filter row hidden',!pr.filterRow);
 ok('print: headers not sticky',pr.thPos==='static'&&pr.tfPos!=='sticky');
 ok('print: header repeats per page',pr.thead==='table-header-group');
 ok('print: table not in a scroll box',pr.wrapOverflow==='visible');
 ok('print: how-to hidden, title and chips shown',!pr.howto&&pr.title&&pr.chips);
 ok('print: light colours',pr.bg==='rgb(255, 255, 255)');
 ok('print: a table that fits is not shrunk',await p.evaluate(()=>{const keep=[...hidden];COLS.slice(3).forEach(c=>hidden.add(c.k));printFit();const z=document.documentElement.style.getPropertyValue('--pz');document.documentElement.style.removeProperty('--pz');document.documentElement.classList.remove('pfit');hidden.clear();keep.forEach(k=>hidden.add(k));return z==='1.000'}));
 if(shots&&ENGINE==='chromium'){require('fs').mkdirSync(shots,{recursive:true});await p.pdf({path:path.join(shots,'print.pdf'),preferCSSPageSize:true});ok('print: PDF written',require('fs').statSync(path.join(shots,'print.pdf')).size>1000)}
 await p.emulateMedia({media:'screen'});
 ok('print: screen layout back',await p.evaluate(()=>getComputedStyle(document.querySelector('#t thead tr.f')).display!=='none'));
 await p.click('#reset');
 // mobile cards
 const m=await ctx.newPage();await m.setViewportSize({width:390,height:800});m.on('pageerror',e=>errs.push(e.message));await m.goto(url);
 const mo=await m.evaluate(()=>{const tr=document.querySelector('#t tbody tr');const tds=[...tr.children].filter((/** @type {Element} */ td)=>getComputedStyle(td).display!=='none');const lab=(/** @type {Element} */ td)=>getComputedStyle(td,'::before').content;
  const first=tds.find(td=>td.classList.contains('cid'));const other=tds.find(td=>!td.classList.contains('cid'));
  return {block:getComputedStyle(tr).display==='block',noHScroll:document.documentElement.scrollWidth<=innerWidth,title:!!first,label:other?lab(other)==='"'+COLS.find(c=>c.l===other.dataset.l).l+'"':false,
   stuck:getComputedStyle(document.querySelector('#t thead tr.h th')).position,filterHidden:getComputedStyle(document.querySelector('#t thead tr.f')).display==='none',fbtn:getComputedStyle(document.getElementById('fbtn')).display!=='none',sfoot:getComputedStyle(document.querySelector('#t tfoot')).display==='none',rows:document.querySelectorAll('#t tbody tr').length===DATA.length}});
 ok('mobile: rows are cards',mo.block&&mo.rows);
 ok('mobile: no sideways page scroll',mo.noHScroll);
 ok('mobile: a long unbroken value wraps inside its card',await m.evaluate(()=>{const td=document.querySelector('#t tbody td:not(.wd)');if(!td)return true;const was=td.textContent;td.textContent='/'+'x'.repeat(300);const ok=document.documentElement.scrollWidth<=innerWidth;td.textContent=was;return ok}));
 ok('mobile: identity columns are the title',mo.title);
 ok('mobile: cards are not held to the table box height',await m.evaluate(()=>getComputedStyle(document.querySelector('.wrap')).maxHeight==='none'));
 ok('mobile: source links wrap under their label',await m.evaluate(()=>{const td=document.querySelector('#t tbody td.srcl');return !td||getComputedStyle(td).display==='block'}));
 ok('mobile: other values carry their column label',mo.label);
 ok('mobile: headers not sticky, summary row hidden',mo.stuck==='static'&&mo.sfoot);
 // desktop-style checks on the same page: header tag chips, group collapse, grouped export
 ok('column tags: chips under the headers when on, none when off',await m.evaluate(()=>{const c=COLS.find(c=>tagsOf(c.k).length);if(!c)return true;const b=document.getElementById('ctagbox'),n=()=>document.querySelectorAll('#t thead tr.h .ctg1').length;const off=n();b.checked=true;b.dispatchEvent(new Event('change'));const on=n();b.checked=false;b.dispatchEvent(new Event('change'));return off===0&&on>0&&n()===0}));
 ok('group by: collapsing a group removes its rows from the shown rows but not the export; the link carries the choice',await m.evaluate(()=>{const c=COLS.find(c=>c.sel);if(!c)return true;const s=document.getElementById('grpsel');s.value=c.k;s.dispatchEvent(new Event('change'));document.querySelector('#t tbody .gtog').click();const shown=window._shown.length,exp=window._export.length,gb=getState().gb===c.k,exp2=document.querySelector('#t tbody .gtog[aria-expanded=false]')!==null;s.value='';s.dispatchEvent(new Event('change'));return shown<DATA.length&&exp===DATA.length&&gb&&exp2&&getState().gb===undefined}));
 // tags and groups work in cards
 ok('mobile: column tags show in the card labels',await m.evaluate(()=>{const c=COLS.find(c=>tagsOf(c.k).length);if(!c)return true;document.getElementById('ctagbox').checked=true;document.getElementById('ctagbox').dispatchEvent(new Event('change'));const td=[...document.querySelectorAll('#t tbody td')].find(td=>td.dataset.l===c.l);const ok=!!td&&td.dataset.lt.includes(tagsOf(c.k)[0]);document.getElementById('ctagbox').checked=false;document.getElementById('ctagbox').dispatchEvent(new Event('change'));return ok}));
 ok('mobile: grouping puts a heading above each group',await m.evaluate(()=>{const c=COLS.find(c=>c.sel);if(!c)return true;const s=document.getElementById('grpsel');s.value=c.k;s.dispatchEvent(new Event('change'));const n=document.querySelectorAll('#t tbody tr.grp').length,vals=new Set(DATA.map(d=>String(d[c.k]??'—'))).size;const rows=document.querySelectorAll('#t tbody tr[data-k]').length;s.value='';s.dispatchEvent(new Event('change'));return n===vals&&rows===DATA.length&&!document.querySelector('#t tbody tr.grp')}));
 ok('mobile: filter sheet hidden until Filters is tapped',mo.filterHidden&&mo.fbtn);
 // cards: one Sort by list and an order button replace the header buttons
 {const st=await m.evaluate(()=>({pills:getComputedStyle(document.querySelector('#t thead tr.h')).display,list:getComputedStyle(document.getElementById('csort')).display}));
  const k=await m.evaluate(()=>COLS.find(c=>c.n&&!c.img).k);await m.selectOption('#csel',k);const s1=await m.evaluate(()=>JSON.stringify(sortL));await m.click('#cdir');const s2=await m.evaluate(()=>JSON.stringify(sortL));
  await m.selectOption('#csel','');const s3=await m.evaluate(()=>sortL.length);
  ok('mobile: Sort by list and order button sort the cards',st.pills==='none'&&st.list==='flex'&&s1===JSON.stringify([[k,1]])&&s2===JSON.stringify([[k,-1]])&&s3===0,JSON.stringify([st,s1,s2,s3]))}
 await m.click('#fbtn');
 ok('mobile: Filters shows the filter fields',await m.evaluate(()=>getComputedStyle(document.querySelector('#t thead tr.f')).display==='block'&&document.getElementById('fbtn').getAttribute('aria-expanded')==='true'));
 await m.click('#fbtn');
 if(await m.evaluate(()=>getComputedStyle(document.getElementById('pbtn')).display!=='none')){
  const vis=()=>m.evaluate(()=>{const tr=document.querySelector('#t tbody tr');return COLS.map((c,i)=>isProv(c)?tr.children[i]:null).filter(td=>td&&getComputedStyle(td).display!=='none').length});
  const before=await vis();await m.click('#pbtn');const after=await vis();
  ok('mobile: Provenance hides status and source cells',before>0&&after===0&&await m.evaluate(()=>document.getElementById('pbtn').getAttribute('aria-pressed')==='false'));
  await m.click('#t tbody tr:first-child td.cid');await m.waitForTimeout(250);
  ok('Provenance off: details panel leaves out provenance rows and statements',await m.evaluate(()=>[...document.querySelectorAll('#detail tr.prov,#detail .dnote.prov')].every(e=>getComputedStyle(e).display==='none')));
  await m.keyboard.press('Escape');await m.setViewportSize({width:1200,height:800});await m.waitForTimeout(300);
  ok('Provenance off: table view hides provenance columns',await vis()===0);
  await m.setViewportSize({width:390,height:800});await m.waitForTimeout(300);
  await m.click('#pbtn');ok('mobile: Provenance shows them again',await vis()===before)}
 await m.click('#t tbody tr:first-child td.cid');await m.waitForTimeout(250);
 ok('mobile: tapping a card opens details',await m.evaluate(()=>document.getElementById('detail').classList.contains('open')));
 await m.keyboard.press('Escape');
 await m.waitForTimeout(500);if(shots)await m.screenshot({path:path.join(shots,'mobile.png')});
 await m.close();
 // theme and density
 const bgOf=()=>p.evaluate(()=>getComputedStyle(document.body).backgroundColor);
 await p.emulateMedia({colorScheme:'light'});
 ok('theme: auto follows a light system',await bgOf()==='rgb(247, 247, 248)');
 await p.evaluate(()=>{document.getElementById('disp').open=true});await p.selectOption('#themesel','dark');
 ok('theme: Dark overrides a light system',await bgOf()==='rgb(20, 20, 24)'&&await p.evaluate(()=>document.documentElement.dataset.theme==='dark'));
 ok('theme: in the view URL',await p.evaluate(()=>decodeURIComponent(location.hash).includes('"th":"dark"')));
 await p.reload();
 ok('theme: remembered after reload',await bgOf()==='rgb(20, 20, 24)'&&await p.evaluate(()=>document.getElementById('themesel').value==='dark'));
 await p.emulateMedia({colorScheme:'dark'});await p.evaluate(()=>{document.getElementById('disp').open=true});await p.selectOption('#themesel','light');
 ok('theme: Light overrides a dark system',await bgOf()==='rgb(247, 247, 248)');
 await p.selectOption('#themesel','auto');
 ok('theme: Auto follows a dark system',await bgOf()==='rgb(20, 20, 24)'&&await p.evaluate(()=>!document.documentElement.dataset.theme&&!/"th"/.test(decodeURIComponent(location.hash))));
 await p.emulateMedia({colorScheme:'light'});
 const rowH=()=>p.evaluate(()=>document.querySelector('#t tbody tr:first-child').getBoundingClientRect().height);
 const h0=await rowH();await p.evaluate(()=>{document.getElementById('disp').open=true});await p.selectOption('#densesel','compact');const h1=await rowH();
 ok('density: compact makes rows shorter',h1<h0,`${h0.toFixed(0)} -> ${h1.toFixed(0)} px`);
 ok('density: filter row sticks under the header',await p.evaluate(()=>{const hh=document.querySelector('#t thead tr.h').getBoundingClientRect().height;return Math.abs(parseFloat(getComputedStyle(document.querySelector('#t thead tr.f th')).top)-hh)<1.5}));
 ok('density: in the view URL and remembered',await p.evaluate(()=>decodeURIComponent(location.hash).includes('"dn":"compact"'))&&(await p.reload(),await p.evaluate(()=>document.getElementById('densesel').value==='compact')));
 await p.evaluate(()=>{document.getElementById('disp').open=true});await p.selectOption('#densesel','comfortable');
 ok('density: comfortable restores the height',Math.abs(await rowH()-h0)<1);
 await p.evaluate(()=>localStorage.clear());await p.reload();
 // layout switch: cards on a wide screen, table on a narrow one
 const openDisp=(/** @type {import('playwright').Page} */ pg)=>pg.evaluate(()=>{/** @type {HTMLDetailsElement} */(document.getElementById('disp')).open=true});
 await openDisp(p);await p.selectOption('#layoutsel','cards');
 const lc=await p.evaluate(()=>({cards:document.documentElement.classList.contains('cards'),grid:getComputedStyle(document.querySelector('#t tbody')).display==='grid',cols:getComputedStyle(document.querySelector('#t tbody')).gridTemplateColumns.split(' ').length,label:!!document.querySelector('#t tbody td[data-l]'),fbtn:getComputedStyle(document.getElementById('fbtn')).display!=='none',rows:document.querySelectorAll('#t tbody tr').length===DATA.length,hash:decodeURIComponent(location.hash).includes('"ly":"cards"')}));
 ok('layout: Cards on a wide screen',lc.cards&&lc.grid&&lc.label&&lc.fbtn&&lc.rows,`${lc.cols} columns of cards`);
 ok('layout: wide cards lay out in a grid',lc.cols>=3);
 ok('layout: choice is in the view URL',lc.hash);
 await p.reload();
 ok('layout: remembered after reload',await p.evaluate(()=>document.documentElement.classList.contains('cards')&&document.getElementById('layoutsel').value==='cards'));
 await p.click('#t tbody tr:first-child td.cid');await p.waitForTimeout(250);
 ok('layout: tapping a card opens details',await p.evaluate(()=>document.getElementById('detail').classList.contains('open')));
 await p.keyboard.press('Escape');
 await openDisp(p);await p.selectOption('#layoutsel','auto');
 ok('layout: Auto on a wide screen is the table',await p.evaluate(()=>!document.documentElement.classList.contains('cards')&&getComputedStyle(document.querySelector('#t tbody tr')).display==='table-row'));
 const m2=await ctx.newPage();await m2.setViewportSize({width:390,height:800});await m2.goto(url);
 await openDisp(m2);await m2.selectOption('#layoutsel','table');
 ok('layout: Table on a narrow screen',await m2.evaluate(()=>!document.documentElement.classList.contains('cards')&&getComputedStyle(document.querySelector('#t tbody tr')).display==='table-row'&&getComputedStyle(document.getElementById('fbtn')).display==='none'));
 await openDisp(m2);await m2.selectOption('#layoutsel','auto');
 ok('layout: Auto on a narrow screen is cards again',await m2.evaluate(()=>document.documentElement.classList.contains('cards')));
 await m2.close();
 await p.evaluate(()=>localStorage.clear());await p.reload();
 // details panel
 await p.click('#t tbody tr:first-child td:not(:first-child):not(.im)');await p.waitForTimeout(250);
 ok('details panel',await p.evaluate(()=>detail.classList.contains('open')&&detail.querySelectorAll('.dtab tr').length===COLS.length));
 await p.keyboard.press('ArrowDown');ok('details steps',await p.evaluate(()=>/^2 of/.test(detail.querySelector('.dnav span').textContent)));
 if(shots)await p.screenshot({path:path.join(shots,'details.png')});
 await p.keyboard.press('Escape');ok('Esc closes panel',await p.evaluate(()=>!detail.classList.contains('open')));
 // compare
 for(const i of [1,2,3])await p.click(`#t tbody tr:nth-child(${i}) .cmpb`);
 await p.click('#cmpgo');ok('compare',await p.evaluate(()=>cmpm.classList.contains('open')&&cmpm.querySelectorAll('.ctab thead th').length===4));
 if(shots)await p.screenshot({path:path.join(shots,'compare.png')});
 await p.keyboard.press('Escape');await p.click('#cmpclr');
 // histogram
 if(ni>=0){await p.hover(`#t thead tr.h th:nth-child(${ni+1})`);await p.waitForTimeout(700);ok('histogram',await p.evaluate(()=>!!document.querySelector('.histpop')));
  if(shots)await p.screenshot({path:path.join(shots,'histogram.png')});
  const bar=await p.$('.histpop .hrow');if(bar){await bar.click();ok('histogram bar filters',await p.evaluate(()=>Object.values(filt).some(v=>typeof v==='string'&&v.includes('-'))))}}
 await p.click('#reset');await p.mouse.move(5,5);
 // choice breakdown
 const bi=await p.evaluate(()=>COLS.findIndex(c=>c.sel&&!hidden.has(c.k)));
 if(bi>=0){const hdr=`#t thead tr.h th:nth-child(${bi+1})`;const open=async()=>{await p.mouse.move(5,5);await p.waitForTimeout(500);await p.hover(hdr);await p.waitForTimeout(700)};
  await open();ok('breakdown: counts add up to the rows shown',await p.evaluate(()=>{const n=[...document.querySelectorAll('.histpop .hn')].map(e=>+e.textContent);return n.length>0&&(n.length===12||n.reduce((a,b)=>a+b,0)===window._shown.length)}));
  if(shots)await p.screenshot({path:path.join(shots,'breakdown.png')});
  const want=await p.evaluate(()=>+document.querySelector('.histpop .hn').textContent);
  await p.click('.histpop .hrow');ok('breakdown: bar filters to that value',await p.evaluate(([i,n])=>(filt[COLS[i].k]||[]).length===1&&window._shown.length===n,[bi,want]));
  await open();await p.click('.histpop .hrow');ok('breakdown: same bar clears the filter',await p.evaluate(i=>!filt[COLS[i].k]&&window._shown.length===DATA.length,bi));
  ok('breakdown: blank values can be filtered',await p.evaluate(i=>{const k=COLS[i].k,blank=(/** @type {any} */ v)=>v==null||v===''||v==='—',d=DATA.find(x=>!blank(x[k]));if(!d)return true;const old=d[k],before=DATA.filter(x=>blank(x[k])).length;d[k]=null;filt[k]=['—'];render();const r=window._shown.length===before+1;d[k]=old;delete filt[k];render();return r},bi))}
 await p.click('#reset');await p.mouse.move(5,5);
 // histogram / breakdown without hovering: ↓ on a focused header, tap on touch
 const hi=ni>=0?ni:bi;
 if(hi>=0){const hdr=`#t thead tr.h th:nth-child(${hi+1})`;const sort0=await p.evaluate(()=>JSON.stringify(sortL));
  await p.focus(hdr);await p.keyboard.press('ArrowDown');
  ok('keyboard: ↓ on a header opens its popup and focuses the first bar',await p.evaluate(()=>!!document.querySelector('.histpop[role=dialog][aria-label]')&&document.activeElement.matches('.histpop .hrow[role=button]')));
  ok('keyboard: opening the popup does not sort',await p.evaluate(s=>JSON.stringify(sortL)===s,sort0));
  await p.keyboard.press('Escape');ok('keyboard: Esc closes the popup and returns focus to the header',await p.evaluate(i=>!document.querySelector('.histpop')&&document.activeElement===h.children[i],hi));
  await p.keyboard.press('ArrowDown');await p.keyboard.press('ArrowDown');const n2=await p.evaluate(()=>document.querySelectorAll('.histpop .hrow').length);
  ok('keyboard: ↓ moves to the next bar',await p.evaluate(n=>document.activeElement===document.querySelectorAll('.histpop .hrow')[Math.min(1,n-1)],n2));
  await p.keyboard.press('ArrowUp');await p.keyboard.press('Enter');
  ok('keyboard: Enter on a bar filters and returns focus to the header',await p.evaluate(i=>!!filt[COLS[i].k]&&(typeof filt[COLS[i].k]==='string'||filt[COLS[i].k].length===1)&&!document.querySelector('.histpop')&&document.activeElement===h.children[i],hi));
  await p.click('#reset');await p.mouse.move(5,5);
  const tap=()=>p.evaluate(i=>{const th=h.children[i];th.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,pointerType:'touch'}));th.click()},hi);
  await tap();ok('touch: a tap opens the popup without sorting',await p.evaluate(s=>!!document.querySelector('.histpop .hsort')&&JSON.stringify(sortL)===s,sort0));
  await tap();ok('touch: a second tap sorts',await p.evaluate(i=>!document.querySelector('.histpop')&&sortL.length===1&&sortL[0][0]===COLS[i].k,hi));
  await p.click('#reset');await p.mouse.move(5,5)}
 // shortcuts
 await p.keyboard.press('/');ok('shortcut /',await p.evaluate(()=>document.activeElement.id==='q'));await p.keyboard.press('Escape');
 await p.keyboard.press('c');ok('shortcut c',await p.evaluate(()=>document.getElementById('colpick').open));await p.keyboard.press('Escape');
 await p.keyboard.press('?');ok('shortcut ?',await p.evaluate(()=>keys.classList.contains('open')));await p.keyboard.press('Escape');
 // column tags: spec tag shows only its columns (+ identity); user tag create/edit/apply/link/delete
 const vis=()=>p.evaluate(()=>COLS.filter(c=>!hidden.has(c.k)).map(c=>c.k).sort().join());
 await p.click('#colpick summary');
 const st1=await p.evaluate(()=>Object.keys(SPEC_TAGS).find(t=>SPEC_TAGS[t].length));
 if(st1){await p.click(`#cols button[data-t="${st1}"]`);
  ok('spec tag shows its columns',await vis()===await p.evaluate(t=>[...new Set([...ID,...SPEC_TAGS[t]])].sort().join(),st1),st1);
  await p.click(`#cols button[data-t="${st1}"]`,{modifiers:['Shift']});ok('Shift+click tag hides its columns',await p.evaluate(t=>SPEC_TAGS[t].every(k=>ID.includes(k)||hidden.has(k)),st1))}
 await p.click('#call');
 const drop=await p.evaluate(()=>COLS.find(c=>!ID.includes(c.k)).k);
 await p.fill('#tnew','Selftest');await p.press('#tnew','Enter');
 ok('new tag from shown columns',await p.evaluate(()=>!!utags.Selftest&&utags.Selftest.length===COLS.filter(c=>!hidden.has(c.k)).length&&editTag==='Selftest'));
 await p.uncheck(`#cols input[data-k="${drop}"]`);await p.click('#tdone');
 ok('edit tag columns',await p.evaluate(k=>!utags.Selftest.includes(k)&&!hidden.has(k)&&editTag===null,drop));
 await p.click('#cols button[data-t="Selftest"]');ok('user tag shows its columns',await p.evaluate(k=>hidden.has(k)||ID.includes(k),drop));
 const thref=await p.evaluate(()=>location.href);const c2=await b.newContext();const p3=await c2.newPage();await p3.goto(thref);
 ok('user tag in view link, not saved as your own (#176)',await p3.evaluate(()=>!!utags.Selftest&&JSON.parse(localStorage.getItem(CONFIG.key+'tags')||'{}').Selftest===undefined));await c2.close();
 if(shots)await p.screenshot({path:path.join(shots,'tags.png')});
 await p.click('#cols button[data-x="Selftest"]');ok('delete tag',await p.evaluate(()=>!utags.Selftest&&!document.querySelector('#cols button[data-t="Selftest"]')&&!location.hash.includes('Selftest')));
 // spec tags: edit (saved as an override, marked), hide, carried in a view link, Reset tags restores both
 if(st1){const add=await p.evaluate(t=>COLS.find(c=>!SPEC_TAGS[t].includes(c.k)&&!c.src)?.k,st1);
  await p.click(`#cols button[data-e="${st1}"]`);if(add)await p.check(`#cols input[data-k="${add}"]`);await p.click('#tdone');
  ok('edit a spec tag: saved as an override and marked',!add||await p.evaluate(([t,k])=>tagCols(t).includes(k)&&!SPEC_TAGS[t].includes(k)&&!!document.querySelector(`#cols .tagb.over button[data-t="${t}"] .tov`)&&!!document.getElementById('treset'),[st1,add]));
  await p.click(`#cols button[data-h="${st1}"]`);
  ok('hide a spec tag',await p.evaluate(t=>thide.has(t)&&!document.querySelector(`#cols button[data-t="${t}"]`)&&/1 hidden/.test(document.getElementById('treset').textContent),st1));
  const lh=await p.evaluate(()=>location.href);const c3=await b.newContext();const p4=await c3.newPage();await p4.goto(lh);
  ok('spec tag changes in view link',await p4.evaluate(([t,k])=>thide.has(t)&&(!k||tagCols(t).includes(k)),[st1,add]));await c3.close();
  await p.click('#treset');
  ok('Reset tags restores spec tags',await p.evaluate(t=>!thide.size&&!Object.keys(tover).length&&!!document.querySelector(`#cols button[data-t="${t}"]`)&&!document.getElementById('treset')&&!document.querySelector('#cols .tagb.over'),st1))}
 await p.click('#call');await p.keyboard.press('Escape');
 // multi-column sort: Shift+click adds keys; ties on the first key are ordered by the second; old single-key links load
 const ms=await p.evaluate(()=>{const a=COLS.findIndex(c=>c.sel&&!hidden.has(c.k)),b=COLS.findIndex((c,i)=>i!==a&&c.n&&!hidden.has(c.k));return [a,b]});
 if(ms[0]>=0&&ms[1]>=0){await p.click('#reset');await p.click(`#t thead tr.h th:nth-child(${ms[0]+1})`);await p.click(`#t thead tr.h th:nth-child(${ms[1]+1})`,{modifiers:['Shift']});
  ok('multi-sort: two keys, numbered',await p.evaluate(([a,b])=>sortL.length===2&&sortL[0][0]===COLS[a].k&&sortL[1][0]===COLS[b].k&&document.querySelectorAll('#t thead .arr sup').length===2,ms));
  ok('multi-sort: order',await p.evaluate(([a,b])=>{const A=COLS[a].k,B=COLS[b].k,d=sortL[1][1],r=window._shown;for(let i=1;i<r.length;i++){const x=r[i-1],y=r[i];const c=String(x[A]).localeCompare(String(y[A]))*sortL[0][1];if(c>0)return false;if(c===0&&x[B]!=null&&y[B]!=null&&(y[B]-x[B])*d<0)return false}return true},ms));
  const mh=await p.evaluate(()=>location.href);const p4=await ctx.newPage();await p4.goto(mh);ok('multi-sort: view link',await p4.evaluate(()=>sortL.length===2));
  const k1=await p.evaluate(()=>COLS.find(c=>c.n).k);await p4.goto(mh.split('#')[0]+'#view='+encodeURIComponent(JSON.stringify({s:[k1,-1]})));await p4.reload();
  ok('multi-sort: old single-key link',await p4.evaluate(k=>sortL.length===1&&sortL[0][0]===k&&sortL[0][1]===-1,k1));await p4.close();
  await p.click(`#t thead tr.h th:nth-child(${ms[1]+1})`,{modifiers:['Shift']});await p.click(`#t thead tr.h th:nth-child(${ms[1]+1})`,{modifiers:['Shift']});
  ok('multi-sort: Shift+click reverses then removes',await p.evaluate(()=>sortL.length===1));
  await p.click(`#t thead tr.h th:nth-child(${ms[1]+1})`);ok('multi-sort: plain click resets to one key',await p.evaluate(b=>sortL.length===1&&sortL[0][0]===COLS[b].k,ms[1]));
  await p.click('#reset')}
 // keyboard and ARIA
 await p.click('#reset');await p.focus('#t tbody tr:first-child');await p.keyboard.press('ArrowDown');
 ok('rows: arrow keys move focus',await p.evaluate(()=>document.activeElement===document.querySelector('#t tbody tr:nth-child(2)')&&document.activeElement.tabIndex===0));
 await p.keyboard.press('Enter');await p.waitForTimeout(250);
 ok('rows: Enter opens details, focus in panel',await p.evaluate(()=>detail.classList.contains('open')&&detail.contains(document.activeElement)&&detail.getAttribute('role')==='dialog'));
 await p.keyboard.press('ArrowDown');await p.waitForTimeout(100);ok('details: arrow steps keep focus in panel',await p.evaluate(()=>/^3 of/.test(detail.querySelector('.dnav span').textContent)&&detail.contains(document.activeElement)));
 await p.keyboard.press('Escape');await p.waitForTimeout(100);
 ok('details: Esc returns focus to the row',await p.evaluate(()=>!detail.classList.contains('open')&&document.activeElement===document.querySelector('#t tbody tr:nth-child(3)')));
 await p.keyboard.press(' ');ok('rows: Space picks for compare',await p.evaluate(()=>cmp.size===1));
 await p.keyboard.press('ArrowUp');await p.keyboard.press(' ');await p.keyboard.press('m');await p.waitForTimeout(100);
 ok('compare: modal dialog takes focus',await p.evaluate(()=>cmpm.getAttribute('aria-modal')==='true'&&cmpm.contains(document.activeElement)));
 for(let i=0;i<12;i++)await p.keyboard.press('Tab');ok('compare: Tab stays inside',await p.evaluate(()=>cmpm.contains(document.activeElement)));
 for(let i=0;i<12;i++)await p.keyboard.press('Shift+Tab');ok('compare: Shift+Tab stays inside',await p.evaluate(()=>cmpm.contains(document.activeElement)));
 await p.keyboard.press('Escape');await p.waitForTimeout(100);ok('compare: Esc returns focus',await p.evaluate(()=>!cmpm.classList.contains('open')&&document.activeElement===document.querySelector('#t tbody tr:nth-child(2)')));
 await p.click('#cmpclr');
 const si2=await p.evaluate(()=>COLS.findIndex(c=>c.n&&!hidden.has(c.k)));
 if(si2>=0){await p.focus(`#t thead tr.h th:nth-child(${si2+1})`);await p.keyboard.press('Enter');
  ok('headers: Enter sorts, aria-sort set',await p.evaluate(i=>sortL.length===1&&document.querySelector(`#t thead tr.h th:nth-child(${i+1})`).getAttribute('aria-sort')!==null&&document.querySelectorAll('#t thead [aria-sort]').length===1,si2))}
 await p.click('#reset');
 // freeze + summary toggles
 await p.selectOption('#frz','1');ok('freeze 1',await p.evaluate(()=>document.querySelectorAll('#t thead tr.h th.fz').length===1));
 await p.uncheck('#smry');ok('summary off',await p.evaluate(()=>getComputedStyle(document.querySelector('#t tfoot')).display==='none'));await p.check('#smry');await p.selectOption('#frz',String(await p.evaluate(()=>CONFIG.freeze??3)));
 // column tooltips + toolbar toggles (only if the table defines them)
 const tipOk=await p.evaluate(()=>COLS.every((c,i)=>!c.tip||document.querySelectorAll('#t thead tr.h th')[i].title.startsWith(c.tip)));ok('column tips',tipOk);
 const nt=await p.evaluate(()=>(CONFIG.toggles||[]).length);
 for(let i=0;i<nt;i++){const sel=`#toggles input[data-t="${i}"]`;await p.click('#reset');
  const before=await p.evaluate(()=>({rows:document.querySelectorAll('#t tbody tr').length,vis:COLS.filter(c=>!hidden.has(c.k)).length}));
  await p.check(sel);await p.waitForTimeout(150);
  const on=await p.evaluate(()=>({rows:document.querySelectorAll('#t tbody tr').length,vis:COLS.filter(c=>!hidden.has(c.k)).length}));
  const t=await p.evaluate(i=>{const g=CONFIG.toggles[i],n=g.tag??g.preset;return Object.assign({pn:n==null?0:new Set([...ID,...tagCols(n)]).size},g)},i);
  const changed=t.filter?on.rows>0&&on.rows<=before.rows:on.vis===t.pn;
  const href=await p.evaluate(()=>location.href);const p3=await ctx.newPage();await p3.goto(href);await p3.waitForTimeout(150);const kept=await p3.evaluate(s=>document.querySelector(s).checked,sel);await p3.close();
  await p.uncheck(sel);await p.waitForTimeout(150);const off=await p.evaluate(s=>!document.querySelector(s).checked,sel);
  ok('toggle '+t.label,changed&&kept&&off,t.filter?`${before.rows} -> ${on.rows} rows`:`${on.vis} columns`)}
 await p.click('#reset');
 // toggle counts: each filter toggle shows how many rows ticking it would give; OR group: two toggles of one group give the union
 const tc=await p.evaluate(()=>TOGGLES.filter(t=>t.filter).map(t=>[t.i,+document.querySelector(`#toggles input[data-t="${t.i}"]`).parentElement.querySelector('.tcnt').textContent.replace(/,/g,'')]));
 for(const [i,n] of tc){await p.check(`#toggles input[data-t="${i}"]`);await p.waitForTimeout(100);const got=await p.evaluate(()=>window._shown.length);await p.click('#reset');ok(`toggle count ${i} matches the rows it gives`,got===n,`${n} vs ${got}`)}
 const grp=await p.evaluate(()=>{const g=/** @type {Record<string, any[]>} */({});TOGGLES.filter(t=>t.group).forEach(t=>(g[t.group]=g[t.group]||[]).push(t.i));return Object.values(g).find(x=>x.length>1)});
 if(grp){const [a1,a2]=grp;await p.check(`#toggles input[data-t="${a1}"]`);const n1=await p.evaluate(()=>window._shown.length);await p.check(`#toggles input[data-t="${a2}"]`);
  const both=await p.evaluate(([x,y])=>{const t1=TOGGLES[x],t2=TOGGLES[y];return {n:window._shown.length,want:DATA.filter(d=>tval(t1,d)||tval(t2,d)).length,cnt:+document.querySelector(`#toggles input[data-t="${y}"]`).parentElement.querySelector('.tcnt').textContent}},[a1,a2]);
  ok('OR group: two toggles of one group show rows matching either',both.n===both.want&&both.n>n1,`${n1} -> ${both.n} (want ${both.want})`);
  const gl=await p.evaluate(()=>location.href);const c4=await b.newContext();const p5=await c4.newPage();await p5.goto(gl);
  ok('OR group in view link',await p5.evaluate(n=>window._shown.length===n&&document.querySelectorAll('#toggles input:checked').length===2,both.n));await c4.close();
  await p.click('#reset');ok('Clear filters unticks grouped toggles',await p.evaluate(()=>!tgOn.size&&!document.querySelector('#toggles input:checked')))}
 // exports
 for(const id of ['csv','json','md']){await p.click('#exp summary');const [dl]=await Promise.all([p.waitForEvent('download'),p.click('#'+id)]);ok('export '+id,!!dl.suggestedFilename(),dl.suggestedFilename())}
 // #179 / #182: a number column groups into ranges; collapsed groups are saved and carried in view links ("all" for Collapse all)
 {const nk=await p.evaluate(()=>{const c=COLS.find(c=>c.n&&!c.id&&!c.money&&new Set(DATA.map(d=>d[c.k])).size>5);return c&&c.k});if(nk){
  await p.selectOption('#grpsel',nk);const each=await p.evaluate(()=>[window._groups.length,!document.getElementById('grpbin').hidden]);
  await p.selectOption('#grpbin','5');const five=await p.evaluate(()=>window._groups.map((/** @type {any} */ g)=>g.l)),rng=five.filter((/** @type {string} */ l)=>l!=='—').length;
  await p.click('#grpall');const href=await p.evaluate(()=>location.href);
  const c7=await b.newContext();const q7=await c7.newPage();await q7.goto(href);await q7.waitForTimeout(150);
  const re=await q7.evaluate(()=>[window._groups.length,window._groups.every((/** @type {any} */ g)=>!g.open),window._shown.length,document.getElementById('count').textContent]);await c7.close();
  await p.reload();await p.waitForTimeout(150);const kept=await p.evaluate(()=>[grpK,grpBin,window._groups&&window._groups.every((/** @type {any} */ g)=>!g.open)]);
  await p.click('#grpall');await p.selectOption('#grpsel','');
  ok('group by: ranges for a number column, collapsed groups kept and in links (#179, #182)',each[1]&&rng>1&&rng<=5&&five.every((/** @type {string} */ l)=>l==='—'||l.includes(' – '))&&/"gc":"all"/.test(decodeURIComponent(href))&&re[1]&&re[2]===0&&/collapsed groups/.test(re[3])&&kept[0]===nk&&kept[1]==='5'&&kept[2],JSON.stringify({each,five,re,kept}))}}
 // #180: the summary cell's select switches its figure (sum, median, …), kept per table and in links; with Group by on, group headings show it too
 {const nk=await p.evaluate(()=>{const c=COLS.find(c=>c.n&&!c.id&&!c.money&&!hidden.has(c.k));return c&&c.k});if(nk){const sel=`#t tfoot select.agg[data-k="${nk}"]`;
  await p.selectOption(sel,'sum');const r1=await p.evaluate(k=>{const c=COLBY[k];const want=fmtNum(c,DATA.reduce((a,d)=>a+(typeof d[k]==='number'?d[k]:0),0));return [want,document.querySelector(`#t tfoot select.agg[data-k="${k}"]`).closest('td').textContent]},nk);
  const g=await p.evaluate(()=>COLS.find(c=>c.sel&&!hidden.has(c.k)).k);await p.selectOption('#grpsel',g);const head=await p.evaluate(()=>document.querySelector('#t tbody tr.grp').textContent);
  const href=await p.evaluate(()=>location.href);await p.selectOption('#grpsel','');await p.selectOption(sel,'avg');
  ok('summary: sum figure, group headings, view link (#180)',r1[1].includes(r1[0])&&/ sum /.test(head)&&/"ag":\{/.test(decodeURIComponent(href)),JSON.stringify({r1,head:head.slice(0,90)}))}}
 // #181: better:"low" reverses the heat scale and makes Compare mark the lowest value
 {const r=await p.evaluate(()=>{const c=COLS.find(c=>c.n&&!c.id&&!c.money&&new Set(DATA.map(d=>d[c.k]).filter(v=>typeof v==='number')).size>1);const a=DATA.find(d=>typeof d[c.k]==='number'),two=[a,DATA.find(d=>typeof d[c.k]==='number'&&d[c.k]!==a[c.k])];const ks=two.map(rowKey);ks.forEach(k=>cmp.add(k));c.better='low';drawCmp();
   const lo=Math.min(...two.map(d=>d[c.k]));const row=[...document.querySelectorAll('#cmpm .ctab tbody tr')].find(tr=>tr.querySelector('th').textContent===c.l);
   const hiTxt=row&&row.querySelector('td.hi')?row.querySelector('td.hi').textContent:'';const h=heatOf({heat:10,better:'low'},9)===heat(0.1);
   delete c.better;cmp.clear();markRows();return {hiTxt,lo:fmtVal(c,{[c.k]:lo}),h}});
  ok('better: low marks the lowest in Compare and reverses heat (#181)',r.h&&r.hiTxt.startsWith(String(r.lo).replace(/<[^>]+>/g,'')),JSON.stringify(r))}
 // #178: number filters read negative ranges, and text that is no number filter is marked instead of quietly matching
 {const ti=await p.evaluate(()=>COLS.findIndex(c=>c.k==='temp'));if(ti>=0){const sel=`#t thead tr.f th:nth-child(${ti+1}) input`;const res=/** @type {Record<string,any>} */ ({});
  for(const e of ['-200--100','-200..-100','..-150','>-70','-100-0','abc']){await p.fill(sel,e);await p.waitForTimeout(250);res[e]=await p.evaluate(s=>[window._shown.length,document.querySelector(s).classList.contains('bad'),document.getElementById('chips').textContent.includes('not a number filter')],sel)}
  await p.fill(sel,'');await p.waitForTimeout(250);
  const exp=/** @type {Record<string,number>} */ ({'-200--100':4,'-200..-100':4,'..-150':3,'>-70':4,'-100-0':1});
  ok('number filters: negative ranges and unreadable text (#178)',Object.entries(exp).every(([e,n])=>res[e][0]===n&&!res[e][1])&&res.abc[0]===9&&res.abc[1]&&res.abc[2],JSON.stringify(res))}}
 // #177: a text cell that starts with = + - @ is written with a leading ' so a spreadsheet does not run it; numbers keep their minus sign
 {const k0=await p.evaluate(()=>{const c=COLS.find(c=>!c.n&&!c.src&&!c.img&&!c.list&&c.k!==STATUS&&!ID.includes(c.k)&&!hidden.has(c.k));const d=window._shown[0];window._csvX=[d,c.k,d[c.k]];d[c.k]='=HYPERLINK("http://x.invalid","y")';render();return c.l});
  await p.click('#exp summary');const [dl]=await Promise.all([p.waitForEvent('download'),p.click('#csv')]);const txt=require('fs').readFileSync(/** @type {string} */ (await dl.path()),'utf8');
  await p.evaluate(()=>{const [d,k,v]=window._csvX;d[k]=v;render()});
  ok('CSV export: formula-like text gets a leading quote',txt.includes(`"'=HYPERLINK(""http://x.invalid"",""y"")"`)&&!/,=HYPERLINK/.test(txt),k0)}
 // artifact viewer: Export saves through claude.use("downloads"), and falls back to a download link when the capability is unavailable
 {const url=p.url().split('#')[0].split('?')[0];
  const v=await ctx.newPage();await v.addInitScript(()=>{const w=/** @type {any} */(window);w.__saved=[];w.claude={use:(/** @type {string} */ n)=>Promise.resolve(n==='downloads'?{save:async(/** @type {any} */ o)=>{w.__saved.push({f:o.filename,blob:o.data instanceof Blob,size:o.data.size})}}:null)}});
  let linkDl=false;v.on('download',()=>{linkDl=true});await v.goto(url);await v.waitForTimeout(100);
  for(const id of ['csv','json','md']){await v.click('#exp summary');await v.click('#'+id)}await v.waitForTimeout(300);
  const sv=await v.evaluate(()=>/** @type {any} */(window).__saved);
  ok('artifact viewer: export saves through downloads',sv.length===3&&sv.every((/** @type {any} */ x)=>x.blob&&x.size>0)&&/\.csv$/.test(sv[0].f)&&/\.json$/.test(sv[1].f)&&/\.md$/.test(sv[2].f)&&!linkDl,JSON.stringify(sv));await v.close();
  const v2=await ctx.newPage();await v2.addInitScript(()=>{/** @type {any} */(window).claude={use:()=>Promise.resolve(null)}});await v2.goto(url);await v2.waitForTimeout(100);
  await v2.click('#exp summary');const [d2]=await Promise.all([v2.waitForEvent('download'),v2.click('#csv')]);ok('artifact viewer without downloads: export falls back to a download',/\.csv$/.test(d2.suggestedFilename()));await v2.close()}
 // stars (#160): ☆ on a row or * on a focused row builds a shortlist; Starred only filters to it; kept on reload, carried in view links, exported as a Starred column
 {const u=p.url().split('#')[0].split('?')[0];const sp=await ctx.newPage();await sp.goto(u);await sp.evaluate(()=>localStorage.removeItem(CONFIG.key+'stars'));await sp.reload();
  await sp.click('#t tbody tr:nth-child(2) .star');await sp.focus('#t tbody tr:nth-child(3)');await sp.keyboard.press('*');
  const a=await sp.evaluate(()=>({n:stars.size,det:document.getElementById('detail').classList.contains('open'),box:!document.getElementById('starlbl').hidden,pressed:document.querySelectorAll('#t tbody .star[aria-pressed="true"]').length}));
  await sp.check('#staron');const only=await sp.evaluate(()=>window._shown.length);const href=await sp.evaluate(()=>location.href);
  const c5=await b.newContext();const sl=await c5.newPage();await sl.goto(href);const link=await sl.evaluate(()=>[stars.size,window._shown.length]);await c5.close();
  await sp.reload();const kept=await sp.evaluate(()=>stars.size);
  await sp.click('#exp summary');const [dl]=await Promise.all([sp.waitForEvent('download'),sp.click('#csv')]);const head=require('fs').readFileSync(/** @type {string} */ (await dl.path()),'utf8').split('\n')[0];
  ok('stars: shortlist by click and *, Starred only, reload, view link, export',a.n===2&&!a.det&&a.box&&a.pressed===2&&only===2&&link[0]===2&&link[1]===2&&kept===2&&/^\uFEFF?Starred,/.test(head),JSON.stringify({a,only,link,kept,head:head.slice(0,30)}));
  // #176: a link's stars show for its view only; your own shortlist changes only when you star a row
  {const c6=await b.newContext();const s6=await c6.newPage();await s6.goto(href);const shown=await s6.evaluate(()=>stars.size);
   await s6.uncheck('#staron');await s6.evaluate(()=>{const k=DATA.map(rowKey).find(k=>!stars.has(k));toggleStar(k)});const after=await s6.evaluate(()=>[stars.size,JSON.parse(localStorage.getItem(CONFIG.key+'stars')||'[]').length]);
   await s6.goto(u);await s6.waitForTimeout(100);const plain=await s6.evaluate(()=>stars.size);await c6.close();
   ok('stars: a link\'s stars are not saved as your own (#176)',shown===2&&after[1]===1&&plain===1,JSON.stringify({shown,after,plain}))}
  await sp.evaluate(()=>localStorage.removeItem(CONFIG.key+'stars'));await sp.close()}
 // screen readers: the table is named by the page title, the search box has a label, and a polite live region announces the row count after a change
 {const u=p.url().split('#')[0].split('?')[0];const sr=await ctx.newPage();await sr.goto(u);await sr.waitForTimeout(100);
  const a=await sr.evaluate(()=>{const t=document.getElementById('t'),l=document.getElementById(t.getAttribute('aria-labelledby')||'');const lv=document.getElementById('live');
   return {name:l&&l.textContent.trim(),q:document.getElementById('q').getAttribute('aria-label'),live:lv&&lv.getAttribute('aria-live')==='polite'&&lv.getAttribute('role')==='status',quiet:lv&&lv.textContent===''}});
  await sr.fill('#q','zzzz-no-match');await sr.waitForTimeout(900);const said=await sr.evaluate(()=>document.getElementById('live').textContent);
  ok('screen readers: table name, search label, live row count',!!a.name&&!!a.q&&a.live&&a.quiet&&/Showing 0 of/.test(said),JSON.stringify(a)+' '+said);await sr.close()}
 // storage blocked (sandboxed frame, browser policy): the page still shows its rows, keeps settings for the visit and says so in Views
 {const u=p.url().split('#')[0].split('?')[0];const nb=await ctx.newPage();const nbErr=/** @type {string[]} */([]);nb.on('pageerror',e=>nbErr.push(e.message));
  await nb.addInitScript(()=>{Object.defineProperty(window,'localStorage',{get(){throw new DOMException('blocked','SecurityError')}})});await nb.goto(u);await nb.waitForTimeout(150);
  const r=await nb.evaluate(()=>({rows:document.querySelectorAll('#t tbody tr').length,note:!(/** @type {any} */(document.getElementById('vnostore'))).hidden}));
  await nb.click('#t thead tr.h th[tabindex="0"] >> nth=1');const sorted=await nb.evaluate(()=>sortL.length===1);
  ok('storage blocked: rows show, sorting works, Views says settings are not kept',r.rows>0&&r.note&&sorted&&!nbErr.length,JSON.stringify(r)+' '+nbErr.join(' | '));await nb.close()}
 // #175: a stored setting that is not valid JSON, or a view link with fields of the wrong type, falls back to the default instead of blanking the page
 {const u=p.url().split('#')[0].split('?')[0];const bad=/** @type {[string,string|null,string][]} */([['hidden','{bad',''],['order','{bad',''],['views','{"x":1}',''],['freeze','"x"',''],
   [null,null,'#view='+encodeURIComponent(JSON.stringify({f:{name:{a:1},dia:[1],type:"Terrestrial"}}))],[null,null,'#view='+encodeURIComponent(JSON.stringify({h:'x',s:7,o:{},g:3,c:'x',st:{}}))],[null,null,'#view=%7B%22q%22%3A']]);
  const res=[];for(const [k,v,hash] of bad){const c=await b.newContext();const q=await c.newPage();const er=/** @type {string[]} */([]);q.on('pageerror',e=>er.push(e.message));await q.goto(u);
   if(k)await q.evaluate(([k,v])=>localStorage.setItem(CONFIG.key+k,/** @type {string} */ (v)),[k,v]);await q.goto(u+hash);if(hash)await q.reload();await q.waitForTimeout(150);
   const n=await q.evaluate(()=>document.querySelectorAll('#t tbody tr[data-k]').length);res.push([k||hash.slice(0,30),n,er[0]||'']);await c.close()}
  ok('bad stored settings and malformed view links still show the rows',res.every(r=>r[1]>0&&!r[2]),JSON.stringify(res.filter(r=>!(r[1]>0&&!r[2]))))}
 if(shots)await p.screenshot({path:path.join(shots,'table.png')});
 // accessibility audit (axe-core, WCAG 2 A/AA) in light and dark: details panel, compare, columns picker
 let axeSrc=null;try{axeSrc=require('fs').readFileSync(require.resolve('axe-core/axe.min.js',{paths:[process.cwd(),__dirname]}),'utf8')}catch(e){}
 if(!axeSrc)console.log('SKIP accessibility audit (npm i -D axe-core)');
 else{const audit=async(/** @type {string} */ name)=>{await p.addScriptTag({content:axeSrc});const v=await p.evaluate(async()=>(await axe.run(document,{runOnly:['wcag2a','wcag2aa']})).violations.map((/** @type {any} */ x)=>`${x.id} (${x.nodes.length}): ${x.nodes[0].target.join(' ')}`));ok('accessibility '+name,v.length===0,v.slice(0,3).join(' | '))};
  for(const scheme of /** @type {('light'|'dark')[]} */(['light','dark'])){await p.emulateMedia({colorScheme:scheme});
   await p.click('#t tbody tr:first-child td:not(:first-child):not(.im)');await p.waitForTimeout(250);await audit(scheme+': table + details');await p.keyboard.press('Escape');
   for(const i of [1,2])await p.click(`#t tbody tr:nth-child(${i}) .cmpb`);await p.click('#cmpgo');await audit(scheme+': compare');await p.keyboard.press('Escape');await p.click('#cmpclr');
   await p.click('#colpick summary');await audit(scheme+': columns');
   // an active column tag tints its button: its column count must stay readable
   const hid0=await p.evaluate(()=>[...hidden]);if(await p.$('#cols button[data-t]')){await p.click('#cols button[data-t]');await audit(scheme+': columns with a tag shown');await p.evaluate(h0=>{hidden=new Set(h0);applyCols();drawCols()},hid0)}
   await p.keyboard.press('Escape');
   const hc=await p.evaluate(()=>COLS.findIndex(c=>(c.n||c.sel)&&!hidden.has(c.k)));if(hc>=0){await p.focus(`#t thead tr.h th:nth-child(${hc+1})`);await p.keyboard.press('ArrowDown');await audit(scheme+': histogram');await p.keyboard.press('Escape')}}
  // a theme forced against the system setting uses the data-theme rules, not the media query: audit those too
  for(const [sys,th] of /** @type {['light'|'dark','light'|'dark'][]} */([['light','dark'],['dark','light']])){await p.emulateMedia({colorScheme:sys});await p.evaluate(t=>setTheme(t),th);
   const bg=await p.evaluate(()=>getComputedStyle(document.body).backgroundColor);
   ok(`forced ${th} on a ${sys} system: the page really is ${th}`,bg===(th==='dark'?'rgb(20, 20, 24)':'rgb(247, 247, 248)'),bg);
   const name=`forced ${th} on ${sys}`;
   await p.click('#t tbody tr:first-child td:not(:first-child):not(.im)');await p.waitForTimeout(250);await audit(name+': table + details');await p.keyboard.press('Escape');
   for(const i of [1,2])await p.click(`#t tbody tr:nth-child(${i}) .cmpb`);await p.click('#cmpgo');await audit(name+': compare');await p.keyboard.press('Escape');await p.click('#cmpclr');
   await p.click('#colpick summary');await audit(name+': columns');await p.keyboard.press('Escape');
   await p.evaluate(()=>{document.getElementById('disp').open=true});await audit(name+': display menu');await p.evaluate(()=>{document.getElementById('disp').open=false})}
  await p.evaluate(()=>setTheme('auto'));
  // source-disagreement cells (purple, ≠) over every heat tint: give the first rows one value in each heat band plus a disagreement, audit, restore
  const hk=await p.evaluate(()=>{const c=COLS.find(c=>c.heat&&!hidden.has(c.k));if(!c)return null;const rows=window._shown.slice(0,5);
   window._heatDis={k:c.k,saved:rows.map((/** @type {any} */ d)=>[d,d[c.k],d.dis,d.disShown])};
   rows.forEach((/** @type {any} */ d,/** @type {number} */ i)=>{const v=+(c.heat*[0.15,0.4,0.57,0.72,0.9][i]).toFixed(2);d[c.k]=v;d.dis=Object.assign({},d.dis,{[c.k]:[{s:'Selftest A',v},{s:'Selftest B',v:v+1}]})});render();return c.k});
  if(hk)for(const scheme of /** @type {('light'|'dark')[]} */(['light','dark'])){await p.emulateMedia({colorScheme:scheme});await audit(scheme+': disagreement cells over heat tints')}
  if(hk)await p.evaluate(()=>{const {k,saved}=window._heatDis;saved.forEach((/** @type {any[]} */ [d,v,dis,ds])=>{d[k]=v;if(dis===undefined)delete d.dis;else d.dis=dis;if(ds===undefined)delete d.disShown;else d.disShown=ds});render()});}
 await p.emulateMedia({colorScheme:null});
 ok('no console errors',errs.length===0,errs.slice(0,3).join(' | '));
 await b.close();console.log(fails?`${fails} FAILED`:'ALL PASSED');process.exit(fails?1:0)})();
