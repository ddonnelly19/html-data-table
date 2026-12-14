#!/usr/bin/env node
// Merge several data sources into one table, keeping where every value came from.
//   node merge.js datapackage.json [out.html] [--spec spec.json] [--data data.json] [--report report.json] [--prov prov.jsonld]
//
// Input is a Frictionless Data Package (v2). Each source is a resource (its `name` is the source's unique id) with
// x- properties for its fetch date, how it was fetched, priority and field mapping (x-retrieved, x-fetch, x-priority, x-map). The merged table is
// the resource with `x-merge` (which sources, survivorship rules, deprecated values) and a Table Schema whose
// fields may carry a UCUM `unit`. Resources with `x-lookup` are cross-reference tables for mappings.
//
// Output rows are what build.js takes, plus `claims`: per field, Wikidata-style statements
//   {value, rank: preferred|normal|deprecated, refs: [{source, record, field, original, retrieved}], reason?}
// The preferred statement is the shown value; `dis`, `disShown`, `src`, `chk` and a status are derived from them.
// --prov writes the same provenance as W3C PROV-O (JSON-LD). Design note: docs/data-model.md.
const fs=require('fs'),path=require('path');

// ---- Units: UCUM codes, factor to the dimension's base unit ----
const UNITS={};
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
const TEMP={Cel:[1,273.15],'[degF]':[5/9,273.15-32*5/9],K:[1,0]};
for(const u in TEMP)UNITS[u]={d:'temperature'};
// Common spellings accepted for the UCUM codes
const ALIAS={lb:'[lb_av]',lbs:'[lb_av]',oz:'[oz_av]',mi:'[mi_i]',yd:'[yd_i]',ft:'[ft_i]',in:'[in_i]',mph:'[mi_i]/h',kph:'km/h',kmh:'km/h',
  kn:'[kn_i]',kt:'[kn_i]','m/s²':'m/s2',g0:'[g]',hp:'[HP]',bhp:'[HP]',Nm:'N.m','N·m':'N.m','N m':'N.m','N-m':'N.m',
  'lb·ft':'[lbf_av].[ft_i]','lb-ft':'[lbf_av].[ft_i]','lb ft':'[lbf_av].[ft_i]',lbft:'[lbf_av].[ft_i]','ft·lb':'[lbf_av].[ft_i]','ft-lb':'[lbf_av].[ft_i]',
  sec:'s','m³':'m3',l:'L',cc:'cm3',gal:'[gal_us]',psi:'[psi]','°C':'Cel',C:'Cel',degC:'Cel','°F':'[degF]',F:'[degF]',degF:'[degF]',ratio:'1'};
const unit=u=>u==null?null:UNITS[u]?u:ALIAS[u]||null;
// How a UCUM code is shown in the page ('' shows no unit); codes not listed show as written
const SYMBOL={'[lb_av]':'lb','[oz_av]':'oz','[mi_i]':'mi','[yd_i]':'yd','[ft_i]':'ft','[in_i]':'in','[mi_i]/h':'mph','[kn_i]':'kn','m/s2':'m/s²',
  '[g]':'g','[HP]':'hp','N.m':'N·m','[lbf_av].[ft_i]':'lb·ft',m3:'m³',cm3:'cm³','[gal_us]':'gal','[psi]':'psi',Cel:'°C','[degF]':'°F','1':''};
const symbol=u=>{const c=unit(u)||u;return c in SYMBOL?SYMBOL[c]:c};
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
// getAll: a pointer with "*" segments matches every element (array item or object property) at that level; returns the values found
function getAll(rec,p){
  if(!p.includes('*'))return[get(rec,p)];
  let cur=[rec.v];for(const s of seg(p)){const nx=[];for(const o of cur){if(o==null||typeof o!=='object')continue;if(s==='*')nx.push(...Object.values(o));else nx.push(o[s])}cur=nx}
  return cur;
}
// "*" matches within one level, "**" any number of levels
const glob=g=>new RegExp('^'+g.split('/').slice(1).map(x=>x==='**'?'(?:/[^/]*)*':'/'+x.replace(/[.+?^${}()|[\]\\]/g,'\\$&').replace(/\*/g,'[^/]*')).join('')+'$');

// ---- Reading resources ----
function parseCSV(text){
  const rows=[];let row=[],f='',q=false;
  for(let i=0;i<text.length;i++){const c=text[i];
    if(q){if(c==='"'){if(text[i+1]==='"'){f+='"';i++}else q=false}else f+=c}
    else if(c==='"')q=true;else if(c===','){row.push(f);f=''}
    else if(c==='\n'||c==='\r'){if(c==='\r'&&text[i+1]==='\n')i++;row.push(f);f='';if(row.length>1||row[0]!=='')rows.push(row);row=[]}
    else f+=c}
  if(f!==''||row.length){row.push(f);rows.push(row)}
  const[h=[],...rest]=rows;return rest.map(r=>Object.fromEntries(h.map((k,i)=>[k.replace(/^﻿/,''),r[i]??''])));
}
function readResource(r,base){
  if(r.data!==undefined)return typeof r.data==='string'?(r.format==='csv'?parseCSV(r.data):JSON.parse(r.data)):r.data;
  const files=[].concat(r.path),all=[];
  for(const p of files){
    const f=path.resolve(base,p),text=fs.readFileSync(f,'utf8');
    const format=r.format||(/\.csv$/i.test(f)?'csv':/\.(ndjson|jsonl)(\.txt)?$/i.test(f)?'ndjson':'json');
    const d=format==='csv'?parseCSV(text):format==='ndjson'||format==='jsonl'?text.split(/\r?\n/).filter(l=>l.trim()).map(l=>JSON.parse(l)):JSON.parse(text);
    if(files.length===1)return d;all.push(...[].concat(d));
  }
  return all;
}
function records(data,p){
  const o=p?get({v:data},p):data;
  if(Array.isArray(o))return o.map((v,i)=>({key:i,v}));
  if(o&&typeof o==='object')return Object.entries(o).map(([key,v])=>({key,v}));
  throw new Error('x-records '+JSON.stringify(p||'')+' is not an array or object');
}

