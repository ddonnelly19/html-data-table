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

const {UNITS,unit,symbol,convert,seg,ptr,get,getAll,glob,parseCSV,parseText,records,isBlank,num,norm,mapValue}=/** @type {any} */ (require('../feed/mapping.js'));
const rules=require('./constraints.js');

/** @typedef {Record<string,any>} Obj */

/** @param {Obj} r @param {string} base @returns {any} */
function readResource(r,base){
  const at=(/** @type {string} */ p)=>`source ${r.name}${p?' ('+p+')':''}`;
  try{if(r.data!==undefined)return typeof r.data==='string'?parseText(r.data,r.format||'json',r.dialect):r.data}
  catch(e){throw new Error(`${at('')}: ${/** @type {Error} */ (e).message}`)}
  const files=/** @type {string[]} */ ([]).concat(r.path),all=/** @type {any[]} */ ([]);
  for(const p of files){
    const f=path.resolve(base,p);let text;
    try{text=fs.readFileSync(f,'utf8')}catch(e){throw new Error(`${at(p)}: ${/** @type {any} */ (e).code==='ENOENT'?'file not found':/** @type {Error} */ (e).message}`)}
    const format=r.format||(/\.csv$/i.test(f)?'csv':/\.(tsv|tab)$/i.test(f)?'tsv':/\.(ndjson|jsonl)(\.txt)?$/i.test(f)?'ndjson':'json');
    let d;try{d=parseText(text,format,r.dialect)}catch(e){throw new Error(`${at(p)}: ${/** @type {Error} */ (e).message}`)}
    if(files.length===1)return d;all.push(...[].concat(d));
  }
  return all;
}

// ---- Mapping one value ----
const ID=/^[a-z0-9][a-z0-9_.-]*$/,DATE=/^\d{4}-\d{2}-\d{2}$/;


