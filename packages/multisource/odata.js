/// <reference types="node" />
// The merged Data Package as a feed (the source contract, packages/feed/feed.js): node merge.js datapackage.json [out.html] --odata DIR
// One entity set for the merged table, with every value's provenance as hdt instance annotations, so the table (or any other
// reader) can show the shown value, its statements, the sources, disagreements and the status from the feed alone; and one
// set per source with the values that source gave (after mapping and unit conversion), keyed by the merged key.
// Table Schema types become Edm types, the primary key becomes Key, titles Common.Label, descriptions Core.Description
// and UCUM units Measures.Unit, so schema-from.js reads the same fields back. Static files take no query options
// ($filter, $top, $orderby): read the whole set, or put a server in front of the files.
'use strict';
const {writeFeed,odataValue:val,ident}=require('../feed/feed.js');
/** @typedef {Record<string, any>} Obj */

/**
 * The merged table's fields as the feed declares them: the schema fields that are columns (formula text goes into the
 * description), plus the status field when x-merge.status is set.
 * @param {Obj} T the merged resource
 */
function feedFields(T){
  const X=T['x-merge']||{},all=/** @type {Obj[]} */ (T.schema.fields),out=[];
  for(const f of all){const{['x-table']:xt,['x-formula']:fx,constraints,...g}=f;
    if(fx!=null)g.description=(g.description?g.description+' · ':'')+'Computed: '+String(fx).replace(/\{([^}]+)\}/g,(_,n)=>(all.find(x=>x.name===n.trim())||{}).title||n);
    out.push(g)}
  const st=X.status;
  if(st&&!out.some(f=>f.name===(st.field||'status')))out.splice(st.at??Math.min(2,out.length),0,{name:st.field||'status',type:'string',title:st.title||'Data Status'});
  return out;
}

/**
 * @param {Obj} pkg the Data Package given to merge()
 * @param {{rows: Obj[], spec?: Obj}} res merge()'s result
 * @param {{provenance?: string}} [opts] provenance: the PROV-O file (beside the feed) the merged set links to
 * @returns {{files: Record<string,string>, sets: string[]}}
 */
function toOData(pkg,res,opts={}){
  const T=pkg.resources.find((/** @type {Obj} */ r)=>r['x-merge']);if(!T)throw new Error('odata: the package has no merged resource (x-merge)');
  const F=feedFields(T),K=T.schema.primaryKey[0],srcNames=/** @type {string[]} */ (T['x-merge'].from||[]);
  const res2=srcNames.map(n=>pkg.resources.find((/** @type {Obj} */ r)=>r.name===n)).filter(Boolean);
  const st=T['x-merge'].status,stField=st?st.field||'status':null;
  /** @type {{set:string, title:string, fields:Obj[], key:string, rows:Obj[], meta?:Obj, provenance?:string}[]} */
  const sets=[];
  // merged table: every field, plus provenance as instance annotations
  sets.push({set:T.name,title:T.title||T.name,fields:F,key:K,meta:res.spec&&res.spec.meta,provenance:opts.provenance,rows:res.rows.map(r=>{const o=/** @type {Obj} */ ({});
    for(const f of F){o[f.name]=val(/** @type {any} */ (f),r[f.name]);
      if(r.claims&&r.claims[f.name])o[f.name+'@hdt.claims']=r.claims[f.name];
      {const L=r[f.name];if(Array.isArray(L)&&L.some(x=>x&&typeof x==='object'&&(x.url||x.note)))o[f.name+'@hdt.items']=L.map(x=>x&&typeof x==='object'&&(x.url||x.note)?{...(x.url?{url:x.url}:{}),...(x.note?{note:x.note}:{})}:null)}  // a list's item links and notes, in item order
      if(r.dis&&r.dis[f.name])o[f.name+'@hdt.disagree']=r.dis[f.name].map((/** @type {Obj} */ x)=>({source:x.id,title:x.s,value:x.v}))}
    if(Array.isArray(r.src))o['@hdt.sources']=r.src.map((/** @type {Obj} */ s)=>({id:s.id,title:s.n,url:s.u}));
    if(r.chk&&r.chk!=='—')o['@hdt.checked']=r.chk;
    if(r.disShown!=null)o['@hdt.disagreeShown']=r.disShown;
    if(stField&&r.note!=null)o['@hdt.statusNote']=r.note;
    return o})});
  // one set per source: the values that source gave (after mapping and unit conversion), from the statements, keyed by the merged key
  for(const S of res2){const mapped=new Set([K,...Object.keys((S['x-map']&&S['x-map'].fields)||{})]),fs=F.filter(f=>mapped.has(f.name));
    const rows=/** @type {Obj[]} */ ([]);
    for(const r of res.rows){const o=/** @type {Obj} */ ({[K]:r[K]});let any=false;
      for(const f of fs){if(f.name===K)continue;let v=null;
        for(const c of (r.claims&&r.claims[f.name])||[])if(c.refs.some((/** @type {Obj} */ x)=>x.source===S.name)){v=c.value;any=true;if(c.rank==='deprecated')o[f.name+'@hdt.deprecated']=true;break}
        o[f.name]=val(/** @type {any} */ (f),v)}
      if(any||(Array.isArray(r.src)&&r.src.some((/** @type {Obj} */ s)=>s.id===S.name)))rows.push(o)}
    sets.push({set:S.name,title:S.title||S.name,fields:fs,key:K,rows})}
  return{files:writeFeed(/** @type {any} */ (sets)),sets:sets.map(s=>ident(s.set))};
}
module.exports={toOData,feedFields,ident};