// ---- Mapping one value ----
const ID=/^[a-z0-9][a-z0-9_.-]*$/,DATE=/^\d{4}-\d{2}-\d{2}$/;
const isBlank=(v,missing)=>v==null||(typeof v==='string'&&missing.includes(v.trim()))||(typeof v==='number'&&!isFinite(v));
function num(v){
  if(typeof v==='number')return v;if(typeof v==='boolean')return null;
  const m=String(v).replace(/[,  _]/g,'').match(/[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?/i);return m?Number(m[0]):null;
}
const TRUE=/^(true|yes|y|1|on)$/i,FALSE=/^(false|no|n|0|off)$/i;
const norm=m=>typeof m==='string'?{from:m}:m;
// Returns {v, f, raw} or {blank, issue}
function mapValue(m,rec,field,ctx){
  let raw,f=null;
  if('const' in m)raw=m.const;
  else if(m.template){const used=[];raw=m.template.replace(/\{([^}]*)\}/g,(_,p)=>{const x=get(rec,p);used.push(p);return isBlank(x,ctx.missing)?'':String(x)}).replace(/\s+/g,' ').trim();f=used.join(' ')}
  else for(const p of[].concat(m.from)){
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
  }else if(t==='array'){if(!Array.isArray(v))v=m.split!=null?String(v).split(m.split).map(s=>s.trim()).filter(Boolean):[v]}
  else{v=String(v).trim();if(m.case==='upper')v=v.toUpperCase();else if(m.case==='lower')v=v.toLowerCase()}
  return{v,f,raw};
}