// ---- Package checks ----
const RULES=['fresh','priority','recency','majority','completeness','trust'];
/** @param {string[]} e */
const fail=e=>new Error('datapackage.json has '+e.length+' problem'+(e.length>1?'s':'')+':\n  '+e.join('\n  '));
/** @param {Obj} pkg @returns {{T:Obj, X:Obj, F:Map<string,Obj>, K:string, R:Map<string,Obj>}} */
function checkPackage(pkg){
  const e=[];
  if(!pkg||!Array.isArray(pkg.resources))throw fail(['resources is required']);
  const R=new Map();
  pkg.resources.forEach((/** @type {Obj} */ r,/** @type {number} */ i)=>{const at=`resources[${i}]`+(r&&r.name?` (${r.name})`:'');
    if(!r||typeof r.name!=='string'||!ID.test(r.name))e.push(at+': name is required: a unique id such as "network-a" (lower case letters, digits, - _ .)');
    else if(R.has(r.name))e.push(at+': duplicate name');else R.set(r.name,r);
    if(r&&r.path===undefined&&r.data===undefined)e.push(at+': path or data is required')});
  const targets=pkg.resources.filter((/** @type {Obj} */ r)=>r&&r['x-merge']);
  if(targets.length!==1){e.push('exactly one resource needs x-merge (the merged table); found '+targets.length);throw fail(e)}
  const T=targets[0],X=T['x-merge'],schema=T.schema||{},F=new Map();
  if(!Array.isArray(schema.fields)||!schema.fields.length)e.push(`${T.name}: schema.fields is required`);
  for(const[i,f]of(schema.fields||[]).entries()){
    if(!f||!f.name){e.push(`${T.name}: schema.fields[${i}]: name is required`);continue}
    if(F.has(f.name))e.push(`${T.name}: duplicate field "${f.name}"`);F.set(f.name,f);
    if(f.type&&!['string','number','integer','boolean','date','datetime','array'].includes(f.type))e.push(`field ${f.name}: unknown type "${f.type}"`);
    if(f.unit&&!unit(f.unit))e.push(`field ${f.name}: unknown unit "${f.unit}" (use a UCUM code such as kg, [lb_av], km/h, Cel)`);
    for(const p of rules.problems(f))e.push(`field ${f.name}: ${p}`);
  }
  const pk=/** @type {string[]} */ ([]).concat(schema.primaryKey||[]);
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
        if(Fx.endpoints!=null&&!(Array.isArray(Fx.endpoints)&&Fx.endpoints.every((/** @type {any} */ u)=>typeof u==='string')))e.push(at+': x-fetch.endpoints must be a list of URLs');
        for(const k of['startedAt','endedAt'])if(Fx[k]!=null&&isNaN(Date.parse(Fx[k])))e.push(`${at}: x-fetch.${k} must be an ISO 8601 date-time`)}}
    const Cv=s['x-convert'];if(Cv!=null&&!(typeof Cv==='object'&&Cv.agent&&typeof Cv.agent.name==='string'))e.push(at+': x-convert must be an object with agent.name');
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
        else if(unit(f.unit)&&UNITS[/** @type {string} */ (unit(m.unit))].d!==UNITS[/** @type {string} */ (unit(f.unit))].d)e.push(`${at} ${k}: cannot convert ${m.unit} to ${f.unit}`)}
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
    catch(x){e.push(`${at}: ${/** @type {Error} */ (x).message}`)}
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
/** @param {Obj} field @param {Obj} rule @returns {(a:any, b:any) => boolean} */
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
const FUNCS=Object.assign(Object.create(null),{min:Math.min,max:Math.max,abs:Math.abs,sqrt:Math.sqrt,round:(/** @type {number} */ x,d=0)=>Math.round(x*10**d)/10**d});
/** @param {any} src @returns {{ast:any, fields:string[]}} */
function parseFormula(src){
  const toks=/** @type {any[]} */ ([]);const re=/\s*(?:(\d+(?:\.\d*)?|\.\d+)|\{([^{}]+)\}|([A-Za-z_]\w*)|([-+*/^(),]))/y;let m,i=0;
  const s=String(src).trim();while(i<s.length){re.lastIndex=i;m=re.exec(s);if(!m)throw new Error(`can't read "${s.slice(i)}"`);i=re.lastIndex;
    toks.push(m[1]!=null?{n:+m[1]}:m[2]!=null?{f:m[2].trim()}:m[3]!=null?{id:m[3]}:{op:m[4]})}
  let p=0;const peek=()=>toks[p],eat=(/** @type {string} */ o)=>{if(peek()&&peek().op===o){p++;return true}return false};
  const need=(/** @type {string} */ o)=>{if(!eat(o))throw new Error(`expected "${o}"`)};
  /** @returns {any} */
  const expr=()=>{let a=term();for(;;){if(eat('+'))a={op:'+',a,b:term()};else if(eat('-'))a={op:'-',a,b:term()};else return a}};
  /** @returns {any} */
  const term=()=>{let a=pow();for(;;){if(eat('*'))a={op:'*',a,b:pow()};else if(eat('/'))a={op:'/',a,b:pow()};else return a}};
  /** @returns {any} */
  const pow=()=>{const a=unary();return eat('^')?{op:'^',a,b:pow()}:a};
  /** @returns {any} */
  const unary=()=>eat('-')?{op:'neg',a:unary()}:eat('+')?unary():atom();
  /** @returns {any} */
  const atom=()=>{const t=toks[p++];if(!t)throw new Error('unexpected end');
    if(t.n!=null)return{n:t.n};if(t.f!=null)return{f:t.f};
    if(t.id!=null){if(!Object.hasOwn(FUNCS,t.id))throw new Error(`unknown function "${t.id}" (use ${Object.keys(FUNCS).join(', ')})`);need('(');const args=[];
      if(!eat(')')){do args.push(expr());while(eat(','));need(')')}return{fn:t.id,args}}
    if(t.op==='('){const a=expr();need(')');return a}throw new Error(`unexpected "${t.op}"`)};
  const ast=expr();if(p<toks.length)throw new Error(`unexpected "${toks[p].op||toks[p].id||toks[p].f||toks[p].n}"`);
  const fields=/** @type {string[]} */ ([]);(/** @param {any} x */ function w(x){if(x.f!=null)fields.includes(x.f)||fields.push(x.f);if(x.a)w(x.a);if(x.b)w(x.b);(x.args||[]).forEach(w)})(ast);
  return{ast,fields};
}
/** @param {any} x @param {Obj} row @returns {number} */
function evalFormula(x,row){
  if(x.n!=null)return x.n;if(x.f!=null){const v=row[x.f];return typeof v==='number'?v:NaN}
  if(x.fn)return FUNCS[x.fn](...x.args.map((/** @type {any} */ a)=>evalFormula(a,row)));
  const a=evalFormula(x.a,row);if(x.op==='neg')return -a;const b=evalFormula(x.b,row);
  return x.op==='+'?a+b:x.op==='-'?a-b:x.op==='*'?a*b:x.op==='/'?a/b:a**b;
}
/** @param {string} a @param {string} b @returns {number} */
const days=(a,b)=>(Date.parse(a)-Date.parse(b))/864e5;
// a list item's text, for matching items across records and sources
/** @param {any} x @returns {string} */
const itemKey=x=>String(x&&typeof x==='object'?x.v??x.name??'':x).trim().toLowerCase();
/** @param {Obj} f @returns {any} */
const blankOf=f=>f.type==='number'||f.type==='integer'?null:f.type==='array'?[]:'—';

