/// <reference types="node" />
// Draft a spec from rows: node build.js --init data.json > spec.json
// Each key becomes a column with flags guessed from its values (number, whole number, year, date, yes/no, list, choice, long text,
// source links); the first key whose values are unique becomes the identity column. The draft is a start: review the labels,
// add notes, sources and meta, then build. What was guessed is returned as `notes` (printed to stderr by build.js).
'use strict';
const ISO_D=/^\d{4}(-\d{2}(-\d{2}([T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?)?)?$/;
const BOOL=/^(true|false|yes|no|y|n|on|off)$/i;
const blank=(/** @type {any} */ v)=>v==null||v===''||v==='—'||(Array.isArray(v)&&!v.length);
/** "max_speed", "maxSpeed", "max-speed" -> "Max Speed" */
const label=(/** @type {string} */ k)=>k.replace(/([a-z0-9])([A-Z])/g,'$1 $2').replace(/[_\-.]+/g,' ').trim().replace(/\s+/g,' ').replace(/(^|\s)\S/g,c=>c.toUpperCase());
const isSrc=(/** @type {any} */ v)=>Array.isArray(v)&&v.length>0&&v.every(x=>x&&typeof x==='object'&&typeof x.n==='string');
const SKIP=new Set(['dis','disShown','claims','chk','note']);

/**
 * @param {Record<string,any>[]} rows
 * @param {{name?: string}} [o]
 * @returns {{spec: any, notes: string[]}}
 */
function draftSpec(rows,o={}){
  if(!Array.isArray(rows)||!rows.length||!rows.every(r=>r&&typeof r==='object'&&!Array.isArray(r)))throw new Error('data: a non-empty list of row objects is needed');
  const keys=/** @type {string[]} */ ([]),seen=new Set();
  for(const r of rows)for(const k of Object.keys(r))if(!seen.has(k)&&!SKIP.has(k)){seen.add(k);keys.push(k)}
  const notes=/** @type {string[]} */ ([]),cols=/** @type {any[]} */ ([]),n=rows.length;
  for(const k of keys){
    const vals=rows.map(r=>r[k]),v=vals.filter(x=>!blank(x)),c=/** @type {any} */ ({k,l:label(k)});let why='text';
    if(!v.length){why='always blank';c.dh=1}
    else if(v.every(isSrc)||(k==='src'&&v.every(Array.isArray))){c.src=1;why='source links'}
    else if(v.every(Array.isArray)){c.list=1;const items=new Set(v.flat().map(x=>x&&typeof x==='object'?x.v??x.name:x));if(items.size<=30){c.sel=1;why=`list, ${items.size} distinct items (choice filter)`}else why='list'}
    else if(v.every(x=>typeof x==='number')){c.n=1;
      if(v.every(Number.isInteger)){c.int=1;why='whole number';if(/year|^yr$|^id$|_id$/i.test(k)||v.every(x=>x>=1800&&x<=2100)){c.group=false;why+=', no thousands separator'}}
      else{const d=Math.min(3,Math.max(...v.map(x=>(String(x).split('.')[1]||'').length)));if(d!==1){c.dec=d}why='number'+(d!==1?`, ${d} decimals`:'')}
      if(/price|cost|revenue|amount|salary|usd|eur|money/i.test(k)){c.money=1;why+=', money (check the currency)'}}
    else if(v.every(x=>typeof x==='boolean'||(typeof x==='string'&&BOOL.test(x.trim())))){c.bool=1;why='yes/no'}
    else if(v.every(x=>typeof x==='string'&&ISO_D.test(x.trim()))){c.date=1;why='date'}
    else{const s=v.map(String),d=new Set(s),long=s.some(x=>x.length>80);
      if(long){c.wide=1;why='long text';if(s.reduce((a,x)=>a+x.length,0)/s.length>120){c.dh=1;why+=', hidden by default'}}
      else if(d.size<=30&&d.size<n/2){c.sel=1;why=`${d.size} distinct values (choice filter)`}
      else if(/^https?:\/\//i.test(s[0])&&s.every(x=>/^https?:\/\//i.test(x))){why='addresses: consider link: on another column, or img: for pictures'}}
    if(v.length<vals.length&&!c.dh)why+=`, ${vals.length-v.length} blank`;
    cols.push(c);notes.push(`${k}: ${why}`);
  }
  const uniq=(/** @type {string} */ k)=>new Set(rows.map(r=>JSON.stringify(r[k]))).size===n&&rows.every(r=>!blank(r[k]));
  const idc=cols.filter(c=>!c.src&&!c.list&&!c.dh);
  let ids=[(idc.find(c=>uniq(c.k)&&!c.n)||idc.find(c=>uniq(c.k))||{}).k].filter(Boolean);
  if(!ids.length){for(let i=0;i<idc.length&&!ids.length;i++)for(let j=i+1;j<idc.length;j++){const a=idc[i].k,b=idc[j].k;if(new Set(rows.map(r=>JSON.stringify([r[a],r[b]]))).size===n){ids=[a,b];break}}}
  if(!ids.length){ids=[keys[0]];notes.push(`idCols: no key or pair of keys is unique; set config.idCols (or add an id field) before building`)}
  else notes.push(`idCols: ${ids.join(', ')} (unique in every row)`);
  // move the identity columns first
  cols.sort((a,b)=>(ids.includes(b.k)?1:0)-(ids.includes(a.k)?1:0));
  // more than 12 columns: tags by shared key prefix (speed_max, speed_avg -> "Speed")
  if(cols.length>12){const pre=/** @type {Record<string,string[]>} */ ({});
    for(const c of cols){const m=c.k.match(/^([a-z]+)[_A-Z]/);if(m&&!ids.includes(c.k))(pre[m[1]]=pre[m[1]]||[]).push(c.k)}
    for(const[p,ks]of Object.entries(pre))if(ks.length>=2){for(const c of cols)if(ks.includes(c.k))c.tags=[label(p)];notes.push(`tag ${label(p)}: ${ks.join(', ')}`)}}
  const name=String(o.name||'table').replace(/[^\w-]+/g,'-').replace(/^-+|-+$/g,'')||'table';
  const hasSrc=cols.some(c=>c.src);
  const spec={title:label(name),subtitle:'{count} rows',notes:'Draft spec made by build.js --init: write what the table shows, where the data came from and what any colours or statuses mean.',
    config:{key:name,idCols:ids,fileName:name,rowNoun:'rows'},cols,
    ...(hasSrc?{meta:{asOf:new Date().toISOString().slice(0,10),sources:{}}}:{})};
  if(hasSrc)notes.push('meta: fill sources with {name: fetch date} for the per-row Last Checked column');
  return{spec,notes};
}
module.exports={draftSpec,label};
