#!/usr/bin/env node
// Self-test for print fitting on wide tables: 20 columns shrink to fit and keep values on one line; 40 columns hit the 60% fallback with every cell wrapping.
// Usage: node selftest-print.js   (needs Playwright, like selftest.js)
const path=require('path'),fs=require('fs'),os=require('os'),cp=require('child_process');
const pw=require('playwright');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'hdt-print-'));
/** @param {number} nc */
const build=nc=>{
/** @type {any[]} */
const cols=[{k:'id',l:'Identifier'}];for(let c=1;c<nc;c++)cols.push(c%3===0?{k:'c'+c,l:'Column '+c,sel:1}:{k:'c'+c,l:'Measure '+c,n:1,int:1});
 const rows=[];for(let r=1;r<=60;r++){
/** @type {Record<string, any>} */
const o={id:'ROW-'+String(r).padStart(5,'0')};for(let c=1;c<nc;c++)o['c'+c]=c%3===0?['Alpha','Bravo','Charlie'][(r+c)%3]+' team':(r*7919*c)%1000000;rows.push(o)}
 /** @param {string} n */
 const f=n=>path.join(dir,n+nc);fs.writeFileSync(f('spec')+'.json',JSON.stringify({title:'Wide table',subtitle:'{count} rows',notes:'',config:{key:'wide'+nc,idCols:['id'],fileName:'wide',rowNoun:'rows'},cols,meta:{asOf:'2026-01-01',sources:{}}}));
 fs.writeFileSync(f('data')+'.json',JSON.stringify(rows));cp.execFileSync(process.execPath,[path.join(__dirname,'build.js'),f('spec')+'.json',f('data')+'.json',f('page')+'.html'],{stdio:'ignore'});return f('page')+'.html'};
let fails=0;
/** @param {string} name @param {any} cond @param {string} [info] */
const ok=(name,cond,info='')=>{console.log((cond?'PASS ':'FAIL ')+name+(info?'  ('+info+')':''));if(!cond)fails++};
// HDT_BROWSER picks the engine (chromium, firefox, webkit). Only Chromium can make a PDF; the others just fire the print events.
const ENGINE=/** @type {'chromium'} */ (process.env.HDT_BROWSER||'chromium');
/** @param {import('playwright').Page} p @param {any} o */
const toPdf=async(p,o)=>{if(ENGINE==='chromium')return p.pdf(o);await p.evaluate(()=>{dispatchEvent(new Event('beforeprint'));dispatchEvent(new Event('afterprint'))});return null};
(async()=>{const b=await pw[ENGINE].launch();
 /** @type {string[]} */
 const errs=[];
 for(const [nc,expectFit] of /** @type {[number,boolean][]} */ ([[14,true],[40,false]])){
  const p=await b.newPage({viewport:{width:960,height:800}});p.on('pageerror',e=>errs.push(e.message));p.on('console',m=>{if(m.type()==='error')errs.push(m.text())});
  await p.goto('file://'+build(nc));
  await p.evaluate(()=>{/** @type {any} */ (window)._ev=[];const st=()=>[document.documentElement.style.getPropertyValue('--pz'),document.documentElement.classList.contains('pfit')];addEventListener('beforeprint',()=>_ev.push(['b',...st()]));addEventListener('afterprint',()=>_ev.push(['a',...st()]))});
  const pdf=await toPdf(p,{preferCSSPageSize:true});const ev=await p.evaluate(()=>_ev);
  const z=+ev[0][1];
  if(expectFit)ok(`${nc} columns: shrunk to fit, one line per value`,ev[0][2]===true&&z>=0.5&&z<1,JSON.stringify(ev[0]));
  else ok(`${nc} columns: needs under 50%, falls back to 60% with wrapping`,ev[0][2]===false&&Math.abs(z-0.6)<0.001,JSON.stringify(ev[0]));
  ok(`${nc} columns: the shrink is removed after printing`,ev[1]&&ev[1][1]===''&&ev[1][2]===false);
  if(pdf)ok(`${nc} columns: a PDF came out`,pdf.length>20000,`${pdf.length} bytes`);
  // what the print stylesheet does with the chosen mode
  await p.evaluate(()=>printFit());await p.emulateMedia({media:'print'});
  const ws=await p.evaluate(()=>{const td=[.../** @type {any} */ (document.querySelectorAll('#t tbody tr:first-child td'))].find(t=>!t.classList.contains('n'));return {ws:getComputedStyle(td).whiteSpace,zoom:getComputedStyle(/** @type {any} */ (document.getElementById('t'))).zoom}});
  ok(`${nc} columns: short cells ${expectFit?'stay on one line':'wrap'} in print`,expectFit?ws.ws==='nowrap':ws.ws==='normal',`white-space ${ws.ws}, zoom ${ws.zoom}`);
  await p.close()}
 ok('no console errors',errs.length===0,errs.slice(0,2).join(' | '));
 await b.close();fs.rmSync(dir,{recursive:true,force:true});console.log(fails?`${fails} FAILED`:'ALL PASSED');process.exit(fails?1:0)})().catch(e=>{console.error(e);process.exit(1)});
