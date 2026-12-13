#!/usr/bin/env node
// Merge several data sources into one table, keeping per-value provenance.
//   node merge.js model.json out.html [--spec spec.json] [--data data.json] [--report report.json]
// model.json declares the fields (Table Schema style, plus "unit"), each source's file, its key and a
// mapping from its own fields to the model's (rename, cast, value map, lookup, unit conversion), and the
// merge rules. The output is a normal spec + rows for build.js: per-row src, chk, dis/disShown, and
// prov = {field: [{s: source name, id: source id, r: the record's id in that source, f: original field, v: original value,
// at: fetch date}]}, winner first. Each source has a unique id; merge rules and opts.records refer to sources by it.
// See docs/data-model.md; schema/model.schema.json describes model.json for editors.
const fs=require('fs'),path=require('path');

// ---- Units: factor to the dimension's base unit ----
const UNITS={};
const dim=(d,m)=>{for(const[u,f]of Object.entries(m))UNITS[u]={d,f}};
dim('mass',{kg:1,g:1e-3,t:1000,lb:0.45359237,oz:0.028349523125});
dim('length',{m:1,km:1000,cm:0.01,mm:0.001,mi:1609.344,yd:0.9144,ft:0.3048,in:0.0254});
dim('speed',{'m/s':1,'km/h':1/3.6,mph:0.44704,kn:1852/3600});
dim('power',{W:1,kW:1000,hp:745.6998715822702,PS:735.49875});
dim('torque',{'N·m':1,'lb·ft':1.3558179483314004});
dim('time',{s:1,ms:0.001,min:60,h:3600,d:86400});
dim('volume',{'m³':1,L:0.001,cc:1e-6,gal:0.003785411784});
dim('pressure',{Pa:1,kPa:1000,bar:1e5,psi:6894.757293168});
dim('fraction',{'%':0.01,ratio:1});
const TEMP={'°C':[1,273.15],'°F':[5/9,273.15-32*5/9],K:[1,0]};
for(const u in TEMP)UNITS[u]={d:'temperature'};
const ALIAS={Nm:'N·m','N m':'N·m','N-m':'N·m','lb-ft':'lb·ft','lb ft':'lb·ft',lbft:'lb·ft','ft·lb':'lb·ft','ft-lb':'lb·ft',
  'ft lb':'lb·ft',bhp:'hp',kph:'km/h',kmh:'km/h',C:'°C',F:'°F',degC:'°C',degF:'°F',l:'L',m3:'m³',cm3:'cc',sec:'s',lbs:'lb'};
const unit=u=>u==null?null:UNITS[u]?u:ALIAS[u]||Object.keys(UNITS).find(k=>k.toLowerCase()===String(u).toLowerCase())||null;
function convert(v,from,to){
  const a=unit(from),b=unit(to);if(a===b)return v;
  if(UNITS[a].d==='temperature'){const[fa,oa]=TEMP[a],[fb,ob]=TEMP[b];return(v*fa+oa-ob)/fb}
  return v*UNITS[a].f/UNITS[b].f;
}

