/// <reference types="node" />
// The source contract: an OData v4 feed, as the crawler's `openapi --feed` writes it and as merge.js --odata writes it.
//   <dir>/$metadata (or $metadata.xml)  CSDL: entity types (Key, Edm types, Common.Label, Core.Description, Measures.Unit) and the entity container
//   <dir>/<Set>.json                    {"@odata.context": "$metadata#<Set>", "value": [ ...rows ], "@odata.nextLink"?: "<Set>-2.json"}
//   <dir>/index.json                    the service document (optional)
// Provenance is optional and travels as instance annotations in the hdt namespace (docs/source-contract.md):
//   on the set:   "@hdt.meta": {asOf, sources: {title: date}, sourceIds: {id: title}}, "@hdt.provenance": "prov.jsonld[#activity]" (W3C PROV-O,
//                 JSON-LD, relative to the set file), "@hdt.fetch": how the set was fetched (agent, method, endpoints, startedAt, endedAt, records, captures, note)
//   on a row:     "@hdt.sources": [{id, title, url}], "@hdt.checked": "YYYY-MM-DD", "@hdt.disagreeShown": source title or {field: title}
//   on a value:   "<prop>@hdt.claims": [statements], "<prop>@hdt.disagree": [{source, title, value}], "<prop>@hdt.deprecated": true
// readFeed/parseFeed read a feed into fields and plain rows with the annotations set apart; writeFeed writes one.
// Everything here works on text and objects; only readFeed touches the file system.
'use strict';
const {schemaFrom,parseXml}=require('./schema-from.js');

/** @typedef {Record<string, any>} Obj */
/** @typedef {{name:string, type:string, title?:string, description?:string, unit?:string}} Field */
/** @typedef {{row:Obj, props:Record<string,Obj>}} Annotations */
/** @typedef {{set:string, entityType:string, title:string, fields:Field[], primaryKey:string[], rows:Obj[], annotations:Annotations[], meta:Obj, provenance:string|null, fetch:Obj|null, notes:string[], pages:number}} Feed */

/** @type {Record<string,string>} */
const EDM={string:'Edm.String',integer:'Edm.Int64',number:'Edm.Decimal',boolean:'Edm.Boolean',date:'Edm.Date',datetime:'Edm.DateTimeOffset',array:'Collection(Edm.String)'};
const NS='HDT';
const xml=(/** @type {any} */ s)=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
/** An OData identifier: letters, digits and _, not starting with a digit. @param {string} s */
const ident=s=>{const t=String(s).replace(/[^A-Za-z0-9_]/g,'_');return /^[A-Za-z_]/.test(t)?t:'_'+t};

/**
 * Split one page of an entity set into plain rows and their annotations.
 * @param {Obj} page the parsed `<Set>.json` (or an OData response)
 * @returns {{rows:Obj[], annotations:Annotations[], meta:Obj, provenance:string|null, fetch:Obj|null, nextLink:string|null}}
 */
function splitPage(page){
  if(!page||typeof page!=='object'||!Array.isArray(page.value))throw new Error('not an OData entity set: no "value" list');
  const rows=[],annotations=[];
  for(const r of page.value){const o=/** @type {Obj} */ ({}),a=/** @type {Annotations} */ ({row:{},props:{}});
    for(const k of Object.keys(r)){const at=k.indexOf('@');
      if(at<0){o[k]=r[k];continue}
      const p=k.slice(0,at),term=k.slice(at+1);
      if(term.startsWith('odata.'))continue;
      if(!p)a.row[term]=r[k];else(a.props[p]||(a.props[p]={}))[term]=r[k]}
    rows.push(o);annotations.push(a)}
  return{rows,annotations,meta:page['@hdt.meta']||{},provenance:page['@hdt.provenance']||null,fetch:page['@hdt.fetch']||null,nextLink:page['@odata.nextLink']||null};
}

/**
 * The fields of an entity set from its CSDL: Table Schema fields and key, by way of schema-from.js.
 * @param {string} metadata CSDL XML
 * @param {string} [set] entity set name (default: the first in the container)
 */
