#!/usr/bin/env node
/// <reference types="node" />
// Rebuilds one downstream table (a repository that depends on html-data-table) with the html-data-table code in this
// checkout, and checks it. Used by .github/workflows/downstream.yml; also runs locally. See docs/downstream.md.
//   node scripts/downstream.js <config.json> <name> <checkout dir> [--out dir]
// Steps: install with its pinned html-data-table and build once (the baseline), put this checkout in place of the pinned
// copy, run its tests and build again, run the page self-test on each "pages" entry and a load check on each "load" entry,
// and compare row counts with the baseline. Writes <out>/<name>.json and <out>/<name>.md; exits 1 when a check fails.
'use strict';
const cp=require('child_process'),fs=require('fs'),path=require('path');
const root=path.join(__dirname,'..');

/** @typedef {{name:string,repo:string,ref?:string,install?:string,dir?:string,test?:string[],build?:string[],pages?:string[],load?:string[]}} Table */
/** @typedef {{step:string,ok:boolean,detail?:string,log?:string,warn?:boolean}} Check */

const args=process.argv.slice(2),oi=args.indexOf('--out'),outDir=path.resolve(oi>=0?args[oi+1]:'downstream-results');
if(oi>=0)args.splice(oi,2);
if(args.length<3){console.error('Usage: node scripts/downstream.js <config.json> <name> <checkout dir> [--out dir]');process.exit(2)}
const cfg=JSON.parse(fs.readFileSync(args[0],'utf8'));
/** @type {Table|undefined} */
const found=(cfg.tables||[]).find((/** @type {Table} */ t)=>t.name===args[1]);
if(!found){console.error(`No table named ${args[1]} in ${args[0]}`);process.exit(2)}
const table=found;
const checkout=path.resolve(args[2]),installDir=path.join(checkout,table.install||'.'),dir=path.join(checkout,table.dir||table.install||'.');
/** @type {Check[]} */
const checks=[];
const tail=(/** @type {string} */ s,n=60)=>s.split('\n').slice(-n).join('\n').trim();
const inside=(/** @type {string} */ a,/** @type {string} */ b)=>{const r=path.relative(b,a);return !r||!r.startsWith('..')&&!path.isAbsolute(r)};

/** Runs a shell command in cwd, printing its output; returns whether it passed and its output. */
function sh(/** @type {string} */ cmd,/** @type {string} */ cwd){
  console.log(`\n$ (${path.relative(checkout,cwd)||'.'}) ${cmd}`);
  const r=cp.spawnSync(cmd,{cwd,shell:true,encoding:'utf8',maxBuffer:256*1024*1024});
  const out=(r.stdout||'')+(r.stderr||'')+(r.error?String(r.error):'');process.stdout.write(out);
  return {ok:r.status===0,out}}

/** Runs each command, recording a check for each; stops at the first that fails. */
function steps(/** @type {string} */ kind,/** @type {string[]} */ cmds){
  for(const c of cmds){const r=sh(c,dir);checks.push({step:`${kind}: ${c}`,ok:r.ok,log:r.ok?undefined:tail(r.out)});if(!r.ok)return false}
  return true}

/** @returns {typeof import('playwright')} */
function loadPlaywright(){try{return require('playwright')}catch{return require(process.env.PLAYWRIGHT_PATH||'playwright-core')}}

/** Rows each page embeds (DATA.length), read in a browser; null where the page is missing or does not load. */
async function rowCounts(/** @type {string[]} */ pages){
  const b=await loadPlaywright().chromium.launch();const n=/** @type {Record<string,number|null>} */ ({});
  try{for(const f of pages){const file=path.join(dir,f);n[f]=null;if(!fs.existsSync(file))continue;
    const p=await b.newPage();try{await p.goto('file://'+file);await p.waitForTimeout(300);n[f]=await p.evaluate('typeof DATA!=="undefined"?DATA.length:null')}catch{}await p.close()}}
  finally{await b.close()}
  return n}

/** Opens each page and records script errors, failed loads and console errors. */
async function loadCheck(/** @type {string[]} */ pages){
  const b=await loadPlaywright().chromium.launch();
  try{for(const f of pages){const file=path.join(dir,f);if(!fs.existsSync(file)){checks.push({step:`load ${f}`,ok:false,detail:'not built'});continue}
    const p=await b.newPage();/** @type {string[]} */ const errs=[];
    p.on('pageerror',e=>errs.push(e.message));p.on('console',m=>{if(m.type()==='error')errs.push(m.text())});
    try{await p.goto('file://'+file);await p.waitForTimeout(800)}catch(e){errs.push(String(e))}
    checks.push({step:`load ${f}`,ok:!errs.length,detail:errs.length?errs.slice(0,5).join('; '):undefined});await p.close()}}
  finally{await b.close()}}

/** The installed html-data-table: the nearest node_modules/html-data-table from dir up to the checkout. (Not
 * require.resolve: from inside this package it resolves to this checkout itself.) */