// ---- Package checks ----
const RULES=['fresh','priority','recency','majority','completeness','trust'];
const fail=e=>new Error('datapackage.json has '+e.length+' problem'+(e.length>1?'s':'')+':\n  '+e.join('\n  '));
function checkPackage(pkg){
  const e=[];
  if(!pkg||!Array.isArray(pkg.resources))throw fail(['resources is required']);
  const R=new Map();
  pkg.resources.forEach((r,i)=>{const at=`resources[${i}]`+(r&&r.name?` (${r.name})`:'');
    if(!r||typeof r.name!=='string'||!ID.test(r.name))e.push(at+': name is required: a unique id such as "network-a" (lower case letters, digits, - _ .)');
    else if(R.has(r.name))e.push(at+': duplicate name');else R.set(r.name,r);
    if(r&&r.path===undefined&&r.data===undefined)e.push(at+': path or data is required')});
  const targets=pkg.resources.filter(r=>r&&r['x-merge']);
  if(targets.length!==1){e.push('exactly one resource needs x-merge (the merged table); found '+targets.length);throw fail(e)}
  const T=targets[0],X=T['x-merge'],schema=T.schema||{},F=new Map();
  if(!Array.isArray(schema.fields)||!schema.fields.length)e.push(`${T.name}: schema.fields is required`);
  for(const[i,f]of(schema.fields||[]).entries()){
    if(!f||!f.name){e.push(`${T.name}: schema.fields[${i}]: name is required`);continue}
    if(F.has(f.name))e.push(`${T.name}: duplicate field "${f.name}"`);F.set(f.name,f);
    if(f.type&&!['string','number','integer','boolean','date','array'].includes(f.type))e.push(`field ${f.name}: unknown type "${f.type}"`);
    if(f.unit&&!unit(f.unit))e.push(`field ${f.name}: unknown unit "${f.unit}" (use a UCUM code such as kg, [lb_av], km/h, Cel)`);
  }
  const pk=[].concat(schema.primaryKey||[]);
  if(pk.length!==1||!F.has(pk[0]))e.push(`${T.name}: schema.primaryKey must name one field (the key that joins the sources)`);
  if(!Array.isArray(X.from)||!X.from.length)e.push(`${T.name}: x-merge.from must list the source resources`);
  const src=new Set();
  for(const n of X.from||[]){const s=R.get(n),at=`source ${n}`;
    if(!s){e.push(`x-merge.from: "${n}" is not a resource`);continue}src.add(n);
    if(!DATE.test(s['x-retrieved']||''))e.push(at+': x-retrieved must be the real fetch date, YYYY-MM-DD');
    if(s['x-priority']!=null&&typeof s['x-priority']!=='number')e.push(at+': x-priority must be a number (lower wins)');
    if(s['x-staleDays']!=null&&typeof s['x-staleDays']!=='number')e.push(at+': x-staleDays must be a number');
    if(s['x-trust']!=null&&!(typeof s['x-trust']==='number'&&s['x-trust']>=0&&s['x-trust']<=1))e.push(at+': x-trust must be a number from 0 to 1');
    const Fx=s['x-fetch'];if(Fx!=null){
      if(typeof Fx!=='object'||Array.isArray(Fx))e.push(at+': x-fetch must be an object');
      else{if(Fx.agent!=null&&(typeof Fx.agent!=='object'||typeof Fx.agent.name!=='string'))e.push(at+': x-fetch.agent needs a name');
        if(Fx.method!=null&&typeof Fx.method!=='string')e.push(at+': x-fetch.method must be text');
        if(Fx.endpoints!=null&&!(Array.isArray(Fx.endpoints)&&Fx.endpoints.every(u=>typeof u==='string')))e.push(at+': x-fetch.endpoints must be a list of URLs');
        for(const k of['startedAt','endedAt'])if(Fx[k]!=null&&isNaN(Date.parse(Fx[k])))e.push(`${at}: x-fetch.${k} must be an ISO 8601 date-time`)}}
    const M=s['x-map'];if(!M||!M.key){e.push(at+': x-map.key is required');continue}
    const all=[['key',M.key,F.get(pk[0])],...(M.link?[['link',M.link,{type:'string'}]]:[]),...(M.recordId?[['recordId',M.recordId,{type:'string'}]]:[]),
      ...Object.entries(M.fields||{}).map(([k,m])=>[k,m,F.get(k)])];
    for(const[k,m0,f]of all){
      if(!f){e.push(`${at}: maps to "${k}", which is not a field of ${T.name}`);continue}
      const m=norm(m0);
      if(!m||!('from' in m||'const' in m||m.template))e.push(`${at} ${k}: needs from, template or const`);
      for(const p of[].concat(m&&m.from||[]))if(p!=='@key'&&!/^(\/|$)/.test(p))e.push(`${at} ${k}: "${p}" is not a JSON Pointer (start it with /)`);
      if(m&&m.unit){if(!unit(m.unit))e.push(`${at} ${k}: unknown unit "${m.unit}"`);
        else if(!f.unit)e.push(`${at} ${k}: source unit given but field ${k} has no unit`);
        else if(unit(f.unit)&&UNITS[unit(m.unit)].d!==UNITS[unit(f.unit)].d)e.push(`${at} ${k}: cannot convert ${m.unit} to ${f.unit}`)}
      if(m&&m.lookup&&!(R.get(m.lookup)||{})['x-lookup'])e.push(`${at} ${k}: lookup "${m.lookup}" is not a resource with x-lookup`);
      if(m&&m.match)try{new RegExp(m.match)}catch(x){e.push(`${at} ${k}: bad regex ${m.match}`)}
    }
  }
  // formula fields: parse, known fields only, earlier fields only (so no cycles), not also mapped from a source
  const order=[...F.keys()];
  for(const f of F.values()){if(f['x-formula']==null)continue;const at=`field ${f.name}: x-formula`;
    if(f.type&&f.type!=='number'&&f.type!=='integer')e.push(`${at}: the field must be a number or integer`);
    try{const{fields}=parseFormula(f['x-formula']);
      for(const n of fields){if(!F.has(n))e.push(`${at}: {${n}} is not a field`);else if(order.indexOf(n)>=order.indexOf(f.name))e.push(`${at}: {${n}} must come before ${f.name} in schema.fields`)}}
    catch(x){e.push(`${at}: ${x.message}`)}
    for(const n of X.from||[]){const s=R.get(n);if(s&&s['x-map']&&s['x-map'].fields&&f.name in s['x-map'].fields)e.push(`source ${n}: x-map maps ${f.name}, which is a formula field`)}}
  const S=X.survivorship||{};
  const CL=S.classes;
  if(CL!=null&&!(CL&&typeof CL==='object'&&F.has(CL.field)&&CL.values&&typeof CL.values==='object'))e.push('x-merge.survivorship.classes: needs field (a field of the table) and values ({class: rules})');
  else if(CL&&F.get(CL.field)['x-formula']!=null)e.push('x-merge.survivorship.classes: the class field can\'t be a formula field');
  const ruleSets=[['survivorship',S,null],...Object.entries(S.fields||{}).map(([k,r])=>['survivorship.fields.'+k,r,k])];
  if(CL&&CL.values)for(const[v,c]of Object.entries(CL.values)){ruleSets.push([`survivorship.classes.values.${v}`,c||{},null]);
    for(const[k,r]of Object.entries((c||{}).fields||{}))ruleSets.push([`survivorship.classes.values.${v}.fields.${k}`,r,k])}
  for(const[k,r,fld]of ruleSets){
    if(fld!=null&&!F.has(fld))e.push(`x-merge.${k}: not a field`);
    for(const x of r.rules||[])if(!RULES.includes(x))e.push(`x-merge.${k}: unknown rule "${x}" (use ${RULES.join(', ')})`);
    if(r.priority!=null)for(const[n,v]of Object.entries(r.priority)){if(!src.has(n))e.push(`x-merge.${k}.priority: "${n}" is not a source`);if(typeof v!=='number')e.push(`x-merge.${k}.priority.${n}: must be a number`)}
    if(r.maxAgeDays!=null&&typeof r.maxAgeDays!=='number')e.push(`x-merge.${k}: maxAgeDays must be a number`);
    if(r.trust!=null)for(const[n,v]of Object.entries(r.trust)){if(!src.has(n))e.push(`x-merge.${k}.trust: "${n}" is not a source`);if(!(typeof v==='number'&&v>=0&&v<=1))e.push(`x-merge.${k}.trust.${n}: must be a number from 0 to 1`)}
    if(r.decay!=null&&!(r.decay&&typeof r.decay.halfLifeDays==='number'&&r.decay.halfLifeDays>0&&(r.decay.min==null||(typeof r.decay.min==='number'&&r.decay.min>=0&&r.decay.min<=1))))e.push(`x-merge.${k}: decay needs halfLifeDays (> 0) and an optional min from 0 to 1`);
  }
  for(const[i,d]of(X.deprecated||[]).entries()){
    if(!d||!src.has(d.source))e.push(`x-merge.deprecated[${i}]: source must be one of the sources`);
    if(!d||!F.has(d.field))e.push(`x-merge.deprecated[${i}]: field must be a field of ${T.name}`);
    if(!d||!d.reason)e.push(`x-merge.deprecated[${i}]: give a reason`);
  }
  if(e.length)throw fail(e);
  return{T,X,F,K:pk[0],R};
}