function setSchema(metadata,set){
  const root=parseXml(metadata),sets=/** @type {any[]} */ ([]);
  const walk=(/** @type {any} */ el)=>{for(const c of el.children){if(c.name.replace(/^.*:/,'')==='EntitySet')sets.push(c);walk(c)}};walk(root);
  const es=set?sets.find(s=>s.attrs.Name===set):sets[0];
  if(!es)throw new Error(set?`$metadata has no entity set "${set}" (found ${sets.map(s=>s.attrs.Name).join(', ')||'none'})`:'$metadata has no entity set');
  const type=String(es.attrs.EntityType||'').replace(/^.*\./,'');
  const r=schemaFrom(metadata,{format:'csdl',entity:type});
  return{set:es.attrs.Name,entityType:type,title:r.title||es.attrs.Name,fields:/** @type {Field[]} */ (r.schema.fields.map(({constraints,...f})=>f)),primaryKey:r.schema.primaryKey,notes:r.notes};
}

/**
 * Read a feed from text.  files: {"$metadata": xml, "<Set>.json": text, ...} (also "$metadata.xml").
 * Follows @odata.nextLink to other files of the map.
 * @param {Record<string,string>} files @param {string} [set] @returns {Feed}
 */
function parseFeed(files,set){
  const metadata=files['$metadata']??files['$metadata.xml'];
  if(metadata==null)throw new Error('the feed has no $metadata');
  const s=setSchema(metadata,set);
  return readPages(s,s.set+'.json',(/** @type {string} */ name)=>{const t=files[name];if(t==null)throw new Error(`the feed has no ${name}`);return t});
}

