// Value rules: the `constraints` of a merged field, as Frictionless Table Schema defines them
// (https://datapackage.org/standard/table-schema/#field-constraints). merge.js checks values against them, after mapping
// and unit conversion, and reports what breaks one; it never changes or drops a value. The data management page runs this
// file too (manage.js), to describe and edit the rules, so it needs nothing from Node.
'use strict';
/** @typedef {Record<string,any>} Obj */

const NUM=['number','integer'],DATES=['date','datetime'],LISTS=['array'],BOUNDS=['minimum','maximum','exclusiveMinimum','exclusiveMaximum'];
/** The rules a field of this type can have. @param {string} [type] @returns {string[]} */
const allowed=type=>{const t=type||'string';
  return['required','unique','enum',...(NUM.includes(t)||DATES.includes(t)?BOUNDS:[]),...(t==='string'||LISTS.includes(t)?['minLength','maxLength']:[]),...(t==='string'?['pattern']:[])]};
const KNOWN=['required','unique','enum',...BOUNDS,'minLength','maxLength','pattern'];
/** @param {any} v */
const blank=v=>v==null||v===''||v==='—'||(Array.isArray(v)&&!v.length);
// a date-time without a zone is read as UTC, so the result does not depend on where the merge runs
/** @param {any} v @param {string} type @returns {number} */
const order=(v,type)=>{if(NUM.includes(type))return typeof v==='string'&&!v.trim()?NaN:Number(v);
  const s=String(v).trim();return Date.parse(type==='datetime'&&/T/.test(s)&&!/(Z|[+-]\d{2}:?\d{2})$/.test(s)?s+'Z':s)};
// unit conversion leaves rounding noise (3000 ft is 914.4000000000001 m), which must not break a rule
/** @param {number} a @param {number} b */
const equal=(a,b)=>a===b||Math.abs(a-b)<=1e-9*Math.max(Math.abs(a),Math.abs(b));
/** @param {any} v */
const plain=v=>JSON.stringify(Array.isArray(v)?v.map(x=>x&&typeof x==='object'?x.v??x.name??x:x):v);
/** @param {string|undefined} type @param {number} n */
const measure=(type,n)=>(type==='array'?'item':'character')+(n===1?'':'s');
// the whole value has to match; by characters (u), unless the pattern has an escape that only the older syntax takes
/** @param {string} p */
const whole=p=>{const re=`^(?:${p})$`;try{return new RegExp(re,'u')}catch(e){return new RegExp(re)}};

/** What is wrong with a field's rules. @param {Obj} f @returns {string[]} */
function problems(f){
  const C=f.constraints,e=/** @type {string[]} */ ([]),t=f.type||'string';if(C==null)return e;
  if(typeof C!=='object'||Array.isArray(C))return['constraints must be an object'];
  const ok=allowed(t);
  for(const[k,v]of Object.entries(C)){
    if(!KNOWN.includes(k)){e.push(`constraints.${k} is not a rule the merge checks (use ${ok.join(', ')})`);continue}
    if(!ok.includes(k)){e.push(`constraints.${k} does not apply to a ${t} field`);continue}
    if((k==='required'||k==='unique')&&typeof v!=='boolean')e.push(`constraints.${k} must be true or false`);
    if(BOUNDS.includes(k)&&(!['number','string'].includes(typeof v)||!Number.isFinite(order(v,t))))e.push(`constraints.${k} must be a ${NUM.includes(t)?'number':t}`);
    if((k==='minLength'||k==='maxLength')&&!(Number.isInteger(v)&&v>=0))e.push(`constraints.${k} must be a whole number, 0 or more`);
    if(k==='enum'&&!(Array.isArray(v)&&v.length))e.push('constraints.enum must be a list with at least one value');
    if(k==='pattern'){if(typeof v!=='string')e.push('constraints.pattern must be text');else try{whole(v)}catch(x){e.push(`constraints.pattern is not a valid regular expression: ${v}`)}}
  }
  return e;
}

/**
 * A function giving the rules that one value breaks, in words; none for a blank value (`required` is the row's business).
 * @param {Obj} f @returns {((v:any) => string[])|null}
 */
function checker(f){
  const C=f.constraints,t=f.type||'string';if(!C)return null;
  const T=/** @type {[string,(v:any)=>boolean][]} */ ([]),list=t==='array',size=(/** @type {any} */ v)=>list?v.length:[...String(v)].length,unit=(/** @type {number} */ n)=>n+' '+measure(t,n);
  const at=(/** @type {string} */ k,/** @type {string} */ why,/** @type {(v:any,limit:any)=>boolean} */ bad)=>{if(C[k]!=null)T.push([why+' '+C[k],v=>bad(v,C[k])])};
  const cmp=(/** @type {any} */ v,/** @type {any} */ x)=>{const a=order(v,t),b=order(x,t);return NUM.includes(t)&&equal(a,b)?0:a-b};
  at('minimum','below the minimum',(v,x)=>cmp(v,x)<0);at('maximum','above the maximum',(v,x)=>cmp(v,x)>0);
  at('exclusiveMinimum','not above',(v,x)=>cmp(v,x)<=0);at('exclusiveMaximum','not below',(v,x)=>cmp(v,x)>=0);
  if(C.minLength!=null)T.push(['fewer than '+unit(C.minLength),v=>size(v)<C.minLength]);
  if(C.maxLength!=null)T.push(['more than '+unit(C.maxLength),v=>size(v)>C.maxLength]);
  if(C.pattern!=null){const re=whole(C.pattern);T.push([`does not match ${C.pattern}`,v=>!re.test(String(v))])}
  if(C.enum){const num=NUM.includes(t),set=new Set(C.enum.map(plain));
    T.push(['not an allowed value',v=>num?!C.enum.some((/** @type {any} */ x)=>equal(Number(x),v)):!set.has(plain(v))])}
  return T.length?v=>blank(v)?[]:T.filter(([,bad])=>bad(v)).map(([why])=>why):null;
}

/** A field's rules in a few words; '' without any. @param {Obj} f @returns {string} */
function text(f){
  const C=f.constraints||{},L=/** @type {any[]} */ (C.enum||[]);
  return[C.required&&'required',C.unique&&'no repeats',C.minimum!=null&&`at least ${C.minimum}`,C.exclusiveMinimum!=null&&`more than ${C.exclusiveMinimum}`,
    C.maximum!=null&&`at most ${C.maximum}`,C.exclusiveMaximum!=null&&`less than ${C.exclusiveMaximum}`,C.minLength!=null&&`at least ${C.minLength} ${measure(f.type,C.minLength)}`,
    C.maxLength!=null&&`at most ${C.maxLength} ${measure(f.type,C.maxLength)}`,C.pattern!=null&&`matches ${C.pattern}`,
    L.length&&'one of '+L.slice(0,5).map(x=>Array.isArray(x)?plain(x):x).join(', ')+(L.length>5?` and ${L.length-5} more`:'')].filter(Boolean).join(', ');
}

module.exports={allowed,problems,checker,text,blank,plain};
