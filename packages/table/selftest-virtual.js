#!/usr/bin/env node
/// <reference types="node" />
// Self-test for virtualized rows: builds a 20,000-row table from template.html and checks that only the rows in view are in the DOM.
// Usage: node selftest-virtual.js [screenshot.png]   (needs Playwright, like selftest.js)
const path=require('path'),fs=require('fs'),os=require('os'),cp=require('child_process');
// Page-side globals used inside page.evaluate callbacks (serialized, run in the browser); declared only so the type checker knows them.
/** @type {any} */ var document;
/** @type {any} */ var window;
/** @type {any} */ var BYKEY;
/** @type {any} */ var COLS;
/** @type {any} */ var CONFIG;
/** @type {any} */ var DATA;
/** @type {any} */ var buildSummary;
/** @type {any} */ var VGAP;
/** @type {any} */ var _ev;
/** @type {any} */ var cmp;
/** @type {any} */ var detKey;
/** @type {any} */ var hidden;
/** @type {any} */ var render;
/** @type {any} */ var rowEl;
/** @type {any} */ var rowH;
/** @type {any} */ var rowKey;
/** @type {any} */ var sortL;
/** @type {any} */ var step;
/** @type {any} */ var tb;
/** @type {any} */ var vC;
/** @type {any} */ var vCards;
/** @type {any} */ var virtNow;
const pw=require('playwright');
const N=20000,dir=fs.mkdtempSync(path.join(os.tmpdir(),'hdt-virtual-'));
const cats=['Alpha','Beta','Gamma','Delta','Epsilon','Zeta','Eta','Theta','Iota','Kappa'];
const rows=[];for(let i=1;i<=N;i++)rows.push({name:'Item '+String(i).padStart(5,'0'),cat:cats[i%10],n1:(i*7919)%100000,n2:((i*31)%1000)/10,txt:'Long free text for row '+i+' that would wrap in a normal table '+'x'.repeat(i%40),status:i%3?'Single source':'Verified',note:'n'+i,src:[]});
const spec={title:'Large table',subtitle:'{count} generated rows',notes:'',config:{key:'large',idCols:['name'],fileName:'large',freeze:1,compareMax:4,rowNoun:'rows',status:{col:'status',colors:[['^Verified','#2f9e44'],['.','#868e96']]}},
 cols:[{k:'name',l:'Name'},{k:'cat',l:'Category',sel:1},{k:'status',l:'Data Status',sel:1},{k:'n1',l:'Count',n:1,int:1},{k:'n2',l:'Score',n:1,heat:100},{k:'txt',l:'Text',wide:1}],meta:{asOf:'2026-01-01',sources:{}}};
