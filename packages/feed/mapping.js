// Source mapping that runs in Node and in the page: units (UCUM), JSON Pointer, CSV / NDJSON / JSON text, one value mapped by
// an x-map entry, and mapRows for a run-time source (CONFIG.source in the table). No Node APIs. merge.js (sources into one table)
// and the table page (live rows from a URL) both use it, so the same mapping gives the same rows.
(function(/** @type {any} */ root,/** @type {() => any} */ factory){if(typeof module==="object"&&module.exports)module.exports=factory();else root.HDTMapping=factory()})(typeof self!=="undefined"?self:this,function(){
// ---- Units: UCUM codes, factor to the dimension's base unit ----
/** @type {Record<string,{d:string,f?:number}>} */
const UNITS={};
/** @param {string} d @param {Record<string,number>} m */
const dim=(d,m)=>{for(const[u,f]of Object.entries(m))UNITS[u]={d,f}};
dim('mass',{kg:1,g:1e-3,t:1000,'[lb_av]':0.45359237,'[oz_av]':0.028349523125});
dim('length',{m:1,km:1000,cm:0.01,mm:0.001,'[mi_i]':1609.344,'[yd_i]':0.9144,'[ft_i]':0.3048,'[in_i]':0.0254});
dim('speed',{'m/s':1,'km/h':1/3.6,'[mi_i]/h':0.44704,'[kn_i]':1852/3600});
dim('acceleration',{'m/s2':1,'[g]':9.80665});
dim('power',{W:1,kW:1000,'[HP]':745.6998715822702});
dim('torque',{'N.m':1,'[lbf_av].[ft_i]':1.3558179483314004});
dim('time',{s:1,ms:0.001,min:60,h:3600,d:86400});
dim('volume',{m3:1,L:0.001,cm3:1e-6,'[gal_us]':0.003785411784});
dim('pressure',{Pa:1,kPa:1000,bar:1e5,'[psi]':6894.757293168});
dim('fraction',{'%':0.01,'1':1});
/** @type {Record<string,number[]>} */
const TEMP={Cel:[1,273.15],'[degF]':[5/9,273.15-32*5/9],K:[1,0]};
for(const u in TEMP)UNITS[u]={d:'temperature'};
// Common spellings accepted for the UCUM codes
/** @type {Record<string,string>} */
const ALIAS={lb:'[lb_av]',lbs:'[lb_av]',oz:'[oz_av]',mi:'[mi_i]',yd:'[yd_i]',ft:'[ft_i]',in:'[in_i]',mph:'[mi_i]/h',kph:'km/h',kmh:'km/h',
  kn:'[kn_i]',kt:'[kn_i]','m/s²':'m/s2',g0:'[g]',hp:'[HP]',bhp:'[HP]',Nm:'N.m','N·m':'N.m','N m':'N.m','N-m':'N.m',
  'lb·ft':'[lbf_av].[ft_i]','lb-ft':'[lbf_av].[ft_i]','lb ft':'[lbf_av].[ft_i]',lbft:'[lbf_av].[ft_i]','ft·lb':'[lbf_av].[ft_i]','ft-lb':'[lbf_av].[ft_i]',
  sec:'s','m³':'m3',l:'L',cc:'cm3',gal:'[gal_us]',psi:'[psi]','°C':'Cel',C:'Cel',degC:'Cel','°F':'[degF]',F:'[degF]',degF:'[degF]',ratio:'1'};
/** @param {any} u @returns {string|null} */
const unit=u=>u==null?null:UNITS[u]?u:ALIAS[u]||null;
// How a UCUM code is shown in the page ('' shows no unit); codes not listed show as written
/** @type {Record<string,string>} */
const SYMBOL={'[lb_av]':'lb','[oz_av]':'oz','[mi_i]':'mi','[yd_i]':'yd','[ft_i]':'ft','[in_i]':'in','[mi_i]/h':'mph','[kn_i]':'kn','m/s2':'m/s²',
  '[g]':'g','[HP]':'hp','N.m':'N·m','[lbf_av].[ft_i]':'lb·ft',m3:'m³',cm3:'cm³','[gal_us]':'gal','[psi]':'psi',Cel:'°C','[degF]':'°F','1':''};
/** @param {any} u @returns {string} */
const symbol=u=>{const c=unit(u)||u;return c in SYMBOL?SYMBOL[c]:c};
/** @param {number} v @param {any} from @param {any} to @returns {number} */
function convert(v,from,to){
  const a=/** @type {string} */ (unit(from)),b=/** @type {string} */ (unit(to));if(a===b)return v;
  if(UNITS[a].d==='temperature'){const[fa,oa]=TEMP[a],[fb,ob]=TEMP[b];return(v*fa+oa-ob)/fb}
  return v*(/** @type {number} */ (UNITS[a].f))/(/** @type {number} */ (UNITS[b].f));
}

// ---- JSON Pointer (RFC 6901); "@key" is the record's key in its file (object property or array index) ----
/** @param {string} p @returns {string[]} */
const seg=p=>p===''?[]:p.slice(1).split('/').map(s=>s.replace(/~1/g,'/').replace(/~0/g,'~'));
/** @param {any[]} segs @returns {string} */
const ptr=segs=>segs.map(s=>'/'+String(s).replace(/~/g,'~0').replace(/\//g,'~1')).join('');
/** @typedef {{key?:any, v:any}} Rec */
/** @param {Rec} rec @param {string} p @returns {any} */
function get(rec,p){
  if(p==='@key')return rec.key;
  /** @type {any} */ let o=rec.v;for(const s of seg(p)){if(o==null||typeof o!=='object')return undefined;o=o[s]}return o;
}
// getAll: a pointer with "*" segments matches every element (array item or object property) at that level; returns the values found
/** @param {Rec} rec @param {string} p @returns {any[]} */
function getAll(rec,p){
  if(!p.includes('*'))return[get(rec,p)];
  /** @type {any[]} */ let cur=[rec.v];for(const s of seg(p)){/** @type {any[]} */ const nx=[];for(const o of cur){if(o==null||typeof o!=='object')continue;if(s==='*')nx.push(...Object.values(o));else nx.push(o[s])}cur=nx}
  return cur;
}
// "*" matches within one level, "**" any number of levels
/** @param {string} g @returns {RegExp} */
const glob=g=>new RegExp('^'+g.split('/').slice(1).map(x=>x==='**'?'(?:/[^/]*)*':'/'+x.replace(/[.+?^${}()|[\]\\]/g,'\\$&').replace(/\*/g,'[^/]*')).join('')+'$');

// CSV with a Frictionless dialect: {delimiter, quoteChar, header}. With no delimiter given, a first line without a comma but with a
// semicolon or a tab is read with that. An unterminated quote is an error (with its line), not a silently swallowed rest of file.
/** @param {string} text @param {{delimiter?:string, quoteChar?:string, header?:boolean}} [dialect] @returns {Record<string,string>[]} */
function parseCSV(text,dialect){
  const D=dialect||{},first=text.slice(0,text.search(/\r?\n|$/));
  const dl=D.delimiter||(!first.includes(',')&&first.includes(';')?';':!first.includes(',')&&first.includes('\t')?'\t':','),qc=D.quoteChar||'"';
  /** @type {string[][]} */ const rows=[];/** @type {string[]} */ let row=[],f='',q=false,line=1,qLine=0;
  for(let i=0;i<text.length;i++){const c=text[i];
    if(c==='\n')line++;
    if(q){if(c===qc){if(text[i+1]===qc){f+=qc;i++}else q=false}else f+=c}
    else if(c===qc){q=true;qLine=line}else if(c===dl){row.push(f);f=''}
    else if(c==='\n'||c==='\r'){if(c==='\r'&&text[i+1]==='\n'){i++;line++}row.push(f);f='';if(row.length>1||row[0]!=='')rows.push(row);row=[]}
    else f+=c}
  if(q)throw new Error(`CSV: a quote opened on line ${qLine} is never closed`);
  if(f!==''||row.length){row.push(f);rows.push(row)}
  if(D.header===false){const n=Math.max(0,...rows.map(r=>r.length));return rows.map(r=>Object.fromEntries(Array.from({length:n},(_,i)=>[String(i+1),r[i]??''])))}
  const[h=[],...rest]=rows;return rest.map(r=>Object.fromEntries(h.map((k,i)=>[k.replace(/^﻿/,''),r[i]??''])));
}
/** @param {any} data @param {string} [p] @returns {Rec[]} */
function records(data,p){
  const o=p?get({v:data},p):data;
  if(Array.isArray(o))return o.map((v,i)=>({key:i,v}));
  if(o&&typeof o==='object')return Object.entries(o).map(([key,v])=>({key,v}));
  throw new Error('x-records '+JSON.stringify(p||'')+' is not an array or object');
}
/** @param {any} v @param {string[]} missing @returns {boolean} */
const isBlank=(v,missing)=>v==null||(typeof v==='string'&&missing.includes(v.trim()))||(typeof v==='number'&&!isFinite(v));
/** @param {any} v @returns {number|null} */
function num(v){
  if(typeof v==='number')return v;if(typeof v==='boolean')return null;
  const m=String(v).replace(/[,  _]/g,'').match(/[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?/i);return m?Number(m[0]):null;
}
const TRUE=/^(true|yes|y|1|on)$/i,FALSE=/^(false|no|n|0|off)$/i;
/** @param {any} m @returns {any} */
const norm=m=>typeof m==='string'?{from:m}:m;
// Returns {v, f, raw} or {blank, issue}
/** @typedef {{missing:string[], lookups:Record<string,any>}} MapCtx */
/** @typedef {{type?:string, unit?:string, trueValues?:any, falseValues?:any}} MapField */
/** @typedef {{v?:any, f?:string|null, raw?:any, blank?:number, issue?:string}} MapResult */
/** @param {any} m @param {Rec} rec @param {MapField} field @param {MapCtx} ctx @returns {MapResult} */
function mapValue(m,rec,field,ctx){
  /** @type {any} */ let raw;/** @type {string|null} */ let f=null;
  if('const' in m)raw=m.const;
  else if(m.template){const used=/** @type {string[]} */ ([]);raw=m.template.replace(/\{([^}]*)\}/g,(/** @type {string} */ _,/** @type {string} */ p)=>{const x=get(rec,p);used.push(p);return isBlank(x,ctx.missing)?'':String(x)}).replace(/\s+/g,' ').trim();f=used.join(' ')}
  else for(const p of(/** @type {string[]} */ ([])).concat(m.from)){
    // "*" in the pointer: every non-blank match is an item of an array field; other fields take the first match
    if(p.includes('*')){const xs=getAll(rec,p).filter(x=>!isBlank(x,ctx.missing));if(xs.length){raw=field.type==='array'?xs:xs[0];f=p;break}continue}
    const x=get(rec,p);if(!isBlank(x,ctx.missing)){raw=x;f=p;break}}
  if(isBlank(raw,ctx.missing)||(m.missing&&m.missing.map(String).includes(String(raw).trim())))return{blank:1};
  let v=raw;
  if(m.match){const r=String(v).match(new RegExp(m.match,m.flags||''));if(!r)return{blank:1,issue:'no match for '+m.match,raw};v=r[1]??r[0]}
  if(m.map){const k=String(v);if(Object.prototype.hasOwnProperty.call(m.map,k))v=m.map[k];else if('*' in m.map)v=m.map['*'];else return{blank:1,issue:'value not in map',raw};if(v==null)return{blank:1}}
  if(m.lookup){const t=ctx.lookups[m.lookup],k=String(v);if(!t||!(k in t))return{blank:1,issue:'not in lookup '+m.lookup,raw};v=t[k]}
  const t=field.type||'string';
  if(t==='number'||t==='integer'){
    const n=num(v);if(n==null)return{blank:1,issue:'not a number',raw};v=n;
    if(m.scale!=null)v*=m.scale;if(m.offset!=null)v+=m.offset;
    if(m.unit&&field.unit)v=convert(v,m.unit,field.unit);
    v=t==='integer'?Math.round(v):m.round!=null?Number(v.toFixed(m.round)):Number(v.toPrecision(12));
  }else if(t==='boolean'){
    // Table Schema trueValues / falseValues on the field replace the default spellings (true/yes/y/1/on, false/no/n/0/off)
    if(typeof v!=='boolean'){const x=String(v).trim(),tv=field.trueValues,fv=field.falseValues;
      const isT=Array.isArray(tv)?tv.map(String).includes(x):TRUE.test(x),isF=Array.isArray(fv)?fv.map(String).includes(x):FALSE.test(x);
      if(isT&&!isF)v=true;else if(isF&&!isT)v=false;else return{blank:1,issue:'not a boolean',raw}}
  }else if(t==='date'){
    const d=String(v).match(/^\d{4}-\d{2}-\d{2}/);if(!d)return{blank:1,issue:'not an ISO date',raw};v=d[0];
  }else if(t==='datetime'){
    const d=String(v).trim().match(/^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/);if(!d)return{blank:1,issue:'not an ISO date-time',raw};v=d[0].replace(' ','T');
  }else if(t==='array'){if(!Array.isArray(v))v=m.split!=null?String(v).split(m.split).map(s=>s.trim()).filter(Boolean):[v]}
  else{v=String(v).trim();if(m.case==='upper')v=v.toUpperCase();else if(m.case==='lower')v=v.toLowerCase()}
  return{v,f,raw};
}

// ---- Text in a known format to data ----
/** @param {string} text @param {string} [format] @param {any} [dialect] @returns {any} */
function parseText(text,format,dialect){
  if(format==="csv")return parseCSV(text,dialect);
  if(format==="tsv")return parseCSV(text,Object.assign({delimiter:"\t"},dialect));
  if(format==="ndjson"||format==="jsonl")return text.split(/\r?\n/).filter(l=>l.trim()).map(l=>JSON.parse(l));
  return JSON.parse(text);
}
// ---- Run-time source: records of any shape into table rows ----
// src: {records: pointer, fields: {columnKey: mapping or pointer}, missing: [strings that mean blank], lookups: {name: {from: to}}}
// cols: the table columns. A column with no entry in src.fields reads the record property of the same name.
// prov (optional): {source, retrieved, idCols, keyCol}. Each row then gets `claims` like merge.js: one preferred statement per shown value,
// with one reference (source id, record id, the source field pointer, the original value, fetch date), so the page can show where a value came from.
// A record that carries hdt annotations (a feed merge.js wrote, docs/source-contract.md) keeps its own provenance instead: a column read
// from one property takes that property's <prop>@hdt.claims, <prop>@hdt.disagree and <prop>@hdt.items; the row takes @hdt.sources (for the src column),
// @hdt.checked, @hdt.disagreeShown and @hdt.statusNote.
/** @param {any} src @param {any} data @param {any[]} cols @param {{source:string, retrieved:string, idCols?:string[], keyCol?:string}} [prov] @returns {{rows:Record<string,any>[], issues:Record<string,{count:number,sample:any}>}} */
function mapRows(src,data,cols,prov){
  const ctx={missing:src.missing||["","—","n/a","N/A"],lookups:src.lookups||{}},/** @type {Record<string,{count:number,sample:any}>} */ issues={};
  const rows=records(data,src.records||"").map(rec=>{
    /** @type {Record<string,any>} */ const row={},/** @type {Record<string,any>} */ claims={},/** @type {Record<string,any>} */ dis={},mine=new Set(),A=rec.v&&typeof rec.v==="object"&&!Array.isArray(rec.v)?rec.v:null;  // the record itself, where hdt annotations sit
    for(const c of cols){
      if(c.src){const S=A&&A["@hdt.sources"];row[c.k]=Array.isArray(S)?S.map(x=>({n:x.title??x.id,u:x.url,id:x.id})):[];continue}
      if(c.k==="chk")continue;
      const type=c.list?"array":c.bool?"boolean":c.n?(c.int?"integer":"number"):"string";
      const m=norm(src.fields&&src.fields[c.k]!=null?src.fields[c.k]:{from:"/"+c.k});
      const r=mapValue(m,rec,{type,unit:c.unit,trueValues:c.trueValues,falseValues:c.falseValues},ctx);
      if(r.issue){const e=issues[c.k+": "+r.issue]=issues[c.k+": "+r.issue]||{count:0,sample:r.raw};e.count++}
      row[c.k]=r.blank?(type==="number"||type==="integer"?null:type==="array"?[]:"—"):r.v;
      const p1=typeof m.from==="string"&&/^\/[^/]+$/.test(m.from)?m.from.slice(1).replace(/~1/g,"/").replace(/~0/g,"~"):null;
      const own=p1&&A?A[p1+"@hdt.claims"]:null,od=p1&&A?A[p1+"@hdt.disagree"]:null;
      if(Array.isArray(own)&&own.length){claims[c.k]=own;mine.add(c.k)}
      else if(prov&&!r.blank&&c.k!==prov.keyCol)claims[c.k]=[{value:r.v,rank:"preferred",why:"single",refs:[{source:prov.source,record:"",field:r.f||"",original:r.raw,retrieved:prov.retrieved}]}];
      if(Array.isArray(od)&&od.length)dis[c.k]=od.map(x=>({s:x.title??x.source,id:x.source,v:x.value}));
      const it=p1&&A?A[p1+"@hdt.items"]:null;  // a list's item links and notes
      if(Array.isArray(it)&&Array.isArray(row[c.k]))row[c.k]=row[c.k].map((/** @type {any} */ v,/** @type {number} */ j)=>it[j]?{v:v&&typeof v==="object"?v.v:v,...it[j]}:v);
    }
    // A column's link target (`link: "url"`) is a row key that is not a column: map it like one, so the value links on live rows too
    for(const c of cols)if(typeof c.link==="string"&&!(c.link in row)){
      const r=mapValue(norm(src.fields&&src.fields[c.link]!=null?src.fields[c.link]:{from:"/"+c.link}),rec,{type:"string"},ctx);
      if(!r.blank)row[c.link]=r.v}
    if(A){if(A["@hdt.checked"]!=null)row.chk=A["@hdt.checked"];if(A["@hdt.statusNote"]!=null)row.note=A["@hdt.statusNote"];
      if(Object.keys(dis).length){row.dis=dis;if(A["@hdt.disagreeShown"]!=null)row.disShown=A["@hdt.disagreeShown"]}}
    if(prov){const ids=prov.idCols||[];const rid=String(row[prov.keyCol||ids[0]]??ids.map(i=>row[i]).join(' / '));for(const[k,C]of Object.entries(claims))if(!mine.has(k))C[0].refs[0].record=rid}
    if(prov||mine.size)row.claims=claims;
    return row;
  });
  return{rows,issues};
}
return{UNITS,ALIAS,unit,symbol,convert,seg,ptr,get,getAll,glob,parseCSV,parseText,records,isBlank,num,norm,mapValue,mapRows};
});
