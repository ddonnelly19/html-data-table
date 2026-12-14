#!/usr/bin/env node
// Smoke test for the second example (examples/orders: 5,000 synthetic orders with money, ISO dates, many categories).
// Usage: node selftest-orders.js [screenshot.png]   (run `npm run example:orders` first; needs Playwright and axe-core)
const path=require('path'),fs=require('fs');
const pw=require('playwright');
const file=path.join(__dirname,'..','..','examples','orders','orders.html');
if(!fs.existsSync(file)){console.error('Build it first: npm run example:orders');process.exit(2)}
let fails=0;
/** @param {string} name @param {any} cond @param {string} [info] */
const ok=(name,cond,info='')=>{console.log((cond?'PASS ':'FAIL ')+name+(info?'  ('+info+')':''));if(!cond)fails++};
// HDT_BROWSER picks the engine (chromium, firefox, webkit). Only Chromium can make a PDF; the others just fire the print events.
const ENGINE=/** @type {'chromium'} */ (process.env.HDT_BROWSER||'chromium');
/** @param {import('playwright').Page} p @param {any} o */
const toPdf=async(p,o)=>{if(ENGINE==='chromium')return p.pdf(o);await p.evaluate(()=>{dispatchEvent(new Event('beforeprint'));dispatchEvent(new Event('afterprint'))});return null};
(async()=>{const b=await pw[ENGINE].launch();const ctx=await b.newContext({viewport:{width:1500,height:800}});const p=await ctx.newPage();
 /** @type {string[]} */
 const errs=[];p.on('pageerror',e=>errs.push(e.message));p.on('console',m=>{if(m.type()==='error')errs.push(m.text())});
 await p.goto('file://'+file);await p.evaluate(()=>localStorage.clear());await p.reload();
 /** @param {() => any} f */
 const q=f=>p.evaluate(f);
 ok('5,000 rows, virtualized',await q(()=>DATA.length===5000&&virtNow&&/** @type {any} */ (document.querySelectorAll('#t tbody tr[data-k]')).length<100));
 ok('first column is wide enough for its checkbox and id',await q(()=>{const td=/** @type {any} */ (document.querySelector('#t tbody tr[data-k] td'));return td.scrollWidth<=td.clientWidth+1}));
 ok('money cells are formatted',await q(()=>/^\$[\d,]+$/.test(/** @type {any} */ (document.querySelector('#t tbody tr[data-k] td:nth-child(10)')).textContent.trim())));
 ok('missing values show as a dash, never "null"',await q(()=>!/\bnull\b/.test(/** @type {any} */ (document.getElementById('t')).textContent)&&/** @type {any} */ (document.getElementById('t')).textContent.includes('—')));
 ok('many categories: 24 countries, 12 product categories',await q(()=>new Set(DATA.map((/** @type {any} */ d)=>d.country)).size===24&&new Set(DATA.map((/** @type {any} */ d)=>d.category)).size===12));
 // source disagreements show when scrolled to
 await q(()=>{const i=/** @type {any} */ (window)._shown.findIndex((/** @type {any} */ d)=>d.dis);ensureRow(i)});await p.waitForTimeout(150);
 ok('source disagreement marked on the revenue cell',await q(()=>/** @type {any} */ (document.querySelectorAll('#t td.dis')).length>0));
 // dates filter by prefix
 await q(()=>{const i=COLS.findIndex((/** @type {any} */ c)=>c.k==='date');const inp=/** @type {any} */ (document.querySelector(`#t thead tr.f th:nth-child(${i+1}) input`));inp.value='2026-03';inp.dispatchEvent(new Event('input',{bubbles:true}))});await p.waitForTimeout(200);
 ok('date filter by prefix',await q(()=>/** @type {any} */ (window)._shown.length>100&&/** @type {any} */ (window)._shown.every((/** @type {any} */ d)=>d.date.startsWith('2026-03'))),await q(()=>/** @type {any} */ (window)._shown.length+' rows'));
 ok('filtering under 3,000 rows gives a plain table',await q(()=>!virtNow&&/** @type {any} */ (document.querySelectorAll('#t tbody tr[data-k]')).length===/** @type {any} */ (window)._shown.length));
 await p.click('#reset');
 // toggle: problem orders
 await p.check('#toggles input[data-t="0"]');await p.waitForTimeout(200);
 ok('Problem orders toggle',await q(()=>/** @type {any} */ (window)._shown.length>0&&/** @type {any} */ (window)._shown.every((/** @type {any} */ d)=>/^(Backordered|Returned|Cancelled)/.test(d.status))));
 await p.click('#reset');await p.waitForTimeout(150);
 // sort by revenue, multi-key
 await p.click('#t thead tr.h th:nth-child(12)');await p.waitForTimeout(250);
 ok('sort by revenue',await q(()=>{const f=BYKEY.get(/** @type {any} */ (document.querySelector('#t tbody tr[data-k]')).dataset.k);const nums=DATA.map((/** @type {any} */ d)=>d.revenue);return f.revenue===(sortL[0][1]>0?Math.min:Math.max)(...nums)}));
 // print: 15 columns shrink to fit the page; the shrink is undone afterwards
 await q(()=>{filt.units='>30';render()});await p.waitForTimeout(200);
 await q(()=>{/** @type {any} */ (window)._ev=[];addEventListener('beforeprint',()=>_ev.push(['b',document.documentElement.style.getPropertyValue('--pz'),document.documentElement.classList.contains('pfit')]));addEventListener('afterprint',()=>_ev.push(['a',document.documentElement.style.getPropertyValue('--pz'),document.documentElement.classList.contains('pfit')]))});
 await toPdf(p,{preferCSSPageSize:true});const ev=await q(()=>_ev);
 ok('print: wide table is shrunk to fit, between 50% and 100%',ev[0]&&+ev[0][1]>=0.5&&+ev[0][1]<1&&ev[0][2]===true,JSON.stringify(ev[0]));
 ok('print: shrink is removed afterwards',ev[1]&&ev[1][1]===''&&ev[1][2]===false);
 await q(()=>{filt.units='';render()});
 if(process.argv[2])await p.screenshot({path:process.argv[2]});
 // accessibility: status colours, heat tints and the money columns, light and dark
 let axeSrc=null;try{axeSrc=fs.readFileSync(require.resolve('axe-core/axe.min.js',{paths:[process.cwd(),__dirname]}),'utf8')}catch(e){}
 if(!axeSrc)console.log('SKIP accessibility audit (npm i -D axe-core)');
 else for(const [scheme,forced] of /** @type {['light'|'dark',string|null][]} */ ([['light',null],['dark',null],['light','dark'],['dark','light']])){await p.emulateMedia({colorScheme:scheme});await p.evaluate(t=>setTheme(t||'auto'),forced);await p.addScriptTag({content:axeSrc});
  const v=await p.evaluate(async()=>(await axe.run(document,{runOnly:['wcag2a','wcag2aa']})).violations.map((/** @type {any} */ x)=>`${x.id} (${x.nodes.length}): ${x.nodes[0].target.join(' ')}`));
  ok('accessibility '+(forced?`forced ${forced} on ${scheme}`:scheme)+': table',v.length===0,v.join('; '))}
 ok('no console errors',errs.length===0,errs.slice(0,2).join(' | '));
 await b.close();console.log(fails?`${fails} FAILED`:'ALL PASSED');process.exit(fails?1:0)})().catch(e=>{console.error(e);process.exit(1)});