function installedCopy(){
  for(let d=dir;inside(d,checkout);d=path.dirname(d)){const c=path.join(d,'node_modules','html-data-table');if(fs.existsSync(path.join(c,'package.json')))return c;if(d===checkout)break}
  return null}

/** Replaces the installed copy with this checkout's tracked files (what npm installs from a git dependency). */
function swapIn(/** @type {string} */ dest){
  if(inside(root,dest)||inside(dest,root)||!inside(dest,checkout))throw new Error(`refusing to replace ${dest}`);
  const files=cp.execFileSync('git',['ls-files','-z'],{cwd:root,encoding:'utf8'}).split('\0').filter(f=>f&&fs.existsSync(path.join(root,f)));
  fs.rmSync(dest,{recursive:true,force:true});
  for(const f of files){const to=path.join(dest,f);fs.mkdirSync(path.dirname(to),{recursive:true});fs.copyFileSync(path.join(root,f),to)}
  return files.length}

/** One table's section of the report. */
function markdown(/** @type {{name:string,repo:string,pinned:string|null,ok:boolean,checks:Check[]}} */ r){
  const icon=(/** @type {Check} */ c)=>!c.ok?'❌':c.warn?'⚠️':'✅',block=(/** @type {string} */ t)=>'  ```\n'+t.replace(/```/g,"'''").replace(/^/gm,'  ')+'\n  ```\n';
  let s=`### ${r.ok?'✅':'❌'} ${r.name} (${r.repo}, pins ${r.pinned||'?'})\n\n`;
  for(const c of r.checks){const multi=!!c.detail&&c.detail.includes('\n');
    s+=`- ${icon(c)} ${c.step}${c.detail&&!multi?`: ${c.detail}`:''}\n`;
    if(multi&&c.detail)s+='\n'+block(c.detail);
    if(c.log)s+='\n  <details><summary>Output</summary>\n\n'+block(c.log)+'  </details>\n'}
  return s+'\n'}

(async()=>{
  const pages=table.pages||[],build=table.build||[];
  const head=cp.execFileSync('git',['rev-parse','--short','HEAD'],{cwd:root,encoding:'utf8'}).trim();
  /** @type {string|null} */ let pinned=null;
  const ins=sh('npm ci',installDir);checks.push({step:'npm ci',ok:ins.ok,log:ins.ok?undefined:tail(ins.out)});
  const dest=ins.ok?installedCopy():null;
  if(ins.ok&&!dest)checks.push({step:'find html-data-table',ok:false,detail:`no node_modules/html-data-table between ${table.dir||'.'} and the repository root`});
  if(dest){
    pinned=JSON.parse(fs.readFileSync(path.join(dest,'package.json'),'utf8')).version;
    // Baseline: the table built with the version it pins, only to compare row counts.
    const baseOk=build.every(c=>sh(c,dir).ok);
    /** @type {Record<string,number|null>} */ const before=baseOk?await rowCounts(pages):{};
    console.log(`\nReplacing html-data-table ${pinned} at ${dest} with this checkout (${head}): ${swapIn(dest)} files`);
    if(steps('test',table.test||[])&&steps('build',build)){
      for(const f of pages){const file=path.join(dir,f);
        if(!fs.existsSync(file)){checks.push({step:`self-test ${f}`,ok:false,detail:'not built'});continue}
        const r=sh(`node ${JSON.stringify(path.join(root,'packages/table/selftest.js'))} ${JSON.stringify(file)}`,dir);
        const lines=r.out.split('\n'),fails=lines.filter(l=>l.startsWith('FAIL ')),passes=lines.filter(l=>l.startsWith('PASS ')).length;
        checks.push({step:`self-test ${f}`,ok:r.ok,detail:r.ok?`${passes} passed`:fails.length?fails.slice(0,10).join('\n'):undefined,log:r.ok||fails.length?undefined:tail(r.out)})}
      await loadCheck(table.load||[]);
      if(baseOk){const after=await rowCounts(pages);
        for(const f of pages)if(before[f]!=null&&after[f]!=null&&before[f]!==after[f])
          checks.push({step:`rows in ${f}`,ok:true,warn:true,detail:`${before[f]} with ${pinned}, ${after[f]} with this change`})}
      else checks.push({step:'baseline build',ok:true,warn:true,detail:`the build with the pinned ${pinned} failed, so row counts were not compared`})}}
  const ok=checks.every(c=>c.ok),result={name:table.name,repo:table.repo,ref:table.ref||null,pinned,tested:head,ok,checks};
  fs.mkdirSync(outDir,{recursive:true});
  fs.writeFileSync(path.join(outDir,table.name+'.json'),JSON.stringify(result,null,1)+'\n');
  fs.writeFileSync(path.join(outDir,table.name+'.md'),markdown(result));
  console.log('\n'+markdown(result));
  process.exit(ok?0:1)})().catch(e=>{console.error(e);process.exit(1)});