// ---- Are two values the same for display? ----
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
// Formula fields (x-formula): arithmetic over other fields of the merged row, e.g. "{weight} / {powerHp}". Numbers, {field},
// + - * / ^, parentheses and min, max, round(x, decimals), abs, sqrt. No other code runs. A blank input or a non-finite
// result gives a blank.
const FUNCS=Object.assign(Object.create(null),{min:Math.min,max:Math.max,abs:Math.abs,sqrt:Math.sqrt,round:(x,d=0)=>Math.round(x*10**d)/10**d});
function parseFormula(src){
  const toks=[];const re=/\s*(?:(\d+(?:\.\d*)?|\.\d+)|\{([^{}]+)\}|([A-Za-z_]\w*)|([-+*/^(),]))/y;let m,i=0;
  const s=String(src).trim();while(i<s.length){re.lastIndex=i;m=re.exec(s);if(!m)throw new Error(`can't read "${s.slice(i)}"`);i=re.lastIndex;
    toks.push(m[1]!=null?{n:+m[1]}:m[2]!=null?{f:m[2].trim()}:m[3]!=null?{id:m[3]}:{op:m[4]})}
  let p=0;const peek=()=>toks[p],eat=o=>{if(peek()&&peek().op===o){p++;return true}return false};
  const need=o=>{if(!eat(o))throw new Error(`expected "${o}"`)};
  const expr=()=>{let a=term();for(;;){if(eat('+'))a={op:'+',a,b:term()};else if(eat('-'))a={op:'-',a,b:term()};else return a}};
  const term=()=>{let a=pow();for(;;){if(eat('*'))a={op:'*',a,b:pow()};else if(eat('/'))a={op:'/',a,b:pow()};else return a}};
  const pow=()=>{const a=unary();return eat('^')?{op:'^',a,b:pow()}:a};
  const unary=()=>eat('-')?{op:'neg',a:unary()}:eat('+')?unary():atom();
  const atom=()=>{const t=toks[p++];if(!t)throw new Error('unexpected end');
    if(t.n!=null)return{n:t.n};if(t.f!=null)return{f:t.f};
    if(t.id!=null){if(!Object.hasOwn(FUNCS,t.id))throw new Error(`unknown function "${t.id}" (use ${Object.keys(FUNCS).join(', ')})`);need('(');const args=[];
      if(!eat(')')){do args.push(expr());while(eat(','));need(')')}return{fn:t.id,args}}
    if(t.op==='('){const a=expr();need(')');return a}throw new Error(`unexpected "${t.op}"`)};
  const ast=expr();if(p<toks.length)throw new Error(`unexpected "${toks[p].op||toks[p].id||toks[p].f||toks[p].n}"`);
  const fields=[];(function w(x){if(x.f!=null)fields.includes(x.f)||fields.push(x.f);if(x.a)w(x.a);if(x.b)w(x.b);(x.args||[]).forEach(w)})(ast);
  return{ast,fields};
}
function evalFormula(x,row){
  if(x.n!=null)return x.n;if(x.f!=null){const v=row[x.f];return typeof v==='number'?v:NaN}
  if(x.fn)return FUNCS[x.fn](...x.args.map(a=>evalFormula(a,row)));
  const a=evalFormula(x.a,row);if(x.op==='neg')return -a;const b=evalFormula(x.b,row);
  return x.op==='+'?a+b:x.op==='-'?a-b:x.op==='*'?a*b:x.op==='/'?a/b:a**b;
}
const days=(a,b)=>(Date.parse(a)-Date.parse(b))/864e5;
// a list item's text, for matching items across records and sources
const itemKey=x=>String(x&&typeof x==='object'?x.v??x.name??'':x).trim().toLowerCase();
const blankOf=f=>f.type==='number'||f.type==='integer'?null:f.type==='array'?[]:'—';