/** @param {ReturnType<typeof setSchema>} s @param {string} first @param {(name:string)=>string} get @returns {Feed} */
function readPages(s,first,get){
  const rows=/** @type {Obj[]} */ ([]),annotations=/** @type {Annotations[]} */ ([]),seen=new Set();let meta={},provenance=/** @type {string|null} */ (null),fetch=/** @type {Obj|null} */ (null),name=/** @type {string|null} */ (first),pages=0;
  while(name){
    if(seen.has(name))throw new Error(`@odata.nextLink loops back to ${name}`);seen.add(name);
    let page;try{page=JSON.parse(get(name))}catch(e){throw new Error(`${name}: ${/** @type {Error} */ (e).message}`)}
    const p=splitPage(page);pages++;rows.push(...p.rows);annotations.push(...p.annotations);if(pages===1){meta=p.meta;provenance=p.provenance;fetch=p.fetch}
    name=p.nextLink?decodeURIComponent(p.nextLink.split(/[?#]/)[0].replace(/^.*\//,'')):null}
  return{...s,rows,annotations,meta,provenance,fetch,pages};
}

/**
 * Read a feed from disk: a folder (with $metadata or $metadata.xml) or one `<Set>.json` file in it.
 * @param {string} target @param {{set?:string}} [opts] @returns {Feed}
 */
function readFeed(target,opts={}){
  const fs=require('fs'),path=require('path');
  const isDir=fs.statSync(target).isDirectory(),dir=isDir?target:path.dirname(target);
  const mf=['$metadata','$metadata.xml'].map(n=>path.join(dir,n)).find(f=>fs.existsSync(f));
  if(!mf)throw new Error(`${dir}: no $metadata (or $metadata.xml) beside the entity set`);
  const set=opts.set||(isDir?undefined:path.basename(target).replace(/\.json$/i,''));
  const s=setSchema(fs.readFileSync(mf,'utf8'),set);
  return readPages(s,isDir?s.set+'.json':path.basename(target),name=>fs.readFileSync(path.join(dir,name),'utf8'));
}

/** A row value as OData JSON: blanks are null, yes/no are booleans, list items are strings. @param {Field} f @param {any} v */
function odataValue(f,v){
  if(v==null||v==='—'||v===''||(Array.isArray(v)&&!v.length&&f.type!=='array'))return null;
  if(f.type==='array')return(Array.isArray(v)?v:[v]).map(x=>x&&typeof x==='object'?String(x.v??x.name??''):String(x));
  if(f.type==='boolean')return v===true||v==='Yes'||v==='yes'||v===1?true:v===false||v==='No'||v==='no'||v===0?false:null;
  return v;
}

/**
 * Write a feed: $metadata, index.json and one `<Set>.json` per set.
 * Each set's rows are OData-ready objects (property names are made OData identifiers here; keys with "@" are annotations and kept).
 * @param {{set:string, title?:string, fields:Field[], key:string, rows:Obj[], meta?:Obj, provenance?:string}[]} sets
 * @returns {Record<string,string>}
 */
function writeFeed(sets){
  const prop=(/** @type {Field} */ f,/** @type {string} */ K)=>{const t=EDM[f.type||'string']||'Edm.String',ann=[];
    if(f.title)ann.push(`<Annotation Term="Common.Label" String="${xml(f.title)}"/>`);
    if(f.description)ann.push(`<Annotation Term="Core.Description" String="${xml(f.description)}"/>`);
    if(f.unit&&(f.type==='number'||f.type==='integer'))ann.push(`<Annotation Term="Measures.Unit" String="${xml(f.unit)}"/>`);
    const nn=f.name===K?' Nullable="false"':'';
    return ann.length?`<Property Name="${ident(f.name)}" Type="${t}"${nn}>${ann.join('')}</Property>`:`<Property Name="${ident(f.name)}" Type="${t}"${nn}/>`};
  const S=sets.map(s=>({...s,set:ident(s.set)}));
  const types=S.map(s=>`<EntityType Name="${s.set}"><Key><PropertyRef Name="${ident(s.key)}"/></Key>${s.fields.map(f=>prop(f,s.key)).join('')}${s.title?`<Annotation Term="Common.Label" String="${xml(s.title)}"/>`:''}</EntityType>`);
  const meta=`<?xml version="1.0" encoding="utf-8"?>
<edmx:Edmx Version="4.0" xmlns:edmx="http://docs.oasis-open.org/odata/ns/edmx">
<edmx:Reference Uri="https://oasis-tcs.github.io/odata-vocabularies/vocabularies/Org.OData.Core.V1.xml"><edmx:Include Namespace="Org.OData.Core.V1" Alias="Core"/></edmx:Reference>
<edmx:Reference Uri="https://oasis-tcs.github.io/odata-vocabularies/vocabularies/Org.OData.Measures.V1.xml"><edmx:Include Namespace="Org.OData.Measures.V1" Alias="Measures"/></edmx:Reference>
<edmx:Reference Uri="https://sap.github.io/odata-vocabularies/vocabularies/Common.xml"><edmx:Include Namespace="com.sap.vocabularies.Common.v1" Alias="Common"/></edmx:Reference>
<edmx:DataServices><Schema Namespace="${NS}" xmlns="http://docs.oasis-open.org/odata/ns/edm">
${types.join('\n')}
<EntityContainer Name="Container">${S.map(s=>`<EntitySet Name="${s.set}" EntityType="${NS}.${s.set}"/>`).join('')}</EntityContainer>
</Schema></edmx:DataServices>
</edmx:Edmx>
`;
  /** @type {Record<string,string>} */
  const files={'$metadata':meta,'index.json':JSON.stringify({'@odata.context':'$metadata',value:S.map(s=>({name:s.set,kind:'EntitySet',url:s.set+'.json',title:s.title||s.set}))},null,1)+'\n'};
  for(const s of S){const page=/** @type {Obj} */ ({'@odata.context':'$metadata#'+s.set});if(s.meta)page['@hdt.meta']=s.meta;if(s.provenance)page['@hdt.provenance']=s.provenance;
    page.value=s.rows.map(r=>{const o=/** @type {Obj} */ ({});for(const k of Object.keys(r)){const at=k.indexOf('@');o[at<0?ident(k):at?ident(k.slice(0,at))+k.slice(at):k]=r[k]}return o});
    files[s.set+'.json']=JSON.stringify(page)+'\n'}
  return files;
}

module.exports={parseFeed,readFeed,writeFeed,splitPage,setSchema,odataValue,ident};
