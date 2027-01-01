/// <reference types="node" />
// A feed (the source contract, packages/feed/feed.js) as the spec and rows build.js takes. This is the one place the table
// reads source data: a crawler feed of one API, or the feed merge.js writes for several sources.
//   columns: one per property in $metadata order. Edm types set n, int, bool, date and list; Common.Label is the label,
//            Core.Description the tip, Measures.Unit (UCUM) the unit symbol. A Sources column is added when rows carry @hdt.sources.
//   rows:    the property values (null becomes the table's blank) plus the hdt annotations, read back into the row fields
//            the page shows provenance from: claims, src, chk, dis, disShown and the status note.
//   view:    optional presentation the feed does not carry: {title, subtitle, notes, links, config, meta,
//            cols: [{k, ...column flags}]}. A view column is laid over the feed column with the same k ({k, column: false}
//            drops it); view columns the feed has no property for are added at the end.
'use strict';
const {symbol}=/** @type {any} */ (require('../feed/mapping.js'));
const {ident}=require('../feed/feed.js');

/** @typedef {Record<string, any>} Obj */
/** @typedef {import('../feed/feed.js').Feed} Feed */

/** A label from a property name: snake_case and camelCase become words. @param {string} s */
const words=s=>s.replace(/_/g,' ').replace(/([a-z])([A-Z])/g,'$1 $2').replace(/\b\w/g,c=>c.toUpperCase()).trim();
/** The table's blank for a field type (merge.js uses the same). @param {string} [t] */
const blankOf=t=>t==='number'||t==='integer'?null:t==='array'?[]:'—';

/**
 * @param {Feed} feed
 * @param {Obj} [view]
 * @returns {{spec: Obj, rows: Obj[]}}
 */
function fromFeed(feed,view={}){
  const V=/** @type {Obj[]} */ (view.cols||[]),byIdent=new Map(V.map(c=>[ident(c.k),c.k]));
  const nameOf=(/** @type {string} */ p)=>byIdent.get(p)??p;
  const fields=feed.fields.map(f=>({...f,k:nameOf(f.name)}));
  const hasSrc=feed.annotations.some(a=>a.row['hdt.sources']);
  /** @type {Obj[]} */
  const cols=[];
  for(const f of fields){const c=/** @type {Obj} */ ({k:f.k,l:f.title||(f.name===f.k?words(f.name):f.k)});
    if(f.type==='number'||f.type==='integer')c.n=1;if(f.type==='integer')c.int=1;if(f.type==='boolean')c.bool=1;if(f.type==='date'||f.type==='datetime')c.date=1;if(f.type==='array')c.list=1;
    if(f.description)c.tip=f.description;
    if(f.unit&&symbol(f.unit))c.unit=symbol(f.unit);
    const o=V.find(x=>x.k===f.k);
    if(o){const{column,...rest}=o;if(column===false)continue;Object.assign(c,rest);if(c.src)delete c.list;if(c.unit===false)delete c.unit}
    cols.push(c)}
  for(const o of V){if(o.column===false||cols.some(c=>c.k===o.k))continue;cols.push({...o})}
  if(hasSrc&&!cols.some(c=>c.src))cols.push({k:'src',l:'Sources',src:1});
  const K=nameOf(feed.primaryKey[0]||fields[0].name);
  const config=view.config||{key:feed.set.toLowerCase(),idCols:[K],fileName:feed.set};
  const rows=feed.rows.map((/** @type {Obj} */ r,i)=>{const a=feed.annotations[i],o=/** @type {Obj} */ ({});
    for(const f of fields){const v=r[f.name];o[f.k]=v==null?blankOf(f.type):v}
    const claims=/** @type {Obj} */ ({}),dis=/** @type {Obj} */ ({});
    for(const[p,t]of Object.entries(a.props)){const k=nameOf(p);
      if(t['hdt.claims'])claims[k]=t['hdt.claims'];
      if(Array.isArray(t['hdt.items'])&&Array.isArray(o[k]))o[k]=o[k].map((/** @type {any} */ v,/** @type {number} */ j)=>{const x=t['hdt.items'][j];return x?{v:v&&typeof v==='object'?v.v:v,...x}:v});  // list items keep their links
      if(t['hdt.disagree'])dis[k]=t['hdt.disagree'].map((/** @type {Obj} */ x)=>({s:x.title??x.source,id:x.source,v:x.value}))}
    const R=a.row;
    if(R['hdt.sources'])o.src=R['hdt.sources'].map((/** @type {Obj} */ s)=>({n:s.title??s.id,u:s.url,id:s.id}));
    if(R['hdt.checked'])o.chk=R['hdt.checked'];
    if(Object.keys(claims).length)o.claims=claims;
    if(Object.keys(dis).length){o.dis=dis;if(R['hdt.disagreeShown']!=null)o.disShown=R['hdt.disagreeShown']}
    if(R['hdt.statusNote']!=null)o.note=R['hdt.statusNote'];
    return o});
  /** @type {Obj} */
  const spec={title:view.title||feed.title||feed.set,subtitle:view.subtitle??'',notes:view.notes??'',config,cols};
  if(view.links)spec.links=view.links;
  const meta=Object.assign({},view.meta||feed.meta);
  if(feed.fetch&&meta.fetch==null){meta.fetch=feed.fetch;  // shown beside the data date
    const end=String(feed.fetch.endedAt||feed.fetch.startedAt||'');if(!meta.asOf&&/^\d{4}-\d{2}-\d{2}/.test(end)){meta.asOf=end.slice(0,10);meta.sources={[feed.title||feed.set]:meta.asOf}}}
  if(feed.provenance&&meta.provenance==null&&/^https?:/i.test(feed.provenance))meta.provenance=feed.provenance;  // a relative link only works beside the feed
  if(Object.keys(meta).length)spec.meta=meta;
  return{spec,rows};
}
module.exports={fromFeed};