// ---- Merge ----
// opts: {baseDir, data: {resourceName: data}} (data replaces that resource's file), now (ISO time of the run)
function merge(pkg,opts={}){
  const{T,X,F,K,R}=checkPackage(pkg),base=opts.baseDir||'.';
  const load=r=>opts.data&&opts.data[r.name]!==undefined?opts.data[r.name]:readResource(r,base);
  const pkgMissing=[].concat((T.schema&&T.schema.missingValues)||['','—']);
  const lookups={};
  for(const r of pkg.resources.filter(r=>r['x-lookup'])){const l=r['x-lookup'],out=lookups[r.name]={};
    if(l.key==null){Object.assign(out,l.records?get({v:load(r)},l.records):load(r));continue}
    for(const x of records(load(r),l.records)){const k=get(x,l.key),v=get(x,l.value);if(k!=null&&v!=null)out[String(k)]=v}}
  const order=X.from,SRC=Object.fromEntries(order.map(n=>[n,R.get(n)]));
  const at=n=>SRC[n]['x-retrieved'],title=n=>SRC[n].title||n;
  const ents=new Map(),report={sources:{},disagreements:{},deprecated:0};
  for(const n of order){
    const s=SRC[n],M=s['x-map'],ctx={lookups,missing:pkgMissing.concat(s['x-missingValues']||[])};
    const Rp=report.sources[n]={title:title(n),records:0,matched:0,unmatchedCount:0,unmatched:[],issues:{},unmapped:[]};
    const recs=records(load(s),s['x-records']),maps=Object.entries(M.fields||{}).map(([k,m])=>[k,norm(m)]);
    const keyMap=norm(M.key),linkMap=M.link&&norm(M.link),ridMap=M.recordId&&norm(M.recordId);
    const used=new Set();for(const m of[...maps.map(x=>x[1]),keyMap,linkMap,ridMap].filter(Boolean)){[].concat(m.from||[]).forEach(p=>used.add(p));(m.template||'').replace(/\{([^}]*)\}/g,(_,p)=>used.add(p))}
    const ign=(M.ignore||[]).map(glob),leaves=new Map(),seen=new Set();
    const issue=(k,why,raw)=>{const x=Rp.issues[k+': '+why]||(Rp.issues[k+': '+why]={count:0,samples:[]});x.count++;if(x.samples.length<3)x.samples.push(raw)};
    const link=s.sources&&s.sources[0]&&s.sources[0].path||(/^https?:/.test(String(s.path))?s.path:'');
    for(const rec of recs){
      Rp.records++;walk(rec.v,[],leaves,ctx.missing);
      const km=mapValue(keyMap,rec,F.get(K),ctx);
      if(km.blank){if(Rp.unmatched.length<10)Rp.unmatched.push(rec.key);Rp.unmatchedCount++;if(km.issue)issue('key',km.issue,km.raw);continue}
      const key=km.v,recLink=linkMap&&mapValue(linkMap,rec,{type:'string'},ctx).v||link;
      // itemLink: each item of an array field carries the record's link as its url
      const items=(m,v)=>m.itemLink?v.map(x=>x&&typeof x==='object'?x:{v:String(x),url:recLink}):v.slice();
      if(seen.has(key)){
        // duplicates: "combine": a later record with the same key adds its items to the array fields; other fields keep the first record's value
        if(M.duplicates!=='combine'){(Rp.duplicates=Rp.duplicates||[]).push(key);continue}
        const e=ents.get(key);Rp.combined=(Rp.combined||0)+1;
        for(const[k,m]of maps){const fd=F.get(k);if(fd.type!=='array')continue;const r=mapValue(m,rec,fd,ctx);
          if(r.issue)issue(k,r.issue,r.raw);if(r.blank)continue;const v=items(m,r.v),ref=(e.refs[k]||[]).find(x=>x.source===n);
          if(!ref){(e.refs[k]=e.refs[k]||[]).push({source:n,record:String(ridMap&&mapValue(ridMap,rec,{type:'string'},ctx).v||km.raw),field:r.f,original:r.raw,v});e.count[n]++;continue}
          const have=new Set(ref.v.map(itemKey));for(const x of v)if(!have.has(itemKey(x))){have.add(itemKey(x));ref.v.push(x)}
          ref.original=[].concat(ref.original,r.raw)}
        continue}
      seen.add(key);Rp.matched++;
      let e=ents.get(key);if(!e)ents.set(key,e={key,refs:{},links:{},count:{}});
      e.links[n]=recLink;
      const record=String(ridMap&&mapValue(ridMap,rec,{type:'string'},ctx).v||km.raw);
      e.count[n]=0;
      for(const[k,m]of maps){const r=mapValue(m,rec,F.get(k),ctx);
        if(r.issue)issue(k,r.issue,r.raw);if(r.blank)continue;e.count[n]++;
        (e.refs[k]=e.refs[k]||[]).push({source:n,record,field:r.f,original:r.raw,v:F.get(k).type==='array'?items(m,r.v):r.v})}
      (e.refs[K]=e.refs[K]||[]).push({source:n,record,field:km.f,original:km.raw,v:key});
    }
    for(const[p,x]of leaves)if(!used.has(p)&&!ign.some(g=>g.test(p))&&![...used].some(u=>u.startsWith(p+'/')))Rp.unmapped.push({field:p,count:x.count,sample:x.sample});
    Rp.unmapped.sort((a,b)=>b.count-a.count||a.field.localeCompare(b.field));
  }
  const asOf=X.asOf||order.map(at).sort().pop();
  const S=X.survivorship||{},dep=X.deprecated||[],st=X.status,rows=[];
  const srcRank=n=>SRC[n]['x-priority']??1e6+order.indexOf(n);
  const FORM=Object.fromEntries(T.schema.fields.filter(f=>f['x-formula']!=null).map(f=>[f.name,parseFormula(f['x-formula'])]));
  const CL=S.classes,CLF=CL&&CL.field;
  for(const e of ents.values()){
    const row={},claims={},dis={},shown={};
    // the class field (survivorship.classes.field) is resolved first, with the table-wide rules, so its value can pick the rules
    for(const f of CLF?[F.get(CLF),...T.schema.fields.filter(x=>x.name!==CLF)]:T.schema.fields){
      if(f['x-formula']!=null){const{ast,fields}=FORM[f.name];let v=evalFormula(ast,row);
        v=Number.isFinite(v)?(f.type==='integer'?Math.round(v):v):null;row[f.name]=v;
        if(v!=null)claims[f.name]=[{value:v,rank:'preferred',why:'formula',refs:[],formula:String(f['x-formula']),inputs:fields}];continue}
      const refs=e.refs[f.name]||[];
      if(!refs.length){row[f.name]=blankOf(f);continue}
      // Rules, most specific last: table-wide, then the row's class, then the field, then the field within the class
      const cls=CLF&&f.name!==CLF&&CL.values&&CL.values[String(row[CLF])]||{};
      const base={...S,...cls},fr={...((S.fields||{})[f.name]||{}),...((cls.fields||{})[f.name]||{})},rule={...base,...fr},same=sameFn(f,rule);
      // Survivorship (MDM) / IRE reconciliation. Priority: the field's map, else the class's or package-wide map, else each
      // source's x-priority (lower wins); sources left out of a map rank after those in it. Stale: older than maxAgeDays or x-staleDays.
      const pr=n=>fr.priority?(n in fr.priority?fr.priority[n]:1e9+srcRank(n)):base.priority?(n in base.priority?base.priority[n]:1e9+srcRank(n)):srcRank(n);
      const stale=n=>{const a=fr.maxAgeDays??SRC[n]['x-staleDays']??base.maxAgeDays;return a!=null&&days(asOf,at(n))>a};
      // Trust that decays with age (as in Informatica MDM): the source's trust (the field's, class's or package-wide trust map, else
      // x-trust, default 1) times 0.5^(age / halfLifeDays), never below min × its trust. Without decay, trust doesn't fade.
      const dc=fr.decay??base.decay,tm=fr.trust??base.trust;
      const trust=n=>{const t=tm&&n in tm?tm[n]:SRC[n]['x-trust']??1;if(!dc||!dc.halfLifeDays)return t;
        return t*Math.max(dc.min??0,0.5**(Math.max(0,days(asOf,at(n)))/dc.halfLifeDays))};
      const refCmp=(a,b)=>stale(a.source)-stale(b.source)||pr(a.source)-pr(b.source)||at(b.source).localeCompare(at(a.source))||order.indexOf(a.source)-order.indexOf(b.source);
      // Statements: references giving the same value share one statement; deprecated values stand alone
      const C=[];
      for(const r of refs.slice().sort(refCmp)){
        const d=dep.find(d=>d.source===r.source&&d.field===f.name&&(d.key===undefined||String(d.key)===String(e.key))&&(d.value===undefined||String(d.value)===String(r.v)||String(d.value)===String(r.original)));
        if(d){C.push({value:r.v,rank:'deprecated',refs:[r],reason:d.reason});report.deprecated++;continue}
        const c=C.find(c=>c.rank!=='deprecated'&&same(c.value,r.v));if(c)c.refs.push(r);else C.push({value:r.v,rank:'normal',refs:[r]});
      }
      const live=C.filter(c=>c.rank!=='deprecated'),rules=rule.rules||['fresh','priority','recency'];
      const score={fresh:c=>c.refs.some(r=>!stale(r.source))?0:1,priority:c=>Math.min(...c.refs.map(r=>pr(r.source))),
        recency:c=>-Math.max(...c.refs.map(r=>Date.parse(at(r.source)))),majority:c=>-c.refs.length,
        completeness:c=>-Math.max(...c.refs.map(r=>e.count[r.source]||0)),trust:c=>-Math.max(...c.refs.map(r=>trust(r.source)))};
      live.sort((a,b)=>{for(const x of rules){const d=score[x](a)-score[x](b);if(d)return d}return refCmp(a.refs[0],b.refs[0])});
      // combine: "union" (array fields): the shown value is every distinct item of the live statements, best-ranked first; all of them are preferred
      // combineFrom: only those sources are combined; when none of them has a value, the usual rules pick one of the others
      const inU=c=>!rule.combineFrom||c.refs.some(r=>rule.combineFrom.includes(r.source)),U=live.filter(inU);
      const union=rule.combine==='union'&&f.type==='array'&&U.length>0;
      if(union){const out=[],have=new Set();for(const c of U){c.rank='preferred';c.why='union';for(const x of c.value)if(!have.has(itemKey(x))){have.add(itemKey(x));out.push(x)}}row[f.name]=out}
      else if(live.length){live[0].rank='preferred';row[f.name]=live[0].value}else row[f.name]=blankOf(f);
      // why the preferred statement won: the first rule that separates it from the runner-up ('order' when none does:
      // the first source in x-merge.from), or 'agree' / 'single' when there was nothing to choose between
      if(live.length&&!union)live[0].why=live.length>1?rules.find(x=>score[x](live[0])!==score[x](live[1]))||'order':live[0].refs.length>1?'agree':'single';
      if(f.name!==K)claims[f.name]=[...live,...C.filter(c=>c.rank==='deprecated')].map(c=>({value:c.value,rank:c.rank,
        refs:c.refs.map(r=>({source:r.source,record:r.record,field:r.field,original:r.original,retrieved:at(r.source),...(stale(r.source)?{stale:true}:{})})),
        ...(c.why?{why:c.why}:{}),...(c.reason?{reason:c.reason}:{})}));
      if(rule.flag!==false&&!union&&live.length>1){dis[f.name]=live.flatMap(c=>c.refs.map(r=>({s:title(r.source),id:r.source,v:r.v})));shown[f.name]=title(live[0].refs[0].source);
        report.disagreements[f.name]=(report.disagreements[f.name]||0)+1}
    }
    const srcs=order.filter(n=>n in e.links);
    row.src=srcs.map(n=>({n:title(n),u:e.links[n],id:n}));
    row.chk=srcs.map(at).sort().pop();
    row.claims=claims;
    if(Object.keys(dis).length){row.dis=dis;row.disShown=shown}
    if(st){const df=Object.keys(dis).map(k=>F.get(k).title||k);
      row[st.field||'status']=df.length?(st.disagree||'Sources disagree'):srcs.length>1?(st.verified||'Verified ({n} sources)').replace('{n}',srcs.length):(st.single||'Single source');
      row.note=df.length?'Disagree on: '+df.join(', '):srcs.length>1?'All values agree across '+srcs.map(title).join(', '):'Values from '+title(srcs[0])+' only'}
    rows.push(row);
  }
  report.entities=rows.length;
  const run={asOf,at:opts.now||new Date().toISOString()};
  return{spec:toSpec(pkg,T,X,asOf),rows,report,prov:()=>toProv(pkg,T,X,rows,run)};
}
function walk(o,p,leaves,missing){
  if(o&&typeof o==='object'&&!Array.isArray(o)){for(const k in o)walk(o[k],p.concat(k),leaves,missing);return}
  if(isBlank(o,missing)||(Array.isArray(o)&&!o.length))return;
  const k=ptr(p),x=leaves.get(k);if(x)x.count++;else leaves.set(k,{count:1,sample:Array.isArray(o)?'['+o.length+' items]':o});
}