// ---- Merge ----
// opts: {baseDir, data: {resourceName: data}} (data replaces that resource's file), now (ISO time of the run)
// Returns spec and rows for build.js (kept for existing callers), the report, `package` (the package as merged, with what feed
// sources filled in), `view` and `feed()` (the merged table as a feed plus the view: what packages/table/from-feed.js reads),
// and prov() (PROV-O).
/** @param {Obj} pkg @param {{baseDir?:string, data?:Obj, now?:string}} [opts] @returns {{spec:Obj, rows:Obj[], report:Obj, inputs:Record<string,{key:any, rec:{key?:any, v:any}}[]>, lookups:Obj, package:Obj, view:Obj, prov:() => Obj, feed:(o?:{provenance?:string}) => {files:Record<string,string>, sets:string[]}}} */
function merge(pkg,opts={}){
  const base=opts.baseDir||'.';
  {const rf=require('./feed-sources.js').resolveFeeds(pkg,base,opts.data||{});pkg=rf.pkg;opts={...opts,data:{...rf.data,...opts.data}}}  // sources given as feeds (format "odata")
  const{T,X,F,K,R}=checkPackage(pkg);
  const load=(/** @type {Obj} */ r)=>opts.data&&opts.data[r.name]!==undefined?opts.data[r.name]:readResource(r,base);
  const pkgMissing=/** @type {string[]} */ ([]).concat((T.schema&&T.schema.missingValues)||['','—']);
  /** @type {Obj} */ const lookups={};
  for(const r of pkg.resources.filter((/** @type {Obj} */ r)=>r['x-lookup'])){const l=r['x-lookup'],out=lookups[r.name]=/** @type {Obj} */ ({});
    if(l.key==null){Object.assign(out,l.records?get({v:load(r)},l.records):load(r));continue}
    for(const x of records(load(r),l.records)){const k=get(x,l.key),v=get(x,l.value);if(k!=null&&v!=null)out[String(k)]=v}}
  const order=X.from,SRC=/** @type {Record<string,Obj>} */ (Object.fromEntries(order.map((/** @type {string} */ n)=>[n,R.get(n)])));
  const at=(/** @type {string} */ n)=>SRC[n]['x-retrieved'],title=(/** @type {string} */ n)=>SRC[n].title||n;
  const inputs=/** @type {Record<string,{key:any, rec:{key?:any, v:any}}[]>} */ ({}),ents=/** @type {Map<string,Obj>} */ (new Map()),report=/** @type {Obj} */ ({sources:{},disagreements:{},deprecated:0,issues:{}});
  for(const n of order){
    const s=SRC[n],M=s['x-map'],ctx={lookups,missing:pkgMissing.concat(s['x-missingValues']||[])};
    /** @type {Obj} */ const Rp=report.sources[n]={title:title(n),records:0,matched:0,unmatchedCount:0,unmatched:[],issues:{},unmapped:[],fields:[]};
    const recs=records(load(s),s['x-records']),maps=/** @type {[string,Obj][]} */ (Object.entries(M.fields||{}).map(([k,m])=>[k,norm(m)]));
    const keyMap=norm(M.key),linkMap=M.link&&norm(M.link),ridMap=M.recordId&&norm(M.recordId);
    const used=/** @type {Set<string>} */ (new Set());for(const m of[...maps.map(x=>x[1]),keyMap,linkMap,ridMap].filter(Boolean)){/** @type {string[]} */ ([]).concat(m.from||[],m.itemNote||[],typeof m.itemLink==='string'?m.itemLink:[]).forEach(p=>used.add(p));(m.template||'').replace(/\{([^}]*)\}/g,(/** @type {string} */ _,/** @type {string} */ p)=>{used.add(p);return ''})}
    const ign=(M.ignore||[]).map(glob),leaves=/** @type {Map<string,{count:number,sample:any,type?:string}>} */ (new Map()),seen=/** @type {Set<any>} */ (new Set());
    const issue=(/** @type {string} */ k,/** @type {string} */ why,/** @type {any} */ raw)=>{const x=Rp.issues[k+': '+why]||(Rp.issues[k+': '+why]={count:0,samples:[]});x.count++;if(x.samples.length<3)x.samples.push(raw)};
    const link=s.sources&&s.sources[0]&&s.sources[0].path||(/^https?:/.test(String(s.path))?s.path:'');
    for(const rec of recs){
      Rp.records++;walk(rec.v,[],leaves,ctx.missing);
      const km=mapValue(keyMap,rec,F.get(K),ctx);
      (inputs[n]=inputs[n]||[]).push({key:km.blank?null:km.v,rec});
      if(km.blank){if(Rp.unmatched.length<10)Rp.unmatched.push(rec.key);Rp.unmatchedCount++;if(km.issue)issue('key',km.issue,km.raw);continue}
      const key=km.v,recLink=linkMap&&mapValue(linkMap,rec,{type:'string'},ctx).v||link;
      // itemLink: each item of an array field carries the record's link as its url, or the address at itemLink when that is a pointer; itemNote: and the value at this pointer as its note
      const items=(/** @type {Obj} */ m,/** @type {any[]} */ v)=>{const note=m.itemNote&&get(rec,m.itemNote),url=typeof m.itemLink==='string'&&get(rec,m.itemLink)||recLink;return m.itemLink||note?v.map((/** @type {any} */ x)=>x&&typeof x==='object'?x:{v:String(x),...(m.itemLink?{url}:{}),...(note?{note:String(note)}:{})}):v.slice()};
      if(seen.has(key)){
        // duplicates: "combine": a later record with the same key adds its items to the array fields; other fields keep the first record's value
        if(M.duplicates!=='combine'){(Rp.duplicates=Rp.duplicates||[]).push(key);continue}
        const e=/** @type {Obj} */ (ents.get(key));Rp.combined=(Rp.combined||0)+1;
        for(const[k,m]of maps){const fd=/** @type {Obj} */ (F.get(k));if(fd.type!=='array')continue;const r=mapValue(m,rec,fd,ctx);
          if(r.issue)issue(k,r.issue,r.raw);if(r.blank)continue;const v=items(m,r.v),ref=(e.refs[k]||[]).find((/** @type {Obj} */ x)=>x.source===n);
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
        (e.refs[k]=e.refs[k]||[]).push({source:n,record,field:r.f,original:r.raw,v:/** @type {Obj} */ (F.get(k)).type==='array'?items(m,r.v):r.v})}
      (e.refs[K]=e.refs[K]||[]).push({source:n,record,field:km.f,original:km.raw,v:key});
    }
    Rp.fields=listFields(leaves);
    for(const[p,x]of leaves)if(x.count&&!used.has(p)&&!ign.some((/** @type {RegExp} */ g)=>g.test(p))&&![...used].some(u=>u.startsWith(p+'/')))Rp.unmapped.push({field:p,count:x.count,sample:x.sample});
    Rp.unmapped.sort((/** @type {Obj} */ a,/** @type {Obj} */ b)=>b.count-a.count||a.field.localeCompare(b.field));
  }
  const asOf=/** @type {string} */ (X.asOf||order.map(at).sort().pop());
  const S=X.survivorship||{},dep=X.deprecated||[],st=X.status,rows=/** @type {Obj[]} */ ([]);
  const srcRank=(/** @type {string} */ n)=>SRC[n]['x-priority']??1e6+order.indexOf(n);
  const FORM=/** @type {Obj} */ (Object.fromEntries(T.schema.fields.filter((/** @type {Obj} */ f)=>f['x-formula']!=null).map((/** @type {Obj} */ f)=>[f.name,parseFormula(f['x-formula'])])));
  const CL=S.classes,CLF=CL&&CL.field;
  // Value rules (a field's constraints, constraints.js). A source's value that breaks one is reported with that source; a
  // computed or combined value, a missing required value and a repeated unique one with the merged table (report.issues).
  // Each sample is the value and the key of its row (keys, in the same order). Nothing is dropped.
  const CHECK=/** @type {Record<string,((v:any)=>string[])|null>} */ (Object.fromEntries(T.schema.fields.map((/** @type {Obj} */ f)=>[f.name,rules.checker(f)])));
  const broke=(/** @type {Obj} */ issues,/** @type {string} */ field,/** @type {string} */ why,/** @type {any} */ sample,/** @type {any} */ key)=>{
    const k=field+': '+why,x=issues[k]=issues[k]||{count:0,samples:[],field,keys:[]};x.count++;if(x.samples.length<3){x.samples.push(sample);x.keys.push(key)}};
  const given=(/** @type {Obj} */ r)=>rules.plain(r.v)===rules.plain(r.original)||String(r.v)===String(r.original)?r.v:`${Array.isArray(r.v)?r.v.map(itemKey).join('; '):typeof r.v==='number'?+r.v.toPrecision(12):r.v} (given as ${typeof r.original==='object'?JSON.stringify(r.original):r.original})`;
  for(const e of ents.values()){
    const row=/** @type {Obj} */ ({}),claims=/** @type {Obj} */ ({}),dis=/** @type {Obj} */ ({}),shown=/** @type {Obj} */ ({});
    // the class field (survivorship.classes.field) is resolved first, with the table-wide rules, so its value can pick the rules
    for(const f of CLF?[F.get(CLF),...T.schema.fields.filter((/** @type {Obj} */ x)=>x.name!==CLF)]:T.schema.fields){
      if(f['x-formula']!=null){const{ast,fields}=FORM[f.name];let v=/** @type {number|null} */ (evalFormula(ast,row));
        v=Number.isFinite(v)?(f.type==='integer'?Math.round(/** @type {number} */ (v)):v):null;row[f.name]=v;
        if(v!=null)claims[f.name]=[{value:v,rank:'preferred',why:'formula',refs:[],formula:String(f['x-formula']),inputs:fields}];
        const chk=CHECK[f.name];if(chk)for(const why of chk(v))broke(report.issues,f.name,why,v,e.key);continue}
      const refs=e.refs[f.name]||[];
      if(!refs.length){row[f.name]=blankOf(f);continue}
      // Rules, most specific last: table-wide, then the row's class, then the field, then the field within the class
      const cls=CLF&&f.name!==CLF&&CL.values&&CL.values[String(row[CLF])]||{};
      const base={...S,...cls},fr={...((S.fields||{})[f.name]||{}),...((cls.fields||{})[f.name]||{})},rule={...base,...fr},same=sameFn(f,rule),chk=CHECK[f.name],combined=rule.combine==='union'&&f.type==='array';
      // Survivorship (MDM) / IRE reconciliation. Priority: the field's map, else the class's or package-wide map, else each
      // source's x-priority (lower wins); sources left out of a map rank after those in it. Stale: older than maxAgeDays or x-staleDays.
      const pr=(/** @type {string} */ n)=>fr.priority?(n in fr.priority?fr.priority[n]:1e9+srcRank(n)):base.priority?(n in base.priority?base.priority[n]:1e9+srcRank(n)):srcRank(n);
      const stale=(/** @type {string} */ n)=>{const a=fr.maxAgeDays??SRC[n]['x-staleDays']??base.maxAgeDays;return a!=null&&days(asOf,at(n))>a};
      // Trust that decays with age (as in Informatica MDM): the source's trust (the field's, class's or package-wide trust map, else
      // x-trust, default 1) times 0.5^(age / halfLifeDays), never below min × its trust. Without decay, trust doesn't fade.
      const dc=fr.decay??base.decay,tm=fr.trust??base.trust;
      const trust=(/** @type {string} */ n)=>{const t=tm&&n in tm?tm[n]:SRC[n]['x-trust']??1;if(!dc||!dc.halfLifeDays)return t;
        return t*Math.max(dc.min??0,0.5**(Math.max(0,days(asOf,at(n)))/dc.halfLifeDays))};
      const refCmp=(/** @type {Obj} */ a,/** @type {Obj} */ b)=>Number(stale(a.source))-Number(stale(b.source))||pr(a.source)-pr(b.source)||at(b.source).localeCompare(at(a.source))||order.indexOf(a.source)-order.indexOf(b.source);
      // Statements: references giving the same value share one statement; deprecated values stand alone
      const C=/** @type {Obj[]} */ ([]);
      for(const r of refs.slice().sort(refCmp)){
        const d=dep.find((/** @type {Obj} */ d)=>d.source===r.source&&d.field===f.name&&(d.key===undefined||String(d.key)===String(e.key))&&(d.value===undefined||String(d.value)===String(r.v)||String(d.value)===String(r.original)));
        if(d){C.push({value:r.v,rank:'deprecated',refs:[r],reason:d.reason});report.deprecated++;continue}
        if(chk&&!combined)for(const why of chk(r.v))broke(report.sources[r.source].issues,f.name,why,given(r),e.key);
        const c=C.find((/** @type {Obj} */ c)=>c.rank!=='deprecated'&&same(c.value,r.v));if(c)c.refs.push(r);else C.push({value:r.v,rank:'normal',refs:[r]});
      }
      const live=C.filter((/** @type {Obj} */ c)=>c.rank!=='deprecated'),rules=rule.rules||['fresh','priority','recency'];
      const score=/** @type {Record<string,(c:Obj)=>number>} */ ({fresh:c=>c.refs.some((/** @type {Obj} */ r)=>!stale(r.source))?0:1,priority:c=>Math.min(...c.refs.map((/** @type {Obj} */ r)=>pr(r.source))),
        recency:c=>-Math.max(...c.refs.map((/** @type {Obj} */ r)=>Date.parse(at(r.source)))),majority:c=>-c.refs.length,
        completeness:c=>-Math.max(...c.refs.map((/** @type {Obj} */ r)=>e.count[r.source]||0)),trust:c=>-Math.max(...c.refs.map((/** @type {Obj} */ r)=>trust(r.source)))});
      live.sort((/** @type {Obj} */ a,/** @type {Obj} */ b)=>{for(const x of rules){const d=score[x](a)-score[x](b);if(d)return d}return refCmp(a.refs[0],b.refs[0])});
      // combine: "union" (array fields): the shown value is every distinct item of the live statements, best-ranked first; all of them are preferred
      // combineFrom: only those sources are combined; when none of them has a value, the usual rules pick one of the others
      const inU=(/** @type {Obj} */ c)=>!rule.combineFrom||c.refs.some((/** @type {Obj} */ r)=>rule.combineFrom.includes(r.source)),U=live.filter(inU);
      const union=combined&&U.length>0;
      if(union){const out=[],have=new Set();for(const c of U){c.rank='preferred';c.why='union';for(const x of c.value)if(!have.has(itemKey(x))){have.add(itemKey(x));out.push(x)}}row[f.name]=out;
        if(chk)for(const why of chk(out))broke(report.issues,f.name,why,out.map(itemKey).join('; '),e.key)}
      else if(live.length){live[0].rank='preferred';row[f.name]=live[0].value}else row[f.name]=blankOf(f);
      // why the preferred statement won: the first rule that separates it from the runner-up ('order' when none does:
      // the first source in x-merge.from), or 'agree' / 'single' when there was nothing to choose between
      if(live.length&&!union)live[0].why=live.length>1?rules.find((/** @type {string} */ x)=>score[x](live[0])!==score[x](live[1]))||'order':live[0].refs.length>1?'agree':'single';
      if(f.name!==K)claims[f.name]=[...live,...C.filter((/** @type {Obj} */ c)=>c.rank==='deprecated')].map(c=>({value:c.value,rank:c.rank,
        refs:c.refs.map((/** @type {Obj} */ r)=>({source:r.source,record:r.record,field:r.field,original:r.original,retrieved:at(r.source),...(stale(r.source)?{stale:true}:{})})),
        ...(c.why?{why:c.why}:{}),...(c.reason?{reason:c.reason}:{})}));
      if(rule.flag!==false&&!union&&live.length>1){dis[f.name]=live.flatMap((/** @type {Obj} */ c)=>c.refs.map((/** @type {Obj} */ r)=>({s:title(r.source),id:r.source,v:r.v})));shown[f.name]=title(live[0].refs[0].source);
        report.disagreements[f.name]=(report.disagreements[f.name]||0)+1}
    }
    const srcs=order.filter((/** @type {string} */ n)=>n in e.links);
    row.src=srcs.map((/** @type {string} */ n)=>({n:title(n),u:e.links[n],id:n}));
    row.chk=srcs.map(at).sort().pop();
    row.claims=claims;
    if(Object.keys(dis).length){row.dis=dis;row.disShown=shown}
    if(st){const df=Object.keys(dis).map(k=>/** @type {Obj} */ (F.get(k)).title||k);
      row[st.field||'status']=df.length?(st.disagree||'Sources disagree'):srcs.length>1?(st.verified||'Verified ({n} sources)').replace('{n}',String(srcs.length)):(st.single||'Single source');
      row.note=df.length?'Disagree on: '+df.join(', '):srcs.length>1?'All values agree across '+srcs.map(title).join(', '):'Values from '+title(srcs[0])+' only'}
    rows.push(row);
  }
  for(const f of T.schema.fields){const C=f.constraints||{},seen=/** @type {Set<string>} */ (new Set());
    if(C.required||C.unique)for(const row of rows){const v=row[f.name];
      if(rules.blank(v)){if(C.required)broke(report.issues,f.name,'required, but the row has no value','—',row[K]);continue}
      if(C.unique){const k=rules.plain(v);if(seen.has(k))broke(report.issues,f.name,'repeated, but values must be unique',v,row[K]);else seen.add(k)}}}
  report.entities=rows.length;
  const run={asOf,at:opts.now||new Date().toISOString()};
  const spec=toSpec(pkg,T,X,asOf);
  return{spec,rows,report,inputs,lookups,package:pkg,prov:()=>toProv(pkg,T,X,rows,run),view:toView(pkg,T,X,asOf),
    feed:(/** @type {{provenance?:string}} */ o={})=>require('./odata.js').toOData(pkg,{rows,spec},o)};
}
/** Every field the records have, in the order met; count 0 when it is always blank (an object that is sometimes null is not a field). @param {Map<string,{count:number,sample:any,type?:string}>} leaves */
function listFields(leaves){
  const parents=new Set();for(const p of leaves.keys())for(let i=p.lastIndexOf('/');i>0;i=p.lastIndexOf('/',i-1))parents.add(p.slice(0,i));
  return[...leaves].filter(([p,x])=>x.count||!parents.has(p)).map(([field,x])=>({field,count:x.count,sample:x.sample,...(x.type?{type:x.type}:{})}));
}
/** The same for records on their own, for a source added on the data management page. @param {{v:any}[]} recs @param {string[]} missing */
function sourceFields(recs,missing){const leaves=new Map();for(const r of recs)walk(r.v,[],leaves,missing);return listFields(leaves)}
/** @param {any} o @param {string[]} p @param {Map<string,{count:number,sample:any,type?:string}>} leaves @param {string[]} missing */
function walk(o,p,leaves,missing){
  if(o&&typeof o==='object'&&!Array.isArray(o)){for(const k in o)walk(o[k],p.concat(k),leaves,missing);return}
  const k=ptr(p);let x=leaves.get(k);if(!x)leaves.set(k,x={count:0,sample:null,...(Array.isArray(o)?{type:'array'}:{})});
  if(isBlank(o,missing)||(Array.isArray(o)&&!o.length))return;
  if(!x.count++){x.sample=Array.isArray(o)?'['+o.length+' items]':o;x.type=Array.isArray(o)?'array':typeof o}
}