fs.writeFileSync(path.join(dir,'spec.json'),JSON.stringify(spec));fs.writeFileSync(path.join(dir,'data.json'),JSON.stringify(rows));
const out=path.join(dir,'large.html');
cp.execFileSync(process.execPath,[path.join(__dirname,'build.js'),path.join(dir,'spec.json'),path.join(dir,'data.json'),out],{stdio:'inherit'});
let fails=0;const ok=(/** @type {string} */ name,/** @type {any} */ cond,info='')=>{console.log((cond?'PASS ':'FAIL ')+name+(info?'  ('+info+')':''));if(!cond)fails++};
// HDT_BROWSER picks the engine (chromium, firefox, webkit). Only Chromium can make a PDF; the others just fire the print events.
const ENGINE=/** @type {'chromium'|'firefox'|'webkit'} */ (process.env.HDT_BROWSER||'chromium');
const toPdf=async(/** @type {import('playwright').Page} */ p,/** @type {any} */ o)=>{if(ENGINE==='chromium')return p.pdf(o);await p.evaluate(()=>{dispatchEvent(new Event('beforeprint'));dispatchEvent(new Event('afterprint'))});return null};
(async()=>{const b=await pw[ENGINE].launch();const ctx=await b.newContext({viewport:{width:1400,height:850}});const p=await ctx.newPage();
 const errs=/** @type {string[]} */ ([]);p.on('pageerror',(/** @type {Error} */ e)=>errs.push(e.message));p.on('console',(/** @type {import('playwright').ConsoleMessage} */ m)=>{if(m.type()==='error')errs.push(m.text())});
 const t0=Date.now();await p.goto('file://'+out);await p.evaluate(()=>localStorage.clear());await p.reload();const load=Date.now()-t0;
 const dom=()=>p.evaluate(()=>({rows:document.querySelectorAll('#t tbody tr[data-k]').length,first:(document.querySelector('#t tbody tr[data-k]')||{}).dataset?.k,last:[...document.querySelectorAll('#t tbody tr[data-k]')].pop()?.dataset.k,virt:document.getElementById('t').classList.contains('virt'),h:document.querySelector('.wrap').scrollHeight,rowH:rowH,view:document.querySelector('.wrap').clientHeight}));
 const scrollTo=async (/** @type {any} */ f)=>{await p.evaluate(f);await p.waitForTimeout(200)};
 const d0=await dom();
 ok('virtual mode on above 3000 rows',d0.virt);
 ok('chip bar is hidden with no quick filters and no active filters',await p.evaluate(()=>document.getElementById('chipbar').hidden));
 ok('only the rows in view are in the DOM',d0.rows>10&&d0.rows<200,`${d0.rows} of ${N}`);
 ok('page loads in a sensible time',load<8000,`${load} ms`);
 ok('count shows every row',await p.evaluate((/** @type {any} */ n)=>document.getElementById('count').textContent.includes(String(n)),N));
 ok('scroll height covers all rows',d0.h>N*d0.rowH&&d0.h<N*d0.rowH+400,`${d0.h} px for ${N} x ${d0.rowH}`);
 ok('rows all have the fixed height',await p.evaluate(()=>[...document.querySelectorAll('#t tbody tr[data-k]')].every(r=>Math.abs(r.getBoundingClientRect().height-rowH)<=0.6)));
 // typing in the search box: waits for a pause on a big table, Enter applies at once, and a re-filter or re-sort stays fast
 {const t=await p.evaluate(()=>{const q=/** @type {any} */(document.getElementById('q'));const T=(/** @type {() => void} */ f)=>{const s=performance.now();f();return performance.now()-s};
   q.value='item 1';q.dispatchEvent(new Event('input'));const waited=document.getElementById('count').textContent.includes('of');const before=window._shown.length;
   const enter=T(()=>q.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter'})));const after=window._shown.length;
   const again=T(()=>{q.value='item 12';render()});q.value='';const clear=T(()=>render());return {waited,before,after,enter,again,clear}});
  ok('search waits for a pause on a big table, Enter filters at once',t.before===N&&t.after<N,JSON.stringify(t));
  ok('20,000 rows re-filter and re-sort quickly',t.again<1500&&t.clear<1500,`search ${t.again.toFixed(0)} ms, clear ${t.clear.toFixed(0)} ms`)}
 // scroll to the middle
 await scrollTo(()=>{document.querySelector('.wrap').scrollTop=10000*rowH});
 const d1=await dom();
 const mid=await p.evaluate(()=>{const w=document.querySelector('.wrap'),wb=w.getBoundingClientRect(),hh=document.querySelector('#t thead').offsetHeight;const tr=[...document.querySelectorAll('#t tbody tr[data-k]')].find(r=>{const b=r.getBoundingClientRect();return b.top>=wb.top+hh-1&&b.top<wb.bottom});return tr&&tr.dataset.k});
 if(process.argv[2])await p.screenshot({path:process.argv[2]});  // optional: node selftest-virtual.js out.png
 ok('scrolling swaps in the rows for that position',d1.rows<200&&/^Item 100\d\d$/.test(mid||''),`${mid}`);
 ok('rows stay aligned after a long scroll',await p.evaluate(()=>{const tr=document.querySelector('#t tbody tr[data-k]');const i=window._shown.findIndex((/** @type {any} */ d)=>rowKey(d)===tr.dataset.k);const sp=document.querySelector('#t tbody tr.vsp');return Math.abs((sp?sp.getBoundingClientRect().height:0)-i*rowH)<1}));
 ok('frozen column applies to new rows',await p.evaluate(()=>[...document.querySelectorAll('#t tbody tr[data-k]')].every(r=>r.children[0].classList.contains('fz'))));
 // end of the table
 await scrollTo(()=>{const w=document.querySelector('.wrap');w.scrollTop=w.scrollHeight});
 ok('last row reachable',(await dom()).last==='Item 20000');
 // compare survives scrolling away
 await scrollTo(()=>{document.querySelector('.wrap').scrollTop=0});
 await p.check('#t tbody tr[data-k]:first-of-type .cmpb');
 await scrollTo(()=>{document.querySelector('.wrap').scrollTop=5000*rowH});
 await scrollTo(()=>{document.querySelector('.wrap').scrollTop=0});
 ok('compare pick survives scrolling away and back',await p.evaluate(()=>document.querySelector('#t tbody tr[data-k]').querySelector('.cmpb').checked&&cmp.size===1));
 await p.click('#cmpclr');
 // hidden column applies to rows painted later
 await p.evaluate(()=>{hidden.add('cat');render()});await scrollTo(()=>{document.querySelector('.wrap').scrollTop=3000*rowH});
 ok('hidden column stays hidden in new rows, spacers intact',await p.evaluate(()=>[...document.querySelectorAll('#t tbody tr[data-k]')].every(r=>r.children[1].classList.contains('hide'))&&!document.querySelector('#t tbody tr.vsp td').classList.contains('hide')));
 await scrollTo(()=>{hidden.delete('cat');render();document.querySelector('.wrap').scrollTop=0});
 // keyboard: End and Home
 await p.focus('#t tbody tr[data-k]');await p.keyboard.press('End');await p.waitForTimeout(200);
 ok('End moves focus to the last row',await p.evaluate(()=>document.activeElement.dataset&&document.activeElement.dataset.k==='Item 20000'));
 await p.keyboard.press('ArrowUp');await p.waitForTimeout(100);
 ok('ArrowUp moves focus up one row',await p.evaluate(()=>document.activeElement.dataset&&document.activeElement.dataset.k==='Item 19999'));
 await p.keyboard.press('Home');await p.waitForTimeout(200);
 ok('Home moves focus to the first row',await p.evaluate(()=>document.activeElement.dataset&&document.activeElement.dataset.k==='Item 00001'));
 for(let i=0;i<60;i++)await p.keyboard.press('ArrowDown');
 const ak=()=>p.evaluate(()=>document.activeElement.dataset&&document.activeElement.dataset.k||document.activeElement.tagName);const a1=await ak();ok('ArrowDown crosses the window edge',a1==='Item 00061',a1);
 // details panel stepping across the window
 await p.keyboard.press('Enter');await p.waitForTimeout(250);
 for(let i=0;i<50;i++)await p.evaluate(()=>step(1));await p.waitForTimeout(200);
 const dk=await p.evaluate(()=>detKey+' open='+document.querySelector('#detail').classList.contains('open')+' rendered='+!!rowEl('Item 00111'));ok('details Next steps beyond the painted rows',dk==='Item 00111 open=true rendered=true',dk);
 await p.keyboard.press('Escape');await p.waitForTimeout(200);
 ok('closing details returns focus to that row',await p.evaluate(()=>document.activeElement.dataset&&document.activeElement.dataset.k==='Item 00111'));
 // sort by a number column
 await scrollTo(()=>{document.querySelector('.wrap').scrollTop=0});
 await p.click('#t thead tr.h th:nth-child(4)');await p.waitForTimeout(250);
 ok('sort works in virtual mode',await p.evaluate(()=>{const f=document.querySelector('#t tbody tr[data-k]');const d=BYKEY.get(f.dataset.k);return d.n1===(sortL[0][1]>0?Math.min:Math.max)(...DATA.map((/** @type {any} */ x)=>x.n1))}));
 // cards mode is virtualized too (the window scrolls, not the table box)
 await p.click('#reset');await scrollTo(()=>{window.scrollTo(0,0)});
 await p.evaluate(()=>{document.getElementById('disp').open=true});await p.selectOption('#layoutsel','cards');await p.waitForTimeout(500);
 const cd=await p.evaluate(()=>({virt:virtNow&&vCards,rows:document.querySelectorAll('#t tbody tr[data-k]').length,C:vC,rowH:rowH,tbH:tb.getBoundingClientRect().height,same:[...document.querySelectorAll('#t tbody tr[data-k]')].every(r=>Math.abs(r.getBoundingClientRect().height-(rowH-VGAP))<=0.6)}));
 ok('cards: only the visible cards are in the DOM',cd.virt&&cd.rows>10&&cd.rows<500&&cd.C>=3,`${cd.rows} cards, ${cd.C} per row`);
 ok('cards: all cards have one height',cd.same,`${cd.rowH-8} px`);
 ok('cards: scroll length covers every card',Math.abs(cd.tbH-(Math.ceil(N/cd.C)*cd.rowH-8))<3,`${Math.round(cd.tbH)} px`);
 await scrollTo(()=>{window.scrollTo(0,tb.getBoundingClientRect().top+scrollY+1500*rowH)});
 const cm=await p.evaluate(()=>{const i=1500*vC,k=rowKey(window._shown[i]),el=tb.querySelector(`tr[data-k="${CSS.escape(k)}"]`);const r=el&&el.getBoundingClientRect();return {has:!!el,top:r&&r.top,n:document.querySelectorAll('#t tbody tr[data-k]').length}});
 ok('cards: scrolling swaps in the cards for that position',cm.has&&cm.top>=-5&&cm.top<850&&cm.n<500,`card at ${Math.round(cm.top)} px, ${cm.n} in the DOM`);
 ok('cards: cards painted by scrolling have labels and a title',await p.evaluate(()=>[...document.querySelectorAll('#t tbody tr[data-k]')].every(r=>r.querySelector('td.cid')&&[...r.children].every(td=>td.dataset.l))));
 if(process.argv[3])await p.screenshot({path:process.argv[3]});
 await p.focus('#t tbody tr[data-k]');await p.keyboard.press('End');await p.waitForTimeout(300);
 ok('cards: End focuses the last card',await p.evaluate(()=>document.activeElement.dataset&&document.activeElement.dataset.k==='Item 20000'));
 await p.keyboard.press('Home');await p.waitForTimeout(300);
 ok('cards: Home focuses the first card',await p.evaluate(()=>document.activeElement.dataset&&document.activeElement.dataset.k==='Item 00001'));
 for(let i=0;i<40;i++)await p.keyboard.press('ArrowDown');
 ok('cards: ArrowDown walks across the window edge',await p.evaluate(()=>document.activeElement.dataset&&document.activeElement.dataset.k==='Item 00041'));
 await p.click('#t tbody tr[data-k="Item 00041"] td.cid');await p.waitForTimeout(250);
 ok('cards: tapping a card opens details',await p.evaluate(()=>detKey==='Item 00041'&&document.getElementById('detail').classList.contains('open')));
 await p.keyboard.press('Escape');
 await p.evaluate(()=>{document.getElementById('disp').open=true});await p.selectOption('#layoutsel','auto');await p.waitForTimeout(400);
 ok('cards: Auto goes back to a virtual table',await p.evaluate(()=>virtNow&&!vCards&&document.getElementById('t').classList.contains('virt')&&!document.documentElement.classList.contains('cards')));
 // filtering below the threshold drops back to a plain table
 await p.click('#reset');await p.waitForTimeout(100);
 await p.evaluate(()=>{const i=COLS.findIndex((/** @type {any} */ c)=>c.k==='n1');const inp=document.querySelector(`#t thead tr.f th:nth-child(${i+1}) input`);inp.value='<2000';inp.dispatchEvent(new Event('input',{bubbles:true}))});await p.waitForTimeout(250);
 const d2=await dom();const cnt=await p.evaluate(()=>window._shown.length);
 ok('few matching rows: plain table again',!d2.virt&&d2.rows===cnt&&cnt>0&&cnt<3000,`${cnt} rows`);
 // printing a virtual table: every row is painted for the print, then the window comes back
 await p.evaluate(()=>{CONFIG.virtualAbove=100;window._ev=[];addEventListener('beforeprint',()=>_ev.push(['before',document.querySelectorAll('#t tbody tr[data-k]').length]));addEventListener('afterprint',()=>_ev.push(['after',document.querySelectorAll('#t tbody tr[data-k]').length]));render()});
 const nVirt=await p.evaluate(()=>({n:window._shown.length,virt:virtNow,rows:document.querySelectorAll('#t tbody tr[data-k]').length}));
 ok('print setup: a virtual table with a few hundred rows',nVirt.virt&&nVirt.rows<100&&nVirt.n>200,`${nVirt.rows} of ${nVirt.n} in the DOM`);
 const pdf=await toPdf(p,{preferCSSPageSize:true});
 const ev=await p.evaluate(()=>_ev);
 ok('print: every row is in the page while printing',ev[0]&&ev[0][0]==='before'&&ev[0][1]===nVirt.n,JSON.stringify(ev));
 ok('print: the row window is restored afterwards',ev[1]&&ev[1][0]==='after'&&ev[1][1]<100&&await p.evaluate(()=>virtNow));
 if(pdf)ok('print: a PDF of all the rows was produced',pdf.length>20000,`${pdf.length} bytes`);
 // #173: the summary row and the histograms must not spread a quarter of a million values into Math.min/max (stack overflow)
 const big=await p.evaluate(()=>{try{const R=Array.from({length:250000},(_,i)=>({...DATA[i%DATA.length],n1:i}));buildSummary(R);const t=document.querySelector('#t tfoot').textContent;render();return {ok:true,t}}catch(e){return {ok:false,t:String(e)}}});
 ok('summary row over 250,000 rows (no stack overflow)',big.ok&&/249,999/.test(big.t),big.t.slice(0,80));
 ok('no console errors',errs.length===0,errs.slice(0,2).join(' | '));
 await b.close();fs.rmSync(dir,{recursive:true,force:true});
 console.log(fails?`${fails} FAILED`:'ALL PASSED');process.exit(fails?1:0)})().catch(e=>{console.error(e);process.exit(1)});