// Merged resource -> build.js spec (columns from the schema fields and their x-table flags)
function toSpec(pkg,T,X,asOf){
  const D=T['x-table']||{},cols=[];
  for(const f of T.schema.fields){const x=f['x-table']||{};if(x.column===false)continue;
    const c={k:f.name,l:f.title||f.name};
    if(f.type==='number'||f.type==='integer')c.n=1;if(f.type==='integer')c.int=1;if(f.type==='boolean')c.bool=1;if(f.type==='array'&&!x.src)c.list=1;
    if(f.description)c.tip=f.description;
    if(f['x-formula']!=null)c.tip=(c.tip?c.tip+' · ':'')+'Computed: '+String(f['x-formula']).replace(/\{([^}]+)\}/g,(_,n)=>(T.schema.fields.find(x=>x.name===n.trim())||{}).title||n);
    if(f.unit&&symbol(f.unit))c.unit=symbol(f.unit);  // x-table.unit overrides; false hides it
    const{column,...rest}=x;Object.assign(c,rest);if(c.unit===false)delete c.unit;cols.push(c)}
  const st=X.status;
  if(st&&!cols.some(c=>c.k===(st.field||'status')))cols.splice(st.at??Math.min(2,cols.length),0,{k:st.field||'status',l:st.title||'Data Status',sel:1,...(st.tags?{tags:st.tags}:{})});
  if(!cols.some(c=>c.src))cols.push({k:'src',l:'Sources',src:1,...(D.srcTags?{tags:D.srcTags}:{})});
  const K=[].concat(T.schema.primaryKey)[0];
  const config={key:T.name,idCols:[K],fileName:T.name,...D.config};
  if(st&&!config.status)config.status={col:st.field||'status',colors:[['^Verified','#2f9e44'],['disagree','#ae3ec9'],['.','#868e96']]};
  const src=X.from.map(n=>pkg.resources.find(r=>r.name===n));
  return{title:T.title||pkg.title||T.name,subtitle:D.subtitle||T.description||'',notes:D.notes||'',config,cols,
    meta:{asOf,sources:Object.fromEntries(src.map(s=>[s.title||s.name,s['x-retrieved']])),sourceIds:Object.fromEntries(src.map(s=>[s.name,s.title||s.name]))}};
}