// ---- JSON Pointer (RFC 6901); "@key" is the record's key in its file (object property or array index) ----
const seg=p=>p===''?[]:p.slice(1).split('/').map(s=>s.replace(/~1/g,'/').replace(/~0/g,'~'));
const ptr=segs=>segs.map(s=>'/'+String(s).replace(/~/g,'~0').replace(/\//g,'~1')).join('');
function get(rec,p){
  if(p==='@key')return rec.key;
  let o=rec.v;for(const s of seg(p)){if(o==null||typeof o!=='object')return undefined;o=o[s]}return o;
}
// "*" matches one segment, "**" any number of them
const glob=g=>new RegExp('^'+g.split('/').slice(1).map(x=>x==='**'?'(?:/[^/]*)*':'/'+x.replace(/[.+?^${}()|[\]\\]/g,'\\$&').replace(/\*/g,'[^/]*')).join('')+'$');

// ---- Reading sources ----
function parseCSV(text){
  const rows=[];let row=[],f='',q=false;
  for(let i=0;i<text.length;i++){const c=text[i];
    if(q){if(c==='"'){if(text[i+1]==='"'){f+='"';i++}else q=false}else f+=c}
    else if(c==='"')q=true;else if(c===','){row.push(f);f=''}
    else if(c==='\n'||c==='\r'){if(c==='\r'&&text[i+1]==='\n')i++;row.push(f);f='';if(row.length>1||row[0]!=='')rows.push(row);row=[]}
    else f+=c}
  if(f!==''||row.length){row.push(f);rows.push(row)}
  const[h,...rest]=rows;return rest.map(r=>Object.fromEntries(h.map((k,i)=>[k.replace(/^﻿/,''),r[i]??''])));
}
function readFile(file,format,base){
  const f=path.resolve(base,file),text=fs.readFileSync(f,'utf8');
  format=format||(/\.csv$/i.test(f)?'csv':/\.(ndjson|jsonl)(\.txt)?$/i.test(f)?'ndjson':'json');
  if(format==='csv')return parseCSV(text);
  if(format==='ndjson')return text.split(/\r?\n/).filter(l=>l.trim()).map(l=>JSON.parse(l));
  return JSON.parse(text);
}
function records(data,p){
  const o=p?get({v:data},p):data;
  if(Array.isArray(o))return o.map((v,i)=>({key:i,v}));
  if(o&&typeof o==='object')return Object.entries(o).map(([key,v])=>({key,v}));
  throw new Error('records pointer '+JSON.stringify(p||'')+' is not an array or object');
}

// ---- Mapping one value ----
const ID=/^[a-z0-9][a-z0-9_.-]*$/;
const DEFAULT_MISSING=['','—'];
const isBlank=(v,missing)=>v==null||(typeof v==='string'&&missing.includes(v.trim()))||(typeof v==='number'&&!isFinite(v));
function num(v){
  if(typeof v==='number')return v;if(typeof v==='boolean')return null;
  const m=String(v).replace(/[,  _]/g,'').match(/[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?/i);return m?Number(m[0]):null;
}
const TRUE=/^(true|yes|y|1|on)$/i,FALSE=/^(false|no|n|0|off)$/i;
// Returns {v, f, raw} or {blank, issue}
function mapValue(m,rec,field,ctx){
  let raw,f=null;
  if('const' in m)raw=m.const;
  else if(m.template){const used=[];raw=m.template.replace(/\{([^}]*)\}/g,(_,p)=>{const x=get(rec,p);used.push(p);return isBlank(x,ctx.missing)?'':String(x)}).replace(/\s+/g,' ').trim();f=used.join(' ')}
  else for(const p of[].concat(m.from)){const x=get(rec,p);if(!isBlank(x,ctx.missing)){raw=x;f=p;break}}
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
    if(typeof v!=='boolean'){if(TRUE.test(String(v).trim()))v=true;else if(FALSE.test(String(v).trim()))v=false;else return{blank:1,issue:'not a boolean',raw}}
  }else if(t==='date'){
    const d=String(v).match(/^\d{4}-\d{2}-\d{2}/);if(!d)return{blank:1,issue:'not an ISO date',raw};v=d[0];
  }else if(t==='array'){if(!Array.isArray(v))v=m.split!=null?String(v).split(m.split).map(s=>s.trim()).filter(Boolean):[v]}
  else{v=String(v).trim();if(m.case==='upper')v=v.toUpperCase();else if(m.case==='lower')v=v.toLowerCase()}
  return{v,f,raw};
}

// ---- Model checks ----
function checkModel(model){
  const e=[],F=new Map();
  if(!Array.isArray(model.fields)||!model.fields.length)e.push('fields: a list of {name, title, type} is required');
  for(const[i,f]of(model.fields||[]).entries()){
    if(!f||typeof f.name!=='string'||!f.name){e.push(`fields[${i}]: name is required`);continue}
    if(F.has(f.name))e.push(`fields[${i}]: duplicate name "${f.name}"`);F.set(f.name,f);
    if(f.type&&!['string','number','integer','boolean','date','array'].includes(f.type))e.push(`field ${f.name}: unknown type "${f.type}"`);
    if(f.unit&&!unit(f.unit))e.push(`field ${f.name}: unknown unit "${f.unit}"`);
  }
  if(!model.key||!F.has(model.key))e.push(`key: must name one of the fields (got ${JSON.stringify(model.key)})`);
  const names=new Set(),labels=new Set(),lk=model.lookups||{};
  if(!Array.isArray(model.sources)||!model.sources.length)e.push('sources: at least one source is required');
  for(const[i,s]of(model.sources||[]).entries()){
    const at=`sources[${i}]${s&&(s.id||s.name)?' ('+(s.id||s.name)+')':''}`;
    if(!s||!s.name){e.push(at+': name is required');continue}
    if(typeof s.id!=='string'||!ID.test(s.id))e.push(at+': id is required: a short unique id such as "network-a" (lower case letters, digits, - _ .)');
    else if(names.has(s.id))e.push(at+': duplicate source id "'+s.id+'"');else names.add(s.id);
    if(labels.has(s.name))e.push(at+': duplicate source name');labels.add(s.name);
    if(!/^\d{4}-\d{2}-\d{2}$/.test(s.fetched||''))e.push(at+': fetched must be the real fetch date, YYYY-MM-DD');
    if(!s.file&&!s.inline)e.push(at+': file is required');
    if(!s.key)e.push(at+': key mapping is required');
    const all=[['key',s.key,F.get(model.key)],...(s.link?[['link',s.link,{type:'string'}]]:[]),...(s.recordId?[['recordId',s.recordId,{type:'string'}]]:[]),...Object.entries(s.fields||{}).map(([k,m])=>[k,m,F.get(k)])];
    for(const[k,m0,f]of all){
      if(!f){e.push(`${at}: maps to "${k}", which is not a model field`);continue}
      const m=typeof m0==='string'?{from:m0}:m0;
      if(!m||!('from' in m||'const' in m||m.template))e.push(`${at} ${k}: needs from, template or const`);
      for(const p of[].concat(m&&m.from||[]))if(p!=='@key'&&!/^(\/|$)/.test(p))e.push(`${at} ${k}: "${p}" is not a JSON Pointer (start it with /)`);
      if(m&&m.unit){if(!unit(m.unit))e.push(`${at} ${k}: unknown unit "${m.unit}"`);
        else if(!f.unit)e.push(`${at} ${k}: source unit given but field ${k} has no unit`);
        else if(unit(f.unit)&&UNITS[unit(m.unit)].d!==UNITS[unit(f.unit)].d)e.push(`${at} ${k}: cannot convert ${m.unit} to ${f.unit}`)}
      if(m&&m.lookup&&!lk[m.lookup])e.push(`${at} ${k}: lookup "${m.lookup}" is not defined in lookups`);
      if(m&&m.match)try{new RegExp(m.match)}catch(x){e.push(`${at} ${k}: bad regex ${m.match}`)}
    }
  }
  const mg=model.merge||{};
  for(const[k,r]of[['merge',mg],...Object.entries(mg.fields||{}).map(([k,r])=>['merge.fields.'+k,r])]){
    if(k!=='merge'&&!F.has(k.slice(13)))e.push(`${k}: not a model field`);
    if(r.rule&&!['priority','newest'].includes(r.rule))e.push(`${k}: rule must be priority or newest`);
    for(const n of r.order||[])if(!names.has(n))e.push(`${k}: order lists "${n}", which is not a source id`);
    if(r.priority!=null){if(typeof r.priority!=='object'||Array.isArray(r.priority))e.push(`${k}: priority must be {sourceId: number}`);
      else for(const[n,v]of Object.entries(r.priority)){if(!names.has(n))e.push(`${k}: priority lists "${n}", which is not a source id`);if(typeof v!=='number')e.push(`${k}: priority of ${n} must be a number`)}}
    if(r.maxAgeDays!=null&&typeof r.maxAgeDays!=='number')e.push(`${k}: maxAgeDays must be a number`);
  }
  for(const s of model.sources||[])if(s){
    if(s.priority!=null&&typeof s.priority!=='number')e.push(`source ${s.id}: priority must be a number (lower wins)`);
    if(s.staleDays!=null&&typeof s.staleDays!=='number')e.push(`source ${s.id}: staleDays must be a number`);
  }
  if(e.length)throw new Error('model.json has '+e.length+' problem'+(e.length>1?'s':'')+':\n  '+e.join('\n  '));
  return F;
}

// ---- Tolerance: are two values the same for display? ----
function sameFn(field,rule){
  const t=field.type,xt=field['x-table']||{};
  if(t==='number'||t==='integer'){
    const tol=rule.tolerance;
    if(typeof tol==='string'&&/%$/.test(tol)){const r=parseFloat(tol)/100;return(a,b)=>Math.abs(a-b)<=r*Math.max(Math.abs(a),Math.abs(b))+1e-9}
    if(typeof tol==='number')return(a,b)=>Math.abs(a-b)<=tol+1e-9;
    const dec=t==='integer'||xt.int?0:xt.dec??1;return(a,b)=>a.toFixed(dec)===b.toFixed(dec);
  }
  if(rule.compare==='ci')return(a,b)=>String(a).toLowerCase()===String(b).toLowerCase();
  return(a,b)=>JSON.stringify(a)===JSON.stringify(b);
}
const days=(a,b)=>(Date.parse(a)-Date.parse(b))/864e5;

// ---- Merge ----
// opts: {baseDir, records: {sourceId: data}} (data overrides the source's file)
function merge(model,opts={}){
  const F=checkModel(model),base=opts.baseDir||'.',K=model.key;
  const missing=(s)=>DEFAULT_MISSING.concat(model.missing||[],s.missing||[]);
  const lookups={};
  for(const[n,l]of Object.entries(model.lookups||{})){
    if(!l.file){lookups[n]=l.map||l;continue}
    const out=lookups[n]={};
    for(const r of records(readFile(l.file,l.format,base),l.records)){const k=get(r,l.key),v=get(r,l.value);if(k!=null&&v!=null)out[String(k)]=v}
  }
  const order=model.sources.map(s=>s.id),fetched=Object.fromEntries(model.sources.map(s=>[s.id,s.fetched])),label=Object.fromEntries(model.sources.map(s=>[s.id,s.name]));
  const ents=new Map(),report={sources:{},disagreements:{}};
  for(const s of model.sources){
    const ctx={lookups,missing:missing(s)},R=report.sources[s.id]={name:s.name,records:0,matched:0,unmatched:[],duplicates:[],issues:{},unmapped:[]};
    const data=opts.records&&opts.records[s.id]!==undefined?opts.records[s.id]:s.inline||readFile(s.file,s.format,base);
    const recs=records(data,s.records),maps=Object.entries(s.fields||{}).map(([k,m])=>[k,typeof m==='string'?{from:m}:m]);
    const keyMap=typeof s.key==='string'?{from:s.key}:s.key,ridMap=s.recordId&&(typeof s.recordId==='string'?{from:s.recordId}:s.recordId),linkMap=s.link&&(typeof s.link==='string'?{from:s.link}:s.link);
    const used=new Set();for(const[,m]of[...maps,['',keyMap],...(linkMap?[['',linkMap]]:[]),...(ridMap?[['',ridMap]]:[])]){[].concat(m.from||[]).forEach(p=>used.add(p));(m.template||'').replace(/\{([^}]*)\}/g,(_,p)=>used.add(p))}
    const ign=(s.ignore||[]).map(glob),leaves=new Map(),seen=new Set();
    const issue=(k,why,raw)=>{const x=R.issues[k+': '+why]||(R.issues[k+': '+why]={count:0,samples:[]});x.count++;if(x.samples.length<3)x.samples.push(raw)};
    for(const rec of recs){
      R.records++;
      walk(rec.v,[],leaves,ctx.missing);
      const km=mapValue(keyMap,rec,F.get(K),ctx);
      if(km.blank){if(R.unmatched.length<10)R.unmatched.push(rec.key);R.unmatchedCount=(R.unmatchedCount||0)+1;if(km.issue)issue('key',km.issue,km.raw);continue}
      const key=km.v;if(seen.has(key)){R.duplicates.push(key);continue}seen.add(key);R.matched++;
      let e=ents.get(key);if(!e)ents.set(key,e={key,vals:{},links:{},rid:{}});
      e.links[s.id]=linkMap?mapValue(linkMap,rec,{type:'string'},ctx).v||s.url:s.url;
      e.vals[K]=e.vals[K]||[];e.vals[K].push({s:s.id,f:km.f,raw:km.raw,v:key});e.rid[s.id]=ridMap?mapValue(ridMap,rec,{type:'string'},ctx).v??km.raw:km.raw;
      for(const[k,m]of maps){const r=mapValue(m,rec,F.get(k),ctx);
        if(r.issue)issue(k,r.issue,r.raw);if(r.blank)continue;
        (e.vals[k]=e.vals[k]||[]).push({s:s.id,f:r.f,raw:r.raw,v:r.v})}
    }
    R.unmatchedCount=R.unmatchedCount||0;
    for(const[p,x]of leaves)if(!used.has(p)&&!ign.some(g=>g.test(p))&&![...used].some(u=>u.startsWith(p+'/')))R.unmapped.push({field:p,count:x.count,sample:x.sample});
    R.unmapped.sort((a,b)=>b.count-a.count||a.field.localeCompare(b.field));
    if(!R.duplicates.length)delete R.duplicates;
  }
  const asOf=model.asOf||Object.values(fetched).sort().pop();
  const mg=model.merge||{},rows=[],st=model.status,SRC=Object.fromEntries(model.sources.map(s=>[s.id,s]));
  // Priority of a source for one field (lower wins): the field's priority map, else an order list, else the source's own priority.
  // Sources left out of a field's map or order rank after the ones in it.
  const rankFn=(rule,fr)=>id=>{
    if(fr.priority)return id in fr.priority?fr.priority[id]:1e9+srcRank(id);
    if(rule.order)return rule.order.includes(id)?rule.order.indexOf(id):1e9+srcRank(id);
    return srcRank(id)};
  const srcRank=id=>SRC[id].priority??1e6+order.indexOf(id);
  for(const e of ents.values()){
    const row={},prov={},dis={},shown={};
    for(const f of model.fields){
      const fr=(mg.fields||{})[f.name]||{},rule={...mg,...fr},rank=rankFn(rule,fr);
      // Like IRE reconciliation: fresh before stale, then lower priority number, then (rule newest, or a tie) the latest fetch, then source order
      const stale=x=>{const a=fr.maxAgeDays??SRC[x.s].staleDays??mg.maxAgeDays;return a!=null&&days(asOf,fetched[x.s])>a};
      let c=(e.vals[f.name]||[]).slice().sort((a,b)=>stale(a)-stale(b)||(rule.rule==='newest'?0:rank(a.s)-rank(b.s))||fetched[b.s].localeCompare(fetched[a.s])||order.indexOf(a.s)-order.indexOf(b.s));
      if(!c.length){row[f.name]=f.type==='number'||f.type==='integer'?null:f.type==='array'?[]:'—';continue}
      row[f.name]=c[0].v;
      if(f.name!==K)prov[f.name]=c.map(x=>({s:label[x.s],id:x.s,r:e.rid[x.s],f:x.f,v:x.raw,at:fetched[x.s]}));
      const same=sameFn(f,rule);
      if(rule.flag!==false&&c.some(x=>!same(x.v,c[0].v))){dis[f.name]=c.map(x=>({s:label[x.s],id:x.s,v:x.v}));shown[f.name]=label[c[0].s];report.disagreements[f.name]=(report.disagreements[f.name]||0)+1}
    }
    const srcs=order.filter(n=>n in e.links);
    row.src=srcs.map(n=>({n:label[n],u:e.links[n],id:n}));
    row.chk=srcs.map(n=>fetched[n]).sort().pop();
    row.prov=prov;
    if(Object.keys(dis).length){row.dis=dis;row.disShown=shown}
    if(st){const df=Object.keys(dis).map(k=>F.get(k).title||k);
      row[st.field||'status']=df.length?(st.disagree||'Sources disagree'):srcs.length>1?(st.verified||'Verified ({n} sources)').replace('{n}',srcs.length):(st.single||'Single source');
      row.note=df.length?'Disagree on: '+df.join(', '):srcs.length>1?'All values agree across '+srcs.map(n=>label[n]).join(', '):'Values from '+label[srcs[0]]+' only'}
    rows.push(row);
  }
  report.entities=rows.length;
  return{spec:toSpec(model,asOf),rows,report};
}
function walk(o,p,leaves,missing){
  if(o&&typeof o==='object'&&!Array.isArray(o)){for(const k in o)walk(o[k],p.concat(k),leaves,missing);return}
  if(isBlank(o,missing)||(Array.isArray(o)&&!o.length))return;
  const k=ptr(p),x=leaves.get(k);if(x)x.count++;else leaves.set(k,{count:1,sample:Array.isArray(o)?'['+o.length+' items]':o});
}