// Merged resource -> build.js spec (columns from the schema fields and their x-table flags)
/** @param {Obj} pkg @param {Obj} T @param {Obj} X @param {string} asOf @returns {Obj} */
function toSpec(pkg,T,X,asOf){
  const D=T['x-table']||{},cols=/** @type {Obj[]} */ ([]);
  for(const f of T.schema.fields){const x=f['x-table']||{};if(x.column===false)continue;
    const c=/** @type {Obj} */ ({k:f.name,l:f.title||f.name});
    if(f.type==='number'||f.type==='integer')c.n=1;if(f.type==='integer')c.int=1;if(f.type==='boolean')c.bool=1;if(f.type==='date'||f.type==='datetime')c.date=1;if(f.type==='array'&&!x.src)c.list=1;
    if(f.description)c.tip=f.description;
    if(f['x-formula']!=null)c.tip=(c.tip?c.tip+' · ':'')+'Computed: '+String(f['x-formula']).replace(/\{([^}]+)\}/g,(_,n)=>(T.schema.fields.find((/** @type {Obj} */ x)=>x.name===n.trim())||{}).title||n);
    if(f.unit&&symbol(f.unit))c.unit=symbol(f.unit);  // x-table.unit overrides; false hides it
    const{column,...rest}=x;Object.assign(c,rest);if(c.unit===false)delete c.unit;cols.push(c)}
  const st=X.status;
  if(st&&!cols.some(c=>c.k===(st.field||'status')))cols.splice(st.at??Math.min(2,cols.length),0,{k:st.field||'status',l:st.title||'Data Status',sel:1,...(st.tags?{tags:st.tags}:{})});
  if(!cols.some(c=>c.src))cols.push({k:'src',l:'Sources',src:1,...(D.srcTags?{tags:D.srcTags}:{})});
  const K=/** @type {string[]} */ ([]).concat(T.schema.primaryKey)[0];
  const config={key:T.name,idCols:[K],fileName:T.name,...D.config};
  if(st&&!config.status)config.status={col:st.field||'status',colors:[['^Verified','#2f9e44'],['disagree','#ae3ec9'],['.','#868e96']]};
  const src=X.from.map((/** @type {string} */ n)=>pkg.resources.find((/** @type {Obj} */ r)=>r.name===n));
  return{title:T.title||pkg.title||T.name,subtitle:D.subtitle||T.description||'',notes:D.notes||'',config,cols,
    meta:{asOf,sources:Object.fromEntries(src.map((/** @type {Obj} */ s)=>[s.title||s.name,s['x-retrieved']])),sourceIds:Object.fromEntries(src.map((/** @type {Obj} */ s)=>[s.name,s.title||s.name])),
      sourceInfo:Object.fromEntries(src.map((/** @type {Obj} */ s)=>[s.name,sourceInfo(s)]))}};
}
// What the table's Data window says about a source beyond its name and date: its address and how it was fetched (x-fetch).
// A crawl can have hundreds of endpoints, so the page gets the first three and their number; PROV-O has them all.
/** @param {Obj} s @returns {Obj} */
function sourceInfo(s){
  const o=/** @type {Obj} */ ({}),u=s.sources&&s.sources[0]&&s.sources[0].path||s.path,x=s['x-fetch'];
  if(/^https?:/i.test(String(u)))o.url=String(u);
  if(x){const f=/** @type {Obj} */ (o.fetch={});for(const k of['agent','method','startedAt','endedAt','records','note'])if(x[k]!=null)f[k]=x[k];
    if(Array.isArray(x.endpoints)&&x.endpoints.length){f.endpoints=x.endpoints.slice(0,3);if(x.endpoints.length>3)f.endpointCount=x.endpoints.length}}
  return o;
}