// W3C PROV-O as JSON-LD: sources and their records are entities; each source value is an entity derived from its
// record; each shown cell is an entity generated by this merge run and derived from the values that support it.
function toProv(pkg,T,X,rows,run){
  const K=[].concat(T.schema.primaryKey)[0],enc=s=>encodeURIComponent(String(s));
  const g=[],runId=`urn:hdt:run:${enc(T.name)}:${enc(run.at)}`,srcId=n=>`urn:hdt:source:${enc(n)}`;
  for(const n of X.from){const s=pkg.resources.find(r=>r.name===n);
    g.push({'@id':srcId(n),'@type':'prov:Entity','rdfs:label':s.title||n,
      'prov:atLocation':(s.sources&&s.sources[0]&&s.sources[0].path)||String(s.path||''),'prov:generatedAtTime':{'@value':s['x-retrieved'],'@type':'xsd:date'}})}
  // x-fetch: how each source was fetched, as a fetch activity run by a software agent that generated the source
  for(const n of X.from){const s=pkg.resources.find(r=>r.name===n),Fx=s['x-fetch'];if(!Fx)continue;
    const fid=`urn:hdt:fetch:${enc(n)}:${enc(Fx.startedAt||s['x-retrieved'])}`,a={'@id':fid,'@type':'prov:Activity','rdfs:label':'fetch '+(s.title||n)};
    if(Fx.startedAt)a['prov:startedAtTime']={'@value':Fx.startedAt,'@type':'xsd:dateTime'};
    if(Fx.endedAt)a['prov:endedAtTime']={'@value':Fx.endedAt,'@type':'xsd:dateTime'};
    if(Fx.endpoints)a['prov:used']=Fx.endpoints.map(u=>({'@id':u}));
    if(Fx.method)a['hdt:method']=Fx.method;if(Fx.arguments!==undefined)a['hdt:arguments']=JSON.stringify(Fx.arguments);
    if(Fx.records!=null)a['hdt:records']=Fx.records;if(Fx.commit)a['hdt:commit']=Fx.commit;if(Fx.note)a['rdfs:comment']=Fx.note;
    if(Fx.agent){const ag=Fx.agent,aid=`urn:hdt:agent:${enc(ag.name)}${ag.version?'@'+enc(ag.version):''}`;
      g.push({'@id':aid,'@type':['prov:Agent','prov:SoftwareAgent'],'rdfs:label':ag.name+(ag.version?' '+ag.version:''),...(ag.url?{'prov:atLocation':ag.url}:{})});
      a['prov:wasAssociatedWith']={'@id':aid}}
    g.push(a);Object.assign(g.find(x=>x['@id']===srcId(n)),{'prov:wasGeneratedBy':{'@id':fid}})}
  g.push({'@id':runId,'@type':'prov:Activity','rdfs:label':'merge into '+T.name,'prov:endedAtTime':{'@value':run.at,'@type':'xsd:dateTime'},
    'prov:used':X.from.map(n=>({'@id':srcId(n)}))});
  const recs=new Set();
  for(const row of rows)for(const[f,cl]of Object.entries(row.claims)){
    const support=[];
    for(const c of cl)for(const r of c.refs){
      const rec=`urn:hdt:record:${enc(r.source)}:${enc(r.record)}`,val=`urn:hdt:value:${enc(r.source)}:${enc(r.record)}:${enc(f)}`;
      if(!recs.has(rec)){recs.add(rec);g.push({'@id':rec,'@type':'prov:Entity','prov:hadPrimarySource':{'@id':srcId(r.source)}})}
      const v={'@id':val,'@type':'prov:Entity','prov:value':r.original,'hdt:field':r.field,'hdt:rank':c.rank,'prov:wasDerivedFrom':{'@id':rec},
        'prov:generatedAtTime':{'@value':r.retrieved,'@type':'xsd:date'}};
      if(c.rank==='deprecated')Object.assign(v,{'prov:invalidatedAtTime':{'@value':run.at,'@type':'xsd:dateTime'},'rdfs:comment':c.reason});
      g.push(v);if(c.rank==='preferred')support.push({'@id':val});
    }
    for(const c of cl)if(c.formula)support.push(...c.inputs.filter(n=>row.claims[n]).map(n=>({'@id':`urn:hdt:cell:${enc(T.name)}:${enc(row[K])}:${enc(n)}`})));
    if(support.length)g.push({'@id':`urn:hdt:cell:${enc(T.name)}:${enc(row[K])}:${enc(f)}`,'@type':'prov:Entity','prov:value':row[f],...(cl[0]&&cl[0].formula?{'hdt:formula':cl[0].formula}:{}),
      'prov:wasGeneratedBy':{'@id':runId},'prov:wasDerivedFrom':support});
  }
  return{'@context':{prov:'http://www.w3.org/ns/prov#',rdfs:'http://www.w3.org/2000/01/rdf-schema#',xsd:'http://www.w3.org/2001/XMLSchema#',
    hdt:'https://github.com/ddonnelly19/html-data-table/ns#'},'@graph':g};
}

