#!/usr/bin/env node
/// <reference types="node" />
// Merge a Data Package of sources into a table page.  node merge.js datapackage.json [out.html] [--spec ...] [--manage manage.html] [--odata dir]
// Orchestrates packages/multisource (merge, provenance, data management page) and packages/table (build). The table reads the
// merged data only as a feed (packages/feed, the same OData form the crawler writes), so a page built here and a page built
// from a single crawler feed go through the same door. Neither package depends on the other.
'use strict';
const fs=require('fs'),path=require('path');
const {merge}=require('./packages/multisource/merge.js');
  const a=process.argv.slice(2),flag=(/** @type {any} */ n)=>{const i=a.indexOf(n);if(i<0)return null;const v=a[i+1];a.splice(i,2);return v};
  const specOut=flag('--spec'),dataOut=flag('--data'),repOut=flag('--report'),provOut=flag('--prov'),manOut=flag('--manage'),odOut=flag('--odata'),preview=flag('--preview');
  const[pkgFile,out]=a;
  if(!pkgFile||a.length>2){console.error('Usage: node merge.js datapackage.json [out.html] [--spec spec.json] [--data data.json] [--report report.json] [--prov prov.jsonld] [--manage manage.html] [--preview rows] [--odata dir]');process.exit(1)}
  /** @type {any} */
  let res;
  try{res=merge(JSON.parse(fs.readFileSync(pkgFile,'utf8')),{baseDir:path.dirname(path.resolve(pkgFile))})}
  catch(e){console.error(/** @type {Error} */ (e).message);process.exit(1)}
  const{spec,rows,report}=res,w=(/** @type {any} */ f,/** @type {any} */ v)=>f&&fs.writeFileSync(f,JSON.stringify(v,null,1)+'\n');
  w(specOut,spec);w(dataOut,rows);w(repOut,report);
  // PROV-O: where --prov says, and always beside an --odata feed, which links to it
  const provFile=provOut||(odOut&&path.join(odOut,'prov.jsonld'));
  if(provFile){fs.mkdirSync(path.dirname(path.resolve(provFile)),{recursive:true});fs.writeFileSync(provFile,JSON.stringify(res.prov())+'\n')}
  // a value rule's samples say which row they are in
  const problems=(/** @type {any} */ I)=>{for(const[k,x]of Object.entries(I))console.log(`  ${x.count}× ${k} (e.g. ${x.samples.map((/** @type {any} */ s,/** @type {number} */ i)=>(x.keys?x.keys[i]+' ':'')+(x.keys&&typeof s==='string'?s:JSON.stringify(s))).join(', ')})`)};
  for(const[n,r]of Object.entries(report.sources)){
    console.log(`${r.title} [${n}]: ${r.records} records, ${r.matched} matched, ${r.unmatchedCount} without a key${r.duplicates?', '+r.duplicates.length+' duplicate keys':''}${r.combined?', '+r.combined+' combined into earlier records':''}`);
    problems(r.issues);
    if(r.unmapped.length)console.log(`  ${r.unmapped.length} unmapped fields: `+r.unmapped.slice(0,8).map((/** @type {any} */ u)=>`${u.field} (${u.count})`).join(', ')+(r.unmapped.length>8?', …':''));
  }
  if(Object.keys(report.issues).length){console.log('Merged table:');problems(report.issues)}
  const d=Object.entries(report.disagreements);
  console.log(`${report.entities} rows; disagreements: `+(d.length?d.map(([k,n])=>k+' '+n).join(', '):'none')+(report.deprecated?`; ${report.deprecated} deprecated values`:''));
  // data management page, linked both ways with the table page
  const rel=(/** @type {any} */ from,/** @type {any} */ to)=>path.relative(path.dirname(path.resolve(from)),path.resolve(to)).split(path.sep).join('/');
  if(manOut){fs.writeFileSync(manOut,require('./packages/multisource/manage.js').manage(res.package,res,{tableHref:out&&rel(manOut,out),pkgFile:path.basename(pkgFile),...(preview!=null?{preview:Number(preview)}:{})}));console.log('wrote '+manOut)
    if(out)spec.links=[...(spec.links||[]),{href:rel(out,manOut),text:'Data',tip:'Sources, how each column is made, where values came from, and problems'}]}
  const feed=res.feed(odOut&&provFile?{provenance:path.relative(path.resolve(odOut),path.resolve(provFile)).split(path.sep).join('/')}:{});
  if(odOut){fs.mkdirSync(odOut,{recursive:true});
    for(const[n,t]of Object.entries(feed.files))fs.writeFileSync(path.join(odOut,n),t);console.log(`wrote ${odOut}/ (OData: $metadata, index.json and ${feed.sets.length} entity sets: ${feed.sets.join(', ')})`)}
  if(out){const {parseFeed}=require('./packages/feed/feed.js'),{fromFeed}=require('./packages/table/from-feed.js');
    const view={...res.view,...(spec.links?{links:spec.links}:{}),...(manOut?{config:{...res.view.config,manage:rel(out,manOut)}}:{})},page=fromFeed(parseFeed(feed.files,feed.sets[0]),view);
    fs.writeFileSync(out,require('./packages/table/build.js').build(page.spec,page.rows));console.log('wrote '+out)}