// The presentation the feed does not carry, for the table's fromFeed (packages/table/from-feed.js): title, notes, config and
// each field's x-table column flags, laid over the columns the feed's $metadata gives.
/** @param {Obj} pkg @param {Obj} T @param {Obj} X @param {string} asOf @returns {Obj} */
function toView(pkg,T,X,asOf){
  const{cols,meta,...rest}=toSpec(pkg,T,X,asOf),D=T['x-table']||{},st=X.status;
  /** @type {Obj[]} */
  const over=[];
  for(const f of T.schema.fields){const x=f['x-table']||{};over.push(x.column===false?{k:f.name,column:false}:{k:f.name,l:f.title||f.name,...x})}  // l: the label merge.js has always used
  if(st)over.push({k:st.field||'status',sel:1,...(st.tags?{tags:st.tags}:{})});
  over.push({k:'src',l:'Sources',src:1,...(D.srcTags?{tags:D.srcTags}:{})});
  return{...rest,cols:over,meta};
}

// W3C PROV-O as JSON-LD: sources and their records are entities; each source value is an entity derived from its
// record; each shown cell is an entity generated by this merge run and derived from the values that support it.
/** @param {Obj} pkg @param {Obj} T @param {Obj} X @param {Obj[]} rows @param {{asOf:string, at:string}} run @returns {Obj} */
function toProv(pkg,T,X,rows,run){
  const K=/** @type {string[]} */ ([]).concat(T.schema.primaryKey)[0],enc=(/** @type {any} */ s)=>encodeURIComponent(String(s));
  const g=/** @type {Obj[]} */ ([]),runId=`urn:hdt:run:${enc(T.name)}:${enc(run.at)}`,srcId=(/** @type {string} */ n)=>`urn:hdt:source:${enc(n)}`;
  for(const n of X.from){const s=pkg.resources.find((/** @type {Obj} */ r)=>r.name===n);
    g.push({'@id':srcId(n),'@type':'prov:Entity','rdfs:label':s.title||n,
      'prov:atLocation':(s.sources&&s.sources[0]&&s.sources[0].path)||String(s.path||''),'prov:generatedAtTime':{'@value':s['x-retrieved'],'@type':'xsd:date'},
      ...(s['x-prov']?{'rdfs:seeAlso':{'@id':s['x-prov']}}:{})})}  // x-prov: the fetch's own PROV-O (a crawler feed's prov.jsonld), relative to the package
  // x-fetch: how each source was fetched, as a fetch activity run by a software agent that generated the source
  const agentOf=(/** @type {Obj} */ ag)=>{const aid=`urn:hdt:agent:${enc(ag.name)}${ag.version?'@'+enc(ag.version):''}`;
    if(!g.some(x=>x['@id']===aid))g.push({'@id':aid,'@type':['prov:Agent','prov:SoftwareAgent'],'rdfs:label':ag.name+(ag.version?' '+ag.version:''),...(ag.url?{'prov:atLocation':ag.url}:{})});
    return{'@id':aid}};
  for(const n of X.from){const s=pkg.resources.find((/** @type {Obj} */ r)=>r.name===n),Fx=s['x-fetch'];if(!Fx)continue;
    const fid=`urn:hdt:fetch:${enc(n)}:${enc(Fx.startedAt||s['x-retrieved'])}`,a=/** @type {Obj} */ ({'@id':fid,'@type':'prov:Activity','rdfs:label':'fetch '+(s.title||n)});
    if(Fx.startedAt)a['prov:startedAtTime']={'@value':Fx.startedAt,'@type':'xsd:dateTime'};
    if(Fx.endedAt)a['prov:endedAtTime']={'@value':Fx.endedAt,'@type':'xsd:dateTime'};
    if(Fx.endpoints)a['prov:used']=Fx.endpoints.map((/** @type {string} */ u)=>({'@id':u}));
    if(Fx.method)a['hdt:method']=Fx.method;if(Fx.arguments!==undefined)a['hdt:arguments']=JSON.stringify(Fx.arguments);
    if(Fx.records!=null)a['hdt:records']=Fx.records;if(Fx.commit)a['hdt:commit']=Fx.commit;if(Fx.note)a['rdfs:comment']=Fx.note;
    if(Fx.agent)a['prov:wasAssociatedWith']=agentOf(Fx.agent);
    g.push(a);Object.assign(/** @type {Obj} */ (g.find((/** @type {Obj} */ x)=>x['@id']===srcId(n))),{'prov:wasGeneratedBy':{'@id':fid}})}
  // x-convert: a conversion between the fetch and the merge. The fetch then generates the snapshot, and the conversion
  // uses it to generate the source the merge reads
  for(const n of X.from){const s=pkg.resources.find((/** @type {Obj} */ r)=>r.name===n),Cv=s['x-convert'];if(!Cv)continue;
    const src=/** @type {Obj} */ (g.find(x=>x['@id']===srcId(n))),cid=`urn:hdt:convert:${enc(n)}:${enc(s['x-retrieved'])}`;
    const a=/** @type {Obj} */ ({'@id':cid,'@type':'prov:Activity','rdfs:label':'convert '+(s.title||n),'prov:wasAssociatedWith':agentOf(Cv.agent)});
    if(Cv.records!=null)a['hdt:records']=Cv.records;
    const fetched=src['prov:wasGeneratedBy'];
    if(fetched){const sid=`urn:hdt:snapshot:${enc(n)}`;
      g.push({'@id':sid,'@type':'prov:Entity','rdfs:label':(s.title||n)+' as fetched','prov:wasGeneratedBy':fetched});
      a['prov:used']={'@id':sid};src['prov:wasDerivedFrom']={'@id':sid}}
    src['prov:wasGeneratedBy']={'@id':cid};g.push(a)}
  g.push({'@id':runId,'@type':'prov:Activity','rdfs:label':'merge into '+T.name,'prov:endedAtTime':{'@value':run.at,'@type':'xsd:dateTime'},
    'prov:used':X.from.map((/** @type {string} */ n)=>({'@id':srcId(n)}))});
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
    for(const c of cl)if(c.formula)support.push(...c.inputs.filter((/** @type {string} */ n)=>row.claims[n]).map((/** @type {string} */ n)=>({'@id':`urn:hdt:cell:${enc(T.name)}:${enc(row[K])}:${enc(n)}`})));
    if(support.length)g.push({'@id':`urn:hdt:cell:${enc(T.name)}:${enc(row[K])}:${enc(f)}`,'@type':'prov:Entity','prov:value':row[f],...(cl[0]&&cl[0].formula?{'hdt:formula':cl[0].formula}:{}),
      'prov:wasGeneratedBy':{'@id':runId},'prov:wasDerivedFrom':support});
  }
  return{'@context':{prov:'http://www.w3.org/ns/prov#',rdfs:'http://www.w3.org/2000/01/rdf-schema#',xsd:'http://www.w3.org/2001/XMLSchema#',
    hdt:'https://github.com/ddonnelly19/html-data-table/ns#'},'@graph':g};
}

module.exports={sourceFields,merge,convert,unit,symbol,parseCSV,checkPackage,parseFormula,evalFormula,UNITS};