// Model fields -> build.js spec (cols from title/type/unit/description and the x-table flags)
function toSpec(model,asOf){
  const cols=[];
  for(const f of model.fields){const x=f['x-table']||{};if(x.column===false)continue;
    const c={k:f.name,l:f.title||f.name};
    if(f.type==='number'||f.type==='integer')c.n=1;if(f.type==='integer')c.int=1;
    if(f.description)c.tip=f.description;
    const{column,...rest}=x;cols.push(Object.assign(c,rest))}
  const st=model.status;
  if(st&&!cols.some(c=>c.k===(st.field||'status')))cols.splice(st.at??Math.min(2,cols.length),0,{k:st.field||'status',l:st.title||'Data Status',sel:1,...(st.tags?{tags:st.tags}:{})});
  if(!cols.some(c=>c.src))cols.push({k:'src',l:'Sources',src:1,...(model.srcTags?{tags:model.srcTags}:{})});
  const config={key:model.name||'merged',idCols:[model.key],fileName:model.name||'merged',...model.config};
  if(st&&!config.status)config.status={col:st.field||'status',colors:[['^Verified','#2f9e44'],['disagree','#ae3ec9'],['.','#868e96']]};
  return{title:model.title||'Merged table',subtitle:model.subtitle||'',notes:model.notes||'',config,cols,
    meta:{asOf,sources:Object.fromEntries(model.sources.map(s=>[s.name,s.fetched]))}};
}

