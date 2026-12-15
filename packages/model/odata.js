/// <reference types="node" />
// Static OData v4 files for a merged Data Package: node merge.js datapackage.json [out.html] --odata DIR
// Writes DIR/$metadata (CSDL XML: one entity type and set per source and one for the merged table), DIR/<Set>.json
// ({"@odata.context", "value": [...]}) and DIR/index.json (the service document). It is the reverse of schema-from.js:
// Table Schema types become Edm types, the primary key becomes Key, titles Common.Label, descriptions Core.Description
// and UCUM units Measures.Unit, so schema-from.js reads the same fields back. Static files take no query options
// ($filter, $top, $orderby): read the whole set, or put a server in front of the files.
'use strict';
/** @typedef {Record<string, any>} Obj */
/** @type {Record<string,string>} */
const EDM={string:'Edm.String',integer:'Edm.Int64',number:'Edm.Decimal',boolean:'Edm.Boolean',date:'Edm.Date',datetime:'Edm.DateTimeOffset',array:'Collection(Edm.String)'};
const xml=(/** @type {any} */ s)=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
/** An OData identifier: letters, digits and _, not starting with a digit. */
const ident=(/** @type {string} */ s)=>{const t=String(s).replace(/[^A-Za-z0-9_]/g,'_');return /^[A-Za-z_]/.test(t)?t:'_'+t};
const NS='HDT';
const blank=(/** @type {any} */ v)=>v==null||v==='—'||v==='';

/**
 * @param {Obj} pkg the Data Package given to merge()
 * @param {{rows: Obj[]}} res merge()'s result
 * @returns {{files: Record<string,string>, sets: string[]}}
 */
function toOData(pkg,res){
  const T=pkg.resources.find((/** @type {Obj} */ r)=>r['x-merge']);if(!T)throw new Error('odata: the package has no merged resource (x-merge)');
  const F=/** @type {Obj[]} */ (T.schema.fields),K=T.schema.primaryKey[0],srcNames=/** @type {string[]} */ (T['x-merge'].from||[]);
  const res2=srcNames.map(n=>pkg.resources.find((/** @type {Obj} */ r)=>r.name===n)).filter(Boolean);
  const prop=(/** @type {Obj} */ f)=>{const t=EDM[f.type||'string']||'Edm.String',ann=[];
    if(f.title)ann.push(`<Annotation Term="Common.Label" String="${xml(f.title)}"/>`);
    if(f.description)ann.push(`<Annotation Term="Core.Description" String="${xml(f.description)}"/>`);
    if(f.unit&&(f.type==='number'||f.type==='integer'))ann.push(`<Annotation Term="Measures.Unit" String="${xml(f.unit)}"/>`);
    const nn=f.name===K?' Nullable="false"':'';
    return ann.length?`<Property Name="${ident(f.name)}" Type="${t}"${nn}>${ann.join('')}</Property>`:`<Property Name="${ident(f.name)}" Type="${t}"${nn}/>`};
  /** @type {{set:string, title:string, fields:Obj[], rows:Obj[], merged:boolean}[]} */
  const sets=[];
  // merged table: every schema field, plus provenance as instance annotations
  sets.push({set:ident(T.name),title:T.title||T.name,fields:F,merged:true,rows:res.rows.map(r=>{const o=/** @type {Obj} */ ({});
    for(const f of F)o[ident(f.name)]=val(f,r[f.name]);
    if(Array.isArray(r.src))o['@hdt.sources']=r.src.map((/** @type {Obj} */ s)=>s.id||s.n);
    if(r.chk&&r.chk!=='—')o['@hdt.checked']=r.chk;
    if(r.dis)for(const[k,l]of Object.entries(r.dis))o[ident(k)+'@hdt.disagree']=/** @type {Obj[]} */ (l).map(x=>({source:x.s,value:x.v}));
    return o})});
  // one set per source: the values that source gave (after mapping and unit conversion), from the statements, keyed by the merged key
  for(const S of res2){const mapped=new Set([K,...Object.keys((S['x-map']&&S['x-map'].fields)||{})]),fs=F.filter(f=>mapped.has(f.name));
    const rows=/** @type {Obj[]} */ ([]);
    for(const r of res.rows){const o=/** @type {Obj} */ ({[ident(K)]:r[K]});let any=false;
      for(const f of fs){if(f.name===K)continue;let v=null;
        for(const c of (r.claims&&r.claims[f.name])||[])if(c.refs.some((/** @type {Obj} */ x)=>x.source===S.name)){v=c.value;any=true;if(c.rank==='deprecated')o[ident(f.name)+'@hdt.deprecated']=true;break}
        o[ident(f.name)]=val(f,v)}
      if(any||(Array.isArray(r.src)&&r.src.some((/** @type {Obj} */ s)=>s.id===S.name)))rows.push(o)}
    sets.push({set:ident(S.name),title:S.title||S.name,fields:fs,merged:false,rows})}
  const types=sets.map(s=>`<EntityType Name="${s.set}"><Key><PropertyRef Name="${ident(K)}"/></Key>${s.fields.map(prop).join('')}${s.title?`<Annotation Term="Common.Label" String="${xml(s.title)}"/>`:''}</EntityType>`);
  const meta=`<?xml version="1.0" encoding="utf-8"?>
<edmx:Edmx Version="4.0" xmlns:edmx="http://docs.oasis-open.org/odata/ns/edmx">
<edmx:Reference Uri="https://oasis-tcs.github.io/odata-vocabularies/vocabularies/Org.OData.Core.V1.xml"><edmx:Include Namespace="Org.OData.Core.V1" Alias="Core"/></edmx:Reference>
<edmx:Reference Uri="https://oasis-tcs.github.io/odata-vocabularies/vocabularies/Org.OData.Measures.V1.xml"><edmx:Include Namespace="Org.OData.Measures.V1" Alias="Measures"/></edmx:Reference>
<edmx:Reference Uri="https://sap.github.io/odata-vocabularies/vocabularies/Common.xml"><edmx:Include Namespace="com.sap.vocabularies.Common.v1" Alias="Common"/></edmx:Reference>
<edmx:DataServices><Schema Namespace="${NS}" xmlns="http://docs.oasis-open.org/odata/ns/edm">
${types.join('\n')}
<EntityContainer Name="Container">${sets.map(s=>`<EntitySet Name="${s.set}" EntityType="${NS}.${s.set}"/>`).join('')}</EntityContainer>
</Schema></edmx:DataServices>
</edmx:Edmx>
`;
  /** @type {Record<string,string>} */
  const files={'$metadata':meta,'index.json':JSON.stringify({'@odata.context':'$metadata',value:sets.map(s=>({name:s.set,kind:'EntitySet',url:s.set+'.json',title:s.title}))},null,1)+'\n'};
  for(const s of sets)files[s.set+'.json']=JSON.stringify({'@odata.context':'$metadata#'+s.set,value:s.rows})+'\n';
  return{files,sets:sets.map(s=>s.set)};
}
/** A row value as OData JSON: blanks are null, lists are strings, yes/no are booleans. @param {Obj} f @param {any} v */
function val(f,v){
  if(blank(v)||(Array.isArray(v)&&!v.length&&f.type!=='array'))return null;
  if(f.type==='array')return(Array.isArray(v)?v:[v]).map(x=>x&&typeof x==='object'?String(x.v??x.name??''):String(x));
  if(f.type==='boolean')return v===true||v==='Yes'||v==='yes'||v===1?true:v===false||v==='No'||v==='no'||v===0?false:null;
  return v;
}
module.exports={toOData,ident};