module.exports={merge,convert,unit,symbol,parseCSV,checkPackage,parseFormula,evalFormula,UNITS};

if(require.main===module){
  const a=process.argv.slice(2),flag=n=>{const i=a.indexOf(n);if(i<0)return null;const v=a[i+1];a.splice(i,2);return v};
  const specOut=flag('--spec'),dataOut=flag('--data'),repOut=flag('--report'),provOut=flag('--prov'),manOut=flag('--manage');
  const[pkgFile,out]=a;
  if(!pkgFile||a.length>2){console.error('Usage: node merge.js datapackage.json [out.html] [--spec spec.json] [--data data.json] [--report report.json] [--prov prov.jsonld] [--manage manage.html]');process.exit(1)}
  let res;
  try{res=merge(JSON.parse(fs.readFileSync(pkgFile,'utf8')),{baseDir:path.dirname(path.resolve(pkgFile))})}
  catch(e){console.error(e.message);process.exit(1)}
  const{spec,rows,report}=res,w=(f,v)=>f&&fs.writeFileSync(f,JSON.stringify(v,null,1)+'\n');
  w(specOut,spec);w(dataOut,rows);w(repOut,report);if(provOut)fs.writeFileSync(provOut,JSON.stringify(res.prov())+'\n');
  for(const[n,r]of Object.entries(report.sources)){
    console.log(`${r.title} [${n}]: ${r.records} records, ${r.matched} matched, ${r.unmatchedCount} without a key${r.duplicates?', '+r.duplicates.length+' duplicate keys':''}${r.combined?', '+r.combined+' combined into earlier records':''}`);
    for(const[k,x]of Object.entries(r.issues))console.log(`  ${x.count}× ${k} (e.g. ${x.samples.map(s=>JSON.stringify(s)).join(', ')})`);
    if(r.unmapped.length)console.log(`  ${r.unmapped.length} unmapped fields: `+r.unmapped.slice(0,8).map(u=>`${u.field} (${u.count})`).join(', ')+(r.unmapped.length>8?', …':''));
  }
  const d=Object.entries(report.disagreements);
  console.log(`${report.entities} rows; disagreements: `+(d.length?d.map(([k,n])=>k+' '+n).join(', '):'none')+(report.deprecated?`; ${report.deprecated} deprecated values`:''));
  // data management page, linked both ways with the table page
  const rel=(from,to)=>path.relative(path.dirname(path.resolve(from)),path.resolve(to)).split(path.sep).join('/');
  if(manOut){fs.writeFileSync(manOut,require('./manage.js').manage(JSON.parse(fs.readFileSync(pkgFile,'utf8')),res,{tableHref:out&&rel(manOut,out)}));console.log('wrote '+manOut)
    if(out)spec.links=[...(spec.links||[]),{href:rel(out,manOut),text:'Data management',tip:'Sources, survivorship rules, field mapping, conflicts and deprecated values'}]}
  if(out){fs.writeFileSync(out,require('./build.js').build(spec,rows));console.log('wrote '+out)}
}
