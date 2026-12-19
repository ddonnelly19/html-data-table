#!/usr/bin/env node
/// <reference types="node" />
// Merge a Data Package of sources into a table page.  node merge.js datapackage.json [out.html] [--spec ...] [--manage manage.html] [--odata dir]
// Orchestrates packages/model (merge) and packages/table (build, manage); the model package does not depend on the table.
'use strict';
const fs=require('fs'),path=require('path');
const {merge}=require('./packages/model/merge.js');
  const a=process.argv.slice(2),flag=(/** @type {any} */ n)=>{const i=a.indexOf(n);if(i<0)return null;const v=a[i+1];a.splice(i,2);return v};
  const specOut=flag('--spec'),dataOut=flag('--data'),repOut=flag('--report'),provOut=flag('--prov'),manOut=flag('--manage'),odOut=flag('--odata');
  const[pkgFile,out]=a;
  if(!pkgFile||a.length>2){console.error('Usage: node merge.js datapackage.json [out.html] [--spec spec.json] [--data data.json] [--report report.json] [--prov prov.jsonld] [--manage manage.html] [--odata dir]');process.exit(1)}
  /** @type {any} */
  let res;
  try{res=merge(JSON.parse(fs.readFileSync(pkgFile,'utf8')),{baseDir:path.dirname(path.resolve(pkgFile))})}
  catch(e){console.error(/** @type {Error} */ (e).message);process.exit(1)}
  const{spec,rows,report}=res,w=(/** @type {any} */ f,/** @type {any} */ v)=>f&&fs.writeFileSync(f,JSON.stringify(v,null,1)+'\n');
  w(specOut,spec);w(dataOut,rows);w(repOut,report);if(provOut)fs.writeFileSync(provOut,JSON.stringify(res.prov())+'\n');
  for(const[n,r]of Object.entries(report.sources)){
    console.log(`${r.title} [${n}]: ${r.records} records, ${r.matched} matched, ${r.unmatchedCount} without a key${r.duplicates?', '+r.duplicates.length+' duplicate keys':''}${r.combined?', '+r.combined+' combined into earlier records':''}`);
    for(const[k,x]of Object.entries(r.issues))console.log(`  ${x.count}× ${k} (e.g. ${x.samples.map((/** @type {any} */ s)=>JSON.stringify(s)).join(', ')})`);
    if(r.unmapped.length)console.log(`  ${r.unmapped.length} unmapped fields: `+r.unmapped.slice(0,8).map((/** @type {any} */ u)=>`${u.field} (${u.count})`).join(', ')+(r.unmapped.length>8?', …':''));
  }
  const d=Object.entries(report.disagreements);
  console.log(`${report.entities} rows; disagreements: `+(d.length?d.map(([k,n])=>k+' '+n).join(', '):'none')+(report.deprecated?`; ${report.deprecated} deprecated values`:''));
  // data management page, linked both ways with the table page
  const rel=(/** @type {any} */ from,/** @type {any} */ to)=>path.relative(path.dirname(path.resolve(from)),path.resolve(to)).split(path.sep).join('/');
  if(manOut){fs.writeFileSync(manOut,require('./packages/table/manage.js').manage(JSON.parse(fs.readFileSync(pkgFile,'utf8')),res,{tableHref:out&&rel(manOut,out),pkgFile:path.basename(pkgFile)}));console.log('wrote '+manOut)
    if(out)spec.links=[...(spec.links||[]),{href:rel(out,manOut),text:'Data management',tip:'Sources, survivorship rules, field mapping, conflicts and deprecated values'}]}
  if(odOut){const od=require('./packages/model/odata.js').toOData(JSON.parse(fs.readFileSync(pkgFile,'utf8')),res);fs.mkdirSync(odOut,{recursive:true});
    for(const[n,t]of Object.entries(od.files))fs.writeFileSync(path.join(odOut,n),t);console.log(`wrote ${odOut}/ (OData: $metadata, index.json and ${od.sets.length} entity sets: ${od.sets.join(', ')})`)}
  if(out){fs.writeFileSync(out,require('./packages/table/build.js').build(spec,rows));console.log('wrote '+out)}
