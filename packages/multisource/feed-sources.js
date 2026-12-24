/// <reference types="node" />
// Sources given as feeds (the source contract, packages/feed/feed.js), such as the OData feeds the crawler writes:
//   {"name": "site-a", "format": "odata", "path": "feed/Stations.json", "x-retrieved": "2026-12-01"}
// The rows are read from the entity set (every @odata.nextLink page) with their annotations dropped, and $metadata fills in
// what the package leaves out:
//   x-map.key     the set's key property
//   x-map.fields  every field of the merged table that the set has a property of the same name for (case and _ ignored)
//   units         a mapping of one property with no unit takes the unit $metadata declares (Measures.Unit), so it is converted
//   schema        a merged resource with no schema.fields gets the fields and key of its first feed source
//   x-fetch       the set's "@hdt.fetch" (how the crawler fetched it), and x-retrieved the date it ended
//   x-convert     the set's "@hdt.convert" (the software that turned the fetched records into the feed)
//   x-prov        the set's "@hdt.provenance" (its PROV-O activity), made relative to the package
// The result is an ordinary package (with these filled in) and the rows by source name, for merge().
'use strict';
const path=require('path');
const {readFeed,ident}=require('../feed/feed.js');
const {norm}=/** @type {any} */ (require('../feed/mapping.js'));

/** @typedef {Record<string, any>} Obj */
const words=(/** @type {string} */ s)=>s.replace(/_/g,' ').replace(/([a-z])([A-Z])/g,'$1 $2').replace(/\b\w/g,c=>c.toUpperCase()).trim();
const same=(/** @type {string} */ a,/** @type {string} */ b)=>ident(a).replace(/_/g,'').toLowerCase()===ident(b).replace(/_/g,'').toLowerCase();

/**
 * @param {Obj} pkg @param {string} base @param {Obj} [given] rows already given by name (opts.data)
 * @returns {{pkg: Obj, data: Record<string, Obj[]>, feeds: Record<string, import('../feed/feed.js').Feed>}}
 */
function resolveFeeds(pkg,base,given={}){
  if(!pkg||!Array.isArray(pkg.resources)||!pkg.resources.some((/** @type {Obj} */ r)=>r&&r.format==='odata'))return{pkg,data:{},feeds:{}};
  const out=JSON.parse(JSON.stringify(pkg)),data=/** @type {Record<string,Obj[]>} */ ({}),feeds=/** @type {Record<string,import('../feed/feed.js').Feed>} */ ({});
  for(const r of out.resources){if(!r||r.format!=='odata'||r.path==null)continue;
    let f;try{f=readFeed(path.resolve(base,String([].concat(r.path)[0])))}catch(e){throw new Error(`source ${r.name}: ${/** @type {Error} */ (e).message}`)}
    feeds[r.name]=f;if(given[r.name]===undefined)data[r.name]=f.rows;
    delete r['x-records'];
    if(!r.title&&f.title&&f.title!==f.set)r.title=f.title;
    if(f.fetch&&r['x-fetch']==null)r['x-fetch']=f.fetch;
    if(f.convert&&r['x-convert']==null)r['x-convert']=f.convert;
    const end=f.fetch&&(f.fetch.endedAt||f.fetch.startedAt);if(r['x-retrieved']==null&&typeof end==='string'&&/^\d{4}-\d{2}-\d{2}/.test(end))r['x-retrieved']=end.slice(0,10);
    if(f.provenance&&r['x-prov']==null){const d=path.dirname(String([].concat(r.path)[0])),[file,frag]=String(f.provenance).split('#');
      r['x-prov']=/^[a-z]+:/i.test(f.provenance)?f.provenance:path.posix.join(d.split(path.sep).join('/'),file)+(frag!=null?'#'+frag:'')}}
  const T=out.resources.find((/** @type {Obj} */ r)=>r&&r['x-merge']);
  if(!T)return{pkg:out,data,feeds};
  const from=/** @type {string[]} */ ((T['x-merge'].from)||[]),first=from.find(n=>feeds[n]);
  T.schema=T.schema||{};
  if((!Array.isArray(T.schema.fields)||!T.schema.fields.length)&&first){const f=feeds[first];
    T.schema.fields=f.fields.map(x=>({...x,title:x.title||words(x.name)}));if(!T.schema.primaryKey)T.schema.primaryKey=f.primaryKey.slice(0,1)}
  const fields=/** @type {Obj[]} */ (T.schema.fields||[]),K=/** @type {string} */ (/** @type {string[]} */ ([]).concat(T.schema.primaryKey||[])[0]);
  for(const n of from){const f=feeds[n],r=out.resources.find((/** @type {Obj} */ x)=>x&&x.name===n);if(!f||!r)continue;
    const M=r['x-map']=r['x-map']||{},props=new Map(f.fields.map(x=>[x.name,x]));
    if(M.key==null&&f.primaryKey[0])M.key='/'+f.primaryKey[0];
    if(M.fields==null){M.fields={};
      for(const t of fields){if(t.name===K||t['x-formula']!=null)continue;const p=f.fields.find(x=>same(x.name,t.name));if(p)M.fields[t.name]='/'+p.name}}
    // units from $metadata for a one-property mapping that names none
    for(const[k,m0]of Object.entries(M.fields)){const t=fields.find(x=>x.name===k),m=norm(m0);if(!t||!t.unit||!m||m.unit||typeof m.from!=='string')continue;
      const p=props.get(m.from.slice(1));if(p&&p.unit&&p.unit!==t.unit)M.fields[k]={...m,unit:p.unit}}}
  return{pkg:out,data,feeds};
}
module.exports={resolveFeeds};