module.exports={merge,convert,unit,parseCSV,checkModel,UNITS};

if(require.main===module){
  const a=process.argv.slice(2),flag=n=>{const i=a.indexOf(n);if(i<0)return null;const v=a[i+1];a.splice(i,2);return v};
  const specOut=flag('--spec'),dataOut=flag('--data'),repOut=flag('--report');
  const[modelFile,out]=a;
  if(!modelFile||a.length>2){console.error('Usage: node merge.js model.json [out.html] [--spec spec.json] [--data data.json] [--report report.json]');process.exit(1)}
  let res;
  try{res=merge(JSON.parse(fs.readFileSync(modelFile,'utf8')),{baseDir:path.dirname(path.resolve(modelFile))})}
  catch(e){console.error(e.message);process.exit(1)}
  const{spec,rows,report}=res,w=(f,v)=>f&&fs.writeFileSync(f,JSON.stringify(v,null,1)+'\n');
  w(specOut,spec);w(dataOut,rows);w(repOut,report);
  for(const[n,r]of Object.entries(report.sources)){
    console.log(`${r.name} [${n}]: ${r.records} records, ${r.matched} matched, ${r.unmatchedCount} without a key${r.duplicates?', '+r.duplicates.length+' duplicate keys':''}`);
    for(const[k,x]of Object.entries(r.issues))console.log(`  ${x.count}× ${k} (e.g. ${x.samples.map(s=>JSON.stringify(s)).join(', ')})`);
    if(r.unmapped.length)console.log(`  ${r.unmapped.length} unmapped fields: `+r.unmapped.slice(0,8).map(u=>`${u.field} (${u.count})`).join(', ')+(r.unmapped.length>8?', …':''));
  }
  const d=Object.entries(report.disagreements);
  console.log(`${report.entities} rows; disagreements: `+(d.length?d.map(([k,n])=>k+' '+n).join(', '):'none'));
  if(out){fs.writeFileSync(out,require('./build.js').build(spec,rows));console.log('wrote '+out)}
}
