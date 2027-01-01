/// <reference types="node" />
// The source contract: an OData v4 feed, as the crawler's `openapi --feed` writes it and as merge.js --odata writes it.
//   <dir>/$metadata (or $metadata.xml)  CSDL: entity types (Key, Edm types, Common.Label, Core.Description, Measures.Unit) and the entity container
//   <dir>/<Set>.json                    {"@odata.context": "$metadata#<Set>", "value": [ ...rows ], "@odata.nextLink"?: "<Set>-2.json"}
//   <dir>/index.json                    the service document (optional)
// fromRecords turns a source's records (an extract snapshot) into such a feed.
// Provenance is optional and travels as instance annotations in the hdt namespace (docs/source-contract.md):
//   on the set:   "@hdt.meta": {asOf, sources: {title: date}, sourceIds: {id: title}}, "@hdt.provenance": "prov.jsonld[#activity]" (W3C PROV-O,
//                 JSON-LD, relative to the set file), "@hdt.fetch": how the set was fetched (agent, method, endpoints, startedAt, endedAt, records, captures, note),
//                 "@hdt.convert": the software that turned fetched records into this set ({agent {name, version, url}, records})
//   on a row:     "@hdt.sources": [{id, title, url}], "@hdt.checked": "YYYY-MM-DD", "@hdt.disagreeShown": source title or {field: title}
//   on a value:   "<prop>@hdt.claims": [statements], "<prop>@hdt.disagree": [{source, title, value}], "<prop>@hdt.deprecated": true, "<prop>@hdt.items": [{url, note} or null per list item]
// readFeed/parseFeed read a feed into fields and plain rows with the annotations set apart; writeFeed writes one.
// Everything here works on text and objects; only readFeed touches the file system.
'use strict';
const {schemaFrom,parseXml}=require('./schema-from.js');

/** @typedef {Record<string, any>} Obj */
/** @typedef {{name:string, type:string, title?:string, description?:string, unit?:string}} Field */
/** @typedef {{row:Obj, props:Record<string,Obj>}} Annotations */
/** @typedef {{set:string, entityType:string, title:string, fields:Field[], primaryKey:string[], rows:Obj[], annotations:Annotations[], meta:Obj, provenance:string|null, fetch:Obj|null, convert:Obj|null, notes:string[], pages:number}} Feed */

/** @type {Record<string,string>} */
const EDM={string:'Edm.String',integer:'Edm.Int64',number:'Edm.Decimal',boolean:'Edm.Boolean',date:'Edm.Date',datetime:'Edm.DateTimeOffset',array:'Collection(Edm.String)'};
const NS='HDT';
const xml=(/** @type {any} */ s)=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
/** An OData identifier: letters, digits and _, not starting with a digit. @param {string} s */
const ident=s=>{const t=String(s).replace(/[^A-Za-z0-9_]/g,'_');return /^[A-Za-z_]/.test(t)?t:'_'+t};

/**
 * Split one page of an entity set into plain rows and their annotations.
 * @param {Obj} page the parsed `<Set>.json` (or an OData response)
 * @returns {{rows:Obj[], annotations:Annotations[], meta:Obj, provenance:string|null, fetch:Obj|null, convert:Obj|null, nextLink:string|null}}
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
  return{rows,annotations,meta:page['@hdt.meta']||{},provenance:page['@hdt.provenance']||null,fetch:page['@hdt.fetch']||null,convert:page['@hdt.convert']||null,nextLink:page['@odata.nextLink']||null};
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
  const rows=/** @type {Obj[]} */ ([]),annotations=/** @type {Annotations[]} */ ([]),seen=new Set();let meta={},provenance=/** @type {string|null} */ (null),fetch=/** @type {Obj|null} */ (null),convert=/** @type {Obj|null} */ (null),name=/** @type {string|null} */ (first),pages=0;
  while(name){
    if(seen.has(name))throw new Error(`@odata.nextLink loops back to ${name}`);seen.add(name);
    let page;try{page=JSON.parse(get(name))}catch(e){throw new Error(`${name}: ${/** @type {Error} */ (e).message}`)}
    const p=splitPage(page);pages++;rows.push(...p.rows);annotations.push(...p.annotations);if(pages===1){meta=p.meta;provenance=p.provenance;fetch=p.fetch;convert=p.convert}
    name=p.nextLink?decodeURIComponent(p.nextLink.split(/[?#]/)[0].replace(/^.*\//,'')):null}
  return{...s,rows,annotations,meta,provenance,fetch,convert,pages};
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
 * @param {{set:string, title?:string, fields:Field[], key:string, rows:Obj[], meta?:Obj, provenance?:string, fetch?:Obj, convert?:Obj}[]} sets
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
  for(const s of S){const page=/** @type {Obj} */ ({'@odata.context':'$metadata#'+s.set});if(s.meta)page['@hdt.meta']=s.meta;if(s.provenance)page['@hdt.provenance']=s.provenance;if(s.fetch)page['@hdt.fetch']=s.fetch;if(s.convert)page['@hdt.convert']=s.convert;
    page.value=s.rows.map(r=>{const o=/** @type {Obj} */ ({});for(const k of Object.keys(r)){const at=k.indexOf('@');o[at<0?ident(k):at?ident(k.slice(0,at))+k.slice(at):k]=r[k]}return o});
    files[s.set+'.json']=JSON.stringify(page)+'\n'}
  return files;
}

// ---- Records to a feed ----
const DATETIME=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/;
const isObj=(/** @type {any} */ v)=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const scalar=(/** @type {any} */ v)=>v===null||typeof v!=='object';
const blank=(/** @type {any} */ v)=>v===null||v===undefined||v===''||(Array.isArray(v)&&!v.length);
const kind=(/** @type {any} */ v)=>typeof v==='number'?'number':typeof v==='boolean'?'boolean':'text';
/** The type that fits every value of a property. @param {any[]} values */
function typeOf(values){
  const vs=values.filter(v=>v!==null&&v!==undefined);
  if(!vs.length)return'string';
  if(vs.some(Array.isArray))return'array';
  if(vs.every(v=>typeof v==='boolean'))return'boolean';
  if(vs.every(v=>typeof v==='number'))return vs.every(Number.isInteger)?'integer':'number';
  if(vs.every(v=>typeof v==='string'&&DATETIME.test(v)))return'datetime';
  return'string';
}
/** A value as its column's declared type, or undefined when it can't be that without changing it. @param {string} type @param {any} v */
function asType(type,v){
  if(v===null||v===undefined)return null;
  if(type==='array')return Array.isArray(v)?v:[v];
  if(Array.isArray(v))return undefined;
  if(type==='number'||type==='integer'){if(v==='')return null;
    const n=typeof v==='number'?v:typeof v==='string'&&/^\s*-?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?\s*$/.test(v)?Number(v):NaN;
    return Number.isFinite(n)&&(type==='number'||Number.isInteger(n))?n:undefined}
  if(type==='boolean')return v===''?null:typeof v==='boolean'?v:undefined;
  if(type==='date'||type==='datetime')return v===''?null:typeof v==='string'&&!isNaN(Date.parse(v))?v:undefined;
  return typeof v==='string'?v:String(v);
}
/**
 * One record's scalar leaves as parent_child names (three levels). Lists of scalars are kept, and a list of objects becomes
 * one list per member. What does not fit is added to `left`.
 * @param {Obj} rec @param {Obj} out @param {Map<string,string>} from property name -> path @param {Set<string>} left
 * @param {Set<string>} parents names that were expanded into child properties @param {string[]} [prefix]
 */
function flatten(rec,out,from,left,parents,prefix=[]){
  const put=(/** @type {string[]} */ path,/** @type {any} */ v)=>{const k=ident(path.join('_')),p=path.join('.'),was=from.get(k);
    if(was!==undefined&&was!==p)throw new Error(`"${was}" and "${p}" both flatten to the property ${k}: rename one of them`);
    from.set(k,p);out[k]=v};
  for(const[k,v]of Object.entries(rec)){const path=[...prefix,k];
    if(isObj(v)){if(prefix.length<2){parents.add(ident(path.join('_')));flatten(v,out,from,left,parents,path)}else left.add(`${path.join('.')}: left out, nested more than three levels`)}
    else if(Array.isArray(v)&&!v.every(scalar)){
      if(!v.every(isObj)){left.add(`${path.join('.')}: left out, a list of both values and objects or lists`);continue}
      parents.add(ident(path.join('_')));
      for(const m of new Set(v.flatMap(o=>Object.keys(o)))){
        if(!v.every(o=>scalar(o[m]??null))){left.add(`${[...path,m].join('.')}: left out, nested inside a list`);continue}
        const items=v.map(o=>o[m]).filter(x=>x!==null&&x!==undefined);put([...path,m],items.length?items:null)}}
    else put(path,v)}
}
/**
 * A source's records (the `records` of an extract snapshot) as a one-set feed.
 * Types are inferred from all rows and a declared field's type wins. Columns, keys and names are never split or blanked:
 * a column mixing kinds of value is text and is reported in `notes`, and a value that does not fit a declared type is an error.
 * @param {Obj[]|Record<string,Obj>} records a list of records, or with `keyed` an object of records by id
 * @param {object} opts
 * @param {string} opts.set entity set name
 * @param {string} opts.key the record id that is the feed's Key
 * @param {boolean} [opts.keyed] records is an object by id; the id becomes the `key` property
 * @param {boolean} [opts.numbered] no unique id: `key` is the record's 1-based position
 * @param {string} [opts.title]
 * @param {Partial<Field>[]} [opts.fields] declared fields, by property name ({name, type?, title?, description?, unit?})
 * @param {Record<string,string>} [opts.units] UCUM units of number properties, by property name
 * @param {Obj} [opts.fetch] how the records were fetched (the snapshot's `fetch`): "@hdt.fetch"
 * @param {{name:string, version?:string, url?:string}} [opts.agent] the software recorded as converting (default: this package)
 * @returns {{files:Record<string,string>, fields:Field[], notes:string[]}}
 */
function fromRecords(records,opts){
  const{set,key,keyed,numbered,title,units={},fetch}=opts||/** @type {any} */ ({});
  if(!set||!key)throw new Error('fromRecords: set and key are required');
  if(keyed?!isObj(records):!Array.isArray(records))throw new Error(`fromRecords: records must be ${keyed?'an object of records by id':'a list'}`);
  const K=ident(key),left=/** @type {Set<string>} */ (new Set()),from=/** @type {Map<string,string>} */ (new Map()),parents=/** @type {Set<string>} */ (new Set());
  const list=/** @type {any[]} */ (keyed?Object.entries(records).map(([id,r])=>({[key]:id,...r})):records);
  const flat=list.map((r,i)=>{if(!isObj(r))throw new Error(`fromRecords: record ${i+1} is not an object`);
    const o=/** @type {Obj} */ (numbered?{[K]:i+1}:{});flatten(r,o,from,left,parents);return o});
  // a null or empty list where other records hold an object (or a list of them) is that property's blank, not a column of its own
  for(const n of parents)if(flat.every(r=>blank(r[n])))for(const r of flat)delete r[n];
  const names=/** @type {string[]} */ ([...new Set(flat.flatMap(r=>Object.keys(r)))]);
  const declared=new Map((opts.fields||[]).map(f=>[ident(String(f.name)),f]));
  for(const n of declared.keys())if(!names.includes(n))names.push(n);
  if(flat.length&&!names.includes(K))throw new Error(`${set}: no key property ${K}`);
  if(!names.includes(K))names.push(K);
  const ids=new Set();
  for(const r of flat){const id=r[K];
    if(blank(id))throw new Error(`${set}: a record has no ${K}`);
    if(ids.has(String(id)))throw new Error(`${set}: ${K} ${id} is not unique`);
    ids.add(String(id))}
  const notes=[...left];
  const fields=/** @type {Field[]} */ ([K,...names.filter(n=>n!==K)].map(n=>{
    const values=flat.map(r=>r[n]??null),d=declared.get(n)||{},type=d.type||typeOf(values);
    if(values.every(blank))notes.push(`${n}: blank in every row`);
    else if(!d.type){const kinds=[...new Set(values.flat().filter(v=>!blank(v)).map(kind))];
      if(kinds.length>1)notes.push(`${n}: mixes ${kinds.sort().join(' and ')}, ${type==='array'?'kept as they are':'written as text'}`)}
    const unit=d.unit||units[n],{name,type:_,unit:__,...rest}=d;
    return{name:n,type,...rest,...(unit&&(type==='number'||type==='integer')?{unit}:{})}}));
  const types=new Map(fields.map(f=>[f.name,f.type]));
  const rows=flat.map(r=>{const o=/** @type {Obj} */ ({});
    for(const[k,v]of Object.entries(r)){const t=/** @type {string} */ (types.get(k)),x=asType(t,v);
      if(x===undefined)throw new Error(`${set}: ${K} ${r[K]}: ${k} is declared ${t} but holds ${JSON.stringify(v)}`);
      o[k]=x}
    return o});
  const agent=opts.agent||{name:'html-data-table/feed',version:require('./package.json').version,url:'https://github.com/ddonnelly19/html-data-table'};
  const files=writeFeed([{set,title,fields,key:K,rows,...(fetch?{fetch}:{}),convert:{agent,records:rows.length}}]);
  return{files,fields,notes:notes.sort()};
}

module.exports={fromRecords,parseFeed,readFeed,writeFeed,splitPage,setSchema,odataValue,ident};
