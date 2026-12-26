// Data management page: Edit settings (#183). manage.js puts this script in the page it writes, after window.HDT_EDIT
// ({pkg: the package as built, units: accepted unit spellings, rules: survivorship rule names, file: the package file name}).
// The page stays static: edits change a copy of the package, kept in this browser until it is downloaded or discarded,
// and the next `node merge.js` run with the saved file applies them. Field mapping cells (.mc), source settings (.ev),
// survivorship rules (.rl) and unmapped source fields (.um) are marked by manage.js with data attributes.
/* global mapText */
(function(){
'use strict';
const W=/** @type {any} */ (window),CFG=W.HDT_EDIT;if(!CFG||!CFG.pkg)return;
const ORIG=CFG.pkg,UNITS=new Set(CFG.units||[]),RULES=CFG.rules||[],FILE=CFG.file||'datapackage.json';
const KEY='hdt-manage:'+(ORIG.name||document.title);
const clone=(/** @type {any} */ o)=>JSON.parse(JSON.stringify(o));
const esc=(/** @type {any} */ s)=>String(s??'').replace(/[&<>"']/g,c=>(/** @type {Record<string,string>} */ ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}))[c]);
const store={get(){try{return localStorage.getItem(KEY)}catch(e){return null}},set(/** @type {string} */ v){try{localStorage.setItem(KEY,v)}catch(e){}},del(){try{localStorage.removeItem(KEY)}catch(e){}}};
/** @type {any} */
let pkg=(()=>{try{const p=JSON.parse(store.get()||'null');if(p&&Array.isArray(p.resources))return p}catch(e){}return clone(ORIG)})();
const res=(/** @type {any} */ p,/** @type {string} */ n)=>p.resources.find((/** @type {any} */ r)=>r.name===n)||{};
const mergedOf=(/** @type {any} */ p)=>p.resources.find((/** @type {any} */ r)=>r['x-merge'])||{schema:{fields:[]},'x-merge':{}};
const KEYF=/** @type {string} */ ([].concat(mergedOf(ORIG).schema.primaryKey||[])[0]);
// sources and fields as edited, then those removed, so a removed one can still be named
const from=(/** @type {any} */ p)=>/** @type {string[]} */ ([].concat(mergedOf(p)['x-merge'].from||[]));
const fieldsOf=(/** @type {any} */ p)=>/** @type {any[]} */ (mergedOf(p).schema.fields||[]);
const allSources=()=>[...new Set([...from(ORIG),...from(pkg)])];
const mappable=()=>fieldsOf(pkg).filter(f=>f['x-formula']==null);
const field=(/** @type {string} */ n)=>fieldsOf(pkg).find(x=>x.name===n)||fieldsOf(ORIG).find(x=>x.name===n);
const fTitle=(/** @type {string} */ n)=>{const f=field(n)||{};return (f['x-table']||{}).l||f.title||n};
const sTitle=(/** @type {string} */ n)=>res(pkg,n).title||res(ORIG,n).title||n;

// ---- reading and writing the package ----
const getMap=(/** @type {any} */ p,/** @type {string} */ s,/** @type {string} */ f)=>{const M=res(p,s)['x-map']||{};return f===KEYF?M.key:(M.fields||{})[f]};
function setMap(/** @type {string} */ s,/** @type {string} */ f,/** @type {any} */ m){const r=res(pkg,s);const M=r['x-map']=r['x-map']||{};
  if(f===KEYF){if(m==null)delete M.key;else M.key=m}else{M.fields=M.fields||{};if(m==null)delete M.fields[f];else M.fields[f]=m}}
const surv=(/** @type {any} */ p)=>{const X=mergedOf(p)['x-merge']=mergedOf(p)['x-merge']||{};return X.survivorship=X.survivorship||{}};
const ruleOf=(/** @type {any} */ p,/** @type {string} */ rf)=>{const S=surv(p);return rf?((S.fields||{})[rf]||{}):S};
function setRule(/** @type {string} */ rf,/** @type {string} */ k,/** @type {any} */ v){const S=surv(pkg);let r=S;if(rf){S.fields=S.fields||{};r=S.fields[rf]=S.fields[rf]||{}}
  if(v==null)delete r[k];else r[k]=v;if(rf&&!Object.keys(r).length)delete S.fields[rf]}
// a field's column tags (x-table.tags); setting the ones it was built with puts its x-table back as it was
const tagsIn=(/** @type {any} */ f)=>/** @type {string[]} */ ((f&&f['x-table']||{}).tags||[]);
const allTags=()=>[...new Set([...Object.keys(((mergedOf(pkg)['x-table']||{}).config||{}).tags||{}),...[...fieldsOf(ORIG),...fieldsOf(pkg)].flatMap(tagsIn)])];
/** Tags from typed text: separated by commas, without repeats, spelled as a tag already in use. */
const readTags=(/** @type {string} */ s)=>{const known=allTags(),out=/** @type {string[]} */ ([]);
  for(const x of s.split(',').map(x=>x.trim()).filter(Boolean)){const same=(/** @type {string} */ t)=>t.toLowerCase()===x.toLowerCase();if(!out.some(same))out.push(known.find(same)||x)}return out};
const setTags=(/** @type {string} */ n,/** @type {string[]} */ L)=>setTable(n,{tags:L.length?L:null});
/** Set x-table flags of a field; null removes one. Flags that end up as they were built go back in the order they had. */
function setTable(/** @type {string} */ n,/** @type {Record<string,any>} */ p){const f=fieldsOf(pkg).find(x=>x.name===n),o=fieldsOf(ORIG).find(x=>x.name===n);if(!f)return;
  const x={...f['x-table']},same=(/** @type {any} */ a,/** @type {any} */ b)=>JSON.stringify(Object.entries(a||{}).sort((x,y)=>x[0]<y[0]?-1:1))===JSON.stringify(Object.entries(b||{}).sort((x,y)=>x[0]<y[0]?-1:1));
  for(const k in p)if(p[k]==null)delete x[k];else x[k]=p[k];
  if(o&&same(x,o['x-table'])){if(o['x-table'])f['x-table']=clone(o['x-table']);else delete f['x-table']}
  else if(Object.keys(x).length)f['x-table']=x;else delete f['x-table']}
const save=()=>{if(JSON.stringify(pkg)===JSON.stringify(ORIG))store.del();else store.set(JSON.stringify(pkg));drawChanges();drawMap();drawPreview()};
// the preview section is manage-preview.js's (absent when the page was built without one), the column flow manage-flow.js's
function drawPreview(){if(W.hdtPreview)W.hdtPreview(pkg,ORIG,on||changes().length>0);if(W.hdtFlow)W.hdtFlow(pkg)}

// ---- checks ----
const ptrOk=(/** @type {string} */ p)=>p==='@key'||/^\/./.test(p)||p==='/';
const toList=(/** @type {string} */ s)=>s.split('|').map(x=>x.trim()).filter(Boolean);
/** @returns {{m:any,errors:string[]}} a mapping from the dialog's fields, and what is wrong with them */
function readForm(/** @type {HTMLFormElement} */ fm){const E=[],v=(/** @type {string} */ n)=>(/** @type {any} */ (fm.elements.namedItem(n))).value.trim();
  /** @type {Record<string,any>} */ let m={};
  const other=v('other');if(other){try{const o=JSON.parse(other);if(o&&typeof o==='object'&&!Array.isArray(o))m=o;else E.push('Other options must be a JSON object, like {"split": ";"}')}catch(e){E.push('Other options are not valid JSON')}}
  const from=toList(v('from'));if(from.length){const bad=from.filter(p=>!ptrOk(p));if(bad.length)E.push(`A pointer starts with / (or is @key): ${bad.join(', ')}`);m.from=from.length===1?from[0]:from}
  else if(m.template==null&&!('const' in m))E.push('Give a pointer such as /name (or a template or const under Other options)');
  const u=v('unit');if(u){if(!UNITS.has(u))E.push(`Unknown unit "${u}": use a UCUM code such as m, [ft_i], Cel, [degF], km/h`);m.unit=u}
  for(const n of ['scale','offset','round']){const x=v(n);if(x==='')continue;const num=Number(x);if(!isFinite(num)||(n==='round'&&!Number.isInteger(num)))E.push(`${n[0].toUpperCase()+n.slice(1)} must be ${n==='round'?'a whole number of decimals':'a number'}`);else m[n]=num}
  const cs=v('case');if(cs)m.case=cs;
  const re=v('match');if(re){try{new RegExp(re);m.match=re}catch(e){E.push('Match is not a valid regular expression')}}
  const mp=v('map');if(mp){try{const o=JSON.parse(mp);if(o&&typeof o==='object'&&!Array.isArray(o))m.map=o;else E.push('Value map must be a JSON object, like {"AWS": "Automatic"}')}catch(e){E.push('Value map is not valid JSON')}}
  const ms=v('missing');if(ms)m.missing=ms.split(',').map((/** @type {string} */ x)=>x.trim());
  // a lone pointer is written as the pointer, as people write it by hand
  const keys=Object.keys(m);if(keys.length===1&&typeof m.from==='string')return {m:m.from,errors:E};
  return {m,errors:E}}
const FORM_KEYS=['from','unit','scale','offset','round','case','match','map','missing'];

// ---- changes: every difference between the package as built and the edited one ----
function changes(){const out=[],J=(/** @type {any} */ x)=>JSON.stringify(x);
  const was=new Set(from(ORIG)),is=new Set(from(pkg));
  for(const name of allSources()){const s={name},a=res(ORIG,name),b=res(pkg,name);
    if(!was.has(name)||!is.has(name)){out.push({what:`Source · ${sTitle(name)}`,from:was.has(name)?'used':'—',to:is.has(name)?'added':'removed'});if(!is.has(name))continue}
    for(const [p,l] of [['x-priority','priority'],['x-trust','trust'],['x-staleDays','stale after (days)']])if(J(a[p])!==J(b[p]))out.push({what:`${sTitle(s.name)} · ${l}`,from:a[p]??'—',to:b[p]??'—'});
    const fs=new Set([KEYF,...Object.keys((a['x-map']||{}).fields||{}),...Object.keys((b['x-map']||{}).fields||{})]);
    for(const f of fs){const x=getMap(ORIG,s.name,f),y=getMap(pkg,s.name,f);if(J(x)!==J(y))out.push({what:`${sTitle(s.name)} · ${fTitle(f)}`,from:x==null?'not mapped':W.mapText(x),to:y==null?'not mapped':W.mapText(y)})}}
  const rfs=new Set(['',...Object.keys(ruleOf(ORIG,'').fields||{}),...Object.keys(ruleOf(pkg,'').fields||{})]);
  for(const rf of rfs){const a=ruleOf(ORIG,rf),b=ruleOf(pkg,rf),who=rf?fTitle(rf):'Whole table';
    if(J(a.rules)!==J(b.rules))out.push({what:`Rules · ${who}`,from:(a.rules||[]).join(' → ')||'default',to:(b.rules||[]).join(' → ')||'default'});
    if(J(a.maxAgeDays)!==J(b.maxAgeDays))out.push({what:`Rules · ${who} · stale after (days)`,from:a.maxAgeDays??'—',to:b.maxAgeDays??'—'})}
  const F=new Set([...fieldsOf(ORIG),...fieldsOf(pkg)].map(f=>f.name));
  const bare=(/** @type {any} */ f)=>{if(!f)return f;const{'x-table':x,constraints,...rest}=f,y={...x};for(const k of ['tags',...SHOWN])delete y[k];return Object.keys(y).length?{...rest,'x-table':y}:rest};
  for(const n of F){const a=fieldsOf(ORIG).find(f=>f.name===n),b=fieldsOf(pkg).find(f=>f.name===n),ta=tagsIn(a),tb=tagsIn(b);
    if(b&&J(ta)!==J(tb))out.push({what:`Tags · ${fTitle(n)}`,from:ta.join(', ')||'none',to:tb.join(', ')||'none'});
    if(a&&b&&W.displayText(a)!==W.displayText(b)&&SHOWN.some(k=>J((a['x-table']||{})[k])!==J((b['x-table']||{})[k])))out.push({what:`Display · ${fTitle(n)}`,from:W.displayText(a)||'default',to:W.displayText(b)||'default'});
    if(a&&b&&J(a.constraints)!==J(b.constraints))out.push({what:`Value rules · ${fTitle(n)}`,from:W.hdtRules.text(a)||'none',to:W.hdtRules.text(b)||'none'});
    if(J(bare(a))===J(bare(b)))continue;
    const d=(/** @type {any} */ f)=>f?[f.title||f.name,f.type||'string',f.unit,f['x-formula']!=null&&'= '+f['x-formula'],!(a&&b)&&W.hdtRules.text(f)].filter(Boolean).join(' · '):'—';
    out.push({what:`Field · ${fTitle(n)}`,from:d(a),to:b?d(b):'removed'})}
  const dep=(/** @type {any} */ p)=>/** @type {any[]} */ (mergedOf(p)['x-merge'].deprecated||[]),A=new Set(dep(ORIG).map(J)),B=new Set(dep(pkg).map(J));
  for(const d of dep(pkg))if(!A.has(J(d)))out.push({what:`Deprecated · ${depText(d)}`,from:'used',to:'deprecated: '+d.reason});
  for(const d of dep(ORIG))if(!B.has(J(d)))out.push({what:`Deprecated · ${depText(d)}`,from:'deprecated: '+d.reason,to:'used again'});
  return out}
const depText=(/** @type {any} */ d)=>[sTitle(d.source),fTitle(d.field),d.key!==undefined&&'row '+d.key,d.value!==undefined&&'value '+d.value].filter(Boolean).join(' · ');

// ---- fields, sources and deprecated values: the Add and edit panel ----
const ID=/^[a-z0-9][a-z0-9_.-]*$/,DATA_KEY=KEY+':data';
// samples of added sources, so the preview still has them after a reload
/** @type {Record<string,any>} */
const samples=(()=>{try{return JSON.parse(localStorage.getItem(DATA_KEY)||'{}')||{}}catch(e){return{}}})();
if(W.HDT_PREVIEW)Object.assign(W.HDT_PREVIEW.data,samples);
const keepSamples=()=>{for(const n of Object.keys(samples))if(!from(pkg).includes(n))delete samples[n];
  try{if(Object.keys(samples).length)localStorage.setItem(DATA_KEY,JSON.stringify(samples));else localStorage.removeItem(DATA_KEY)}catch(e){}};
const opt=(/** @type {string} */ v,/** @type {string} */ t,/** @type {any} */ sel)=>`<option value="${esc(v)}"${v===sel?' selected':''}>${esc(t)}</option>`;
const label=(/** @type {string} */ l,/** @type {string} */ inner,/** @type {string} */ help='')=>`<label class="fl">${l}${help?` <span class="mute">${help}</span>`:''}${inner}</label>`;
const input=(/** @type {string} */ n,/** @type {any} */ v,/** @type {string} */ more='')=>`<input name="${n}" value="${esc(v)}" spellcheck="false" ${more}>`;
/**
 * Show a form in the dialog. done(value) returns a list of errors, or nothing to close.
 * @param {string} title @param {string} body @param {(v:(n:string)=>string, fm:HTMLFormElement)=>string[]|void} done @param {string} [remove]
 * @param {()=>void} [onRemove]
 */
function form(title,body,done,remove,onRemove){
  dlg.innerHTML=`<form method="dialog" novalidate><h2 id="medit-t">${esc(title)}</h2>${body}<div class="err" role="alert" id="merr"></div>
   <p class="acts"><button value="save" id="msave">Save</button> ${remove?`<button value="remove" id="mremove" formnovalidate>${esc(remove)}</button> `:''}<button value="cancel" formnovalidate>Cancel</button></p></form>`;
  const fm=/** @type {HTMLFormElement} */ (dlg.querySelector('form'));
  fm.addEventListener('submit',e=>{const a=(/** @type {any} */ (e).submitter||{}).value;
    if(a==='save'){const E=done(n=>(/** @type {any} */ (fm.elements.namedItem(n))).value.trim(),fm);if(E&&E.length){e.preventDefault();/** @type {HTMLElement} */ (fm.querySelector('#merr')).innerHTML=E.map(esc).join('<br>')}}
    else if(a==='remove'&&onRemove)onRemove()});
  dlg.showModal();return fm}
const after=()=>{save();drawCells();drawEditor();drawPreview()};

// the x-table flags of the form's Display part (reference/columns.md)
const SHOWN=['id','group','money','dec','agg','better','wide','dh'];
function displayForm(/** @type {any} */ f){const x=f['x-table']||{},as=x.id?'id':x.money?'money':x.group===false?'plain':'';
  const chk=(/** @type {string} */ n,/** @type {string} */ t)=>`<label class="ck"><input type="checkbox" name="${n}"${x[n]?' checked':''}> ${t}</label>`;
  return`<fieldset><legend>Display in the table</legend><div id="mnum"><div class="row">${label('Show numbers as',`<select name="as">${[['','Number: 1,234'],['id','ID: 1234, never averaged'],['plain','Year: 1234'],['money','Currency']].map(([v,t])=>opt(v,t,as)).join('')}</select>`)}
   <span id="mcur">${label('Currency',input('money',x.money===1||x.money===true||!x.money?'':x.money,'placeholder="$"'),'a code such as EUR, or a word after the number')}</span><span id="mdec">${label('Decimals',input('dec',x.dec??'','type="number" min="0" max="10" placeholder="1"'))}</span></div>
   <div class="row" id="mfig">${label('Summary figure',`<select name="agg">${[['','Average (default)'],['sum','Sum'],['median','Median'],['min','Lowest'],['max','Highest']].map(([v,t])=>opt(v,t,Array.isArray(x.agg)?x.agg[0]:x.agg||'')).join('')}</select>`)}${label('Best value',`<select name="better">${[['','Default'],['high','Highest'],['low','Lowest'],['none','None']].map(([v,t])=>opt(v,t,x.better||'')).join('')}</select>`)}</div></div>
   ${chk('dh','Hidden by default')} ${chk('wide','Wrap long text')}</fieldset>`}
/** Which display choices fit the type and the way numbers are shown. */
function displayFit(/** @type {HTMLFormElement} */ fm){const v=(/** @type {string} */ n)=>(/** @type {any} */ (fm.elements.namedItem(n))).value,on=(/** @type {string} */ id,/** @type {boolean} */ y)=>{/** @type {HTMLElement} */ (fm.querySelector(id)).hidden=!y};
  const t=v('type'),num=t==='number'||t==='integer',as=v('as');on('#mnum',num);on('#mcur',as==='money');on('#mdec',t==='number'&&as==='');on('#mfig',as!=='id');
  const ok=W.hdtRules.allowed(t);on('#mlim',ok.includes('minimum'));on('#msize',ok.includes('minLength'));on('#mpat',ok.includes('pattern'));on('#menum',RULE_TYPES.includes(t))}
/** Only what differs from the field as it is now is written, so flags spelled another way (1 for true) stay as they are. */
function readDisplay(/** @type {any} */ f,/** @type {(n:string)=>string} */ v,/** @type {HTMLFormElement} */ fm){const x=f['x-table']||{},p=/** @type {Record<string,any>} */ ({}),t=v('type');
  const set=(/** @type {string} */ k,/** @type {any} */ val)=>{if((val??null)!==(x[k]??null)&&!(val===true&&x[k])&&!(val===1&&x[k]===true))p[k]=val??null};
  if(t==='number'||t==='integer'){const as=v('as');set('id',as==='id'?true:null);set('group',as==='plain'?false:as==='id'&&x.group===false?false:null);set('money',as==='money'?v('money')||1:null);
    if(t==='number'&&as==='')set('dec',v('dec')===''?null:Number(v('dec')));
    if(as!=='id'){if(!Array.isArray(x.agg)||v('agg')!==x.agg[0])set('agg',v('agg')||null);set('better',v('better')||null)}}
  for(const k of ['dh','wide'])set(k,(/** @type {any} */ (fm.elements.namedItem(k))).checked?true:null);
  return p}

// the form's Value rules part: a field's constraints (constraints.js). One input per rule; those that do not fit the type are hidden
const LIMITS=[['minimum','At least'],['maximum','At most'],['exclusiveMinimum','More than'],['exclusiveMaximum','Less than']],SIZES=[['minLength','Shortest'],['maxLength','Longest']];
const RULE_TYPES=['number','integer','date','datetime','string'];
function rulesForm(/** @type {any} */ f){const C=f.constraints||{},row=(/** @type {string} */ id,/** @type {string[][]} */ L,/** @type {string} */ more)=>`<div class="row" id="${id}">${L.map(([k,t])=>label(t,input('c-'+k,C[k]??'',more))).join('')}</div>`;
  const chk=(/** @type {string} */ n,/** @type {string} */ t)=>`<label class="ck"><input type="checkbox" name="c-${n}"${C[n]?' checked':''}> ${t}</label>`;
  return`<fieldset><legend>Value rules</legend><p class="mute">Values that break a rule are listed under Problems. They are still used.</p>${row('mlim',LIMITS,'')}${row('msize',SIZES,'type="number" min="0"')}
   <div id="mpat">${label('Pattern',input('c-pattern',C.pattern??'','placeholder="[A-Z]{2}-[0-9]+"'),'a regular expression for the whole value')}</div>
   <div id="menum">${label('Allowed values',`<textarea name="c-enum" rows="2" spellcheck="false">${esc((C.enum||[]).join('\n'))}</textarea>`,'one per line; empty for any')}</div>
   ${chk('required','Every row needs a value')} ${chk('unique','No two rows the same')}</fieldset>`}
/** The rules as typed, in the order the field had them. Rules the form does not show for this type (allowed values of a list) stay. */
function readRules(/** @type {any} */ f,/** @type {string} */ type,/** @type {(n:string)=>string} */ v,/** @type {HTMLFormElement} */ fm){
  const was=f.constraints||{},C=/** @type {Record<string,any>} */ ({...was}),ok=W.hdtRules.allowed(type),num=type==='number'||type==='integer';
  const value=(/** @type {string} */ s)=>num&&isFinite(Number(s))?Number(s):s;
  const set=(/** @type {string} */ k,/** @type {any} */ x)=>{if(x==null||x==='')delete C[k];else C[k]=x};
  for(const k of Object.keys(C))if(!ok.includes(k))delete C[k];
  for(const k of ok){if(k==='required'||k==='unique'){const on=(/** @type {any} */ (fm.elements.namedItem('c-'+k))).checked;if(on!==!!C[k])set(k,on||null)}
    else if(k==='enum'){if(RULE_TYPES.includes(type)&&(v('c-enum')!==(was.enum||[]).join('\n').trim()||type!==(f.type||'string'))){const L=v('c-enum').split('\n').map(x=>x.trim()).filter(Boolean).map(value);set(k,L.length?L:null)}}
    else{const s=v('c-'+k);if(s!==String(C[k]??''))set(k,s===''?null:k==='minLength'||k==='maxLength'?Number(s):BOUND.has(k)?value(s):s)}}
  return Object.keys(C).length?C:null}
// the checks' wording, with the form's names for the rules
const ruleError=(/** @type {string} */ p)=>{const n=/** @type {Record<string,string>} */ (Object.fromEntries([...LIMITS,...SIZES,['pattern','Pattern'],['enum','Allowed values']]));return p.replace(/^constraints\.(\w+)/,(m,k)=>n[k]||m)};
const BOUND=new Set(LIMITS.map(x=>x[0]));

function openField(/** @type {string} */ name){
  const f=name?field(name):{type:'string'},key=name===KEYF;
  const fm=form(name?`Field ${fTitle(name)}`:'Add a field',
    (name?'':label('Name',input('name','','required'),'lower case, used in the data'))+label('Title',input('title',f.title||''))+
    `<div class="row">${label('Type',`<select name="type">${(key?['string','number','integer']:['string','number','integer','boolean','date','datetime','array']).map(t=>opt(t,t,f.type||'string')).join('')}</select>`)}${label('Unit',input('unit',f.unit||'','placeholder="UCUM code"'))}</div>`+
    (key?'':label('Formula',input('formula',f['x-formula']??''),'optional, such as {weight} / {power}; numbers only'))+
    label('Column tags',input('tags',tagsIn(f).join(', '),'list="mtags"'),'optional, separated by commas')+rulesForm(f)+displayForm(f),
    (v,fm)=>{const E=[],n=name||v('name'),type=(/** @type {any} */ (fm.elements.namedItem('type'))).value,u=v('unit'),fx=key?'':v('formula');
      if(!name){if(!ID.test(n))E.push('A name is lower case letters, digits, - _ .');else if(field(n)&&fieldsOf(pkg).some(x=>x.name===n))E.push(`There is already a field ${n}`)}
      if(u&&!UNITS.has(u))E.push(`Unknown unit "${u}"`);
      if(fx){if(type!=='number'&&type!=='integer')E.push('A formula field is a number or integer');
        if(W.hdtFormula)try{const names=fieldsOf(pkg).map(x=>x.name),at=names.indexOf(n);for(const x of W.hdtFormula(fx).fields)if(!names.includes(x))E.push(`{${x}} is not a field`);else if(at>=0&&names.indexOf(x)>=at)E.push(`{${x}} comes after this field`)}catch(e){E.push('Formula: '+/** @type {Error} */ (e).message)}}
      const dec=v('dec');if(type==='number'&&dec!==''&&!(Number.isInteger(Number(dec))&&Number(dec)>=0&&Number(dec)<=10))E.push('Decimals is a whole number from 0 to 10');
      const C=readRules(f,type,v,fm);for(const p of W.hdtRules.problems({type,constraints:C}))E.push(ruleError(p));
      if(E.length)return E;
      const L=mergedOf(pkg).schema.fields;let t=L.find((/** @type {any} */ x)=>x.name===n);if(!t)L.push(t={name:n});
      const set=(/** @type {string} */ k,/** @type {any} */ val)=>{if(val)t[k]=val;else delete t[k]};
      set('title',v('title'));if(!(t.type===undefined&&type==='string'))t.type=type;set('unit',u);if(!key)set('x-formula',fx);if(JSON.stringify(C)!==JSON.stringify(t.constraints??null))set('constraints',C);
      setTags(n,readTags(v('tags')));setTable(n,readDisplay(t,v,fm));
      if(fx)for(const s of from(pkg))setMap(s,n,null);
      after();const b=/** @type {any} */ (document.querySelector(`.fy[data-f="${CSS.escape(n)}"] button`));if(b)setTimeout(()=>b.focus(),0)},
    name&&!key?'Remove field':undefined,()=>{removeField(name);after()});
  displayFit(fm);fm.addEventListener('change',()=>displayFit(fm))}
function removeField(/** @type {string} */ n){const T=mergedOf(pkg),X=T['x-merge'];
  T.schema.fields=fieldsOf(pkg).filter(f=>f.name!==n);for(const s of from(pkg)){const M=res(pkg,s)['x-map'];if(M&&M.fields)delete M.fields[n]}
  if(X.survivorship&&X.survivorship.fields)delete X.survivorship.fields[n];if(X.deprecated)X.deprecated=X.deprecated.filter((/** @type {any} */ d)=>d.field!==n)}

function openDeprecate(){
  form('Deprecate a value',label('Source',`<select name="source">${from(pkg).map(s=>opt(s,sTitle(s),'')).join('')}</select>`)+
    label('Field',`<select name="field">${mappable().filter(f=>f.name!==KEYF).map(f=>opt(f.name,fTitle(f.name),'')).join('')}</select>`)+
    label('Row key',input('key',''),'empty for every row')+label('Value',input('value',''),'empty for any value from this source')+label('Reason',input('reason','','required')),
    v=>{if(!v('reason'))return['Give a reason'];if(!v('field'))return['Choose a field'];
      const d=/** @type {Record<string,string>} */ ({source:v('source'),field:v('field')});for(const k of ['key','value','reason'])if(v(k))d[k]=v(k);
      const X=mergedOf(pkg)['x-merge'];(X.deprecated=X.deprecated||[]).push(d);after()})}

const norm=(/** @type {string} */ s)=>s.toLowerCase().replace(/[^a-z0-9]/g,'');
/** Where a file's records are: the list itself, or the first list inside it. */
function findRecords(/** @type {any} */ d){if(Array.isArray(d))return{at:'',list:d};
  if(d&&typeof d==='object')for(const k in d)if(Array.isArray(d[k]))return{at:'/'+k.replace(/~/g,'~0').replace(/\//g,'~1'),list:d[k]};
  return null}
function pointers(/** @type {any} */ o,/** @type {string} */ at,/** @type {Set<string>} */ out){
  for(const k in o){const p=at+'/'+k.replace(/~/g,'~0').replace(/\//g,'~1'),v=o[k];if(v&&typeof v==='object'&&!Array.isArray(v))pointers(v,p,out);else out.add(p)}}
function openSource(){
  /** @type {{name:string, format:string, at:string, list:any[], ptrs:string[]}|null} */
  let file=null;
  const fm=form('Add a source',label('File','<input name="file" type="file" accept=".json,.csv,.tsv,.ndjson,.jsonl">','JSON, CSV, TSV or NDJSON; save it beside the package file')+
    label('Id',input('name',''),'lower case, such as network-c')+label('Title',input('title',''))+
    `<div class="row">${label('Fetched on',input('retrieved','','type="date"'))}${label('Priority',input('priority','','type="number"'),'lower wins')}</div>`+
    label('Key','<select name="key"></select>','the field that joins it to the other sources'),
    v=>{const E=[],n=v('name');if(!file)E.push('Choose a file');if(!ID.test(n))E.push('An id is lower case letters, digits, - _ .');else if(pkg.resources.some((/** @type {any} */ r)=>r.name===n))E.push(`${n} is already used`);
      if(!v('retrieved'))E.push('Give the date the file was fetched');if(file&&!v('key'))E.push('Choose the key');if(E.length||!file)return E;
      const fields=/** @type {Record<string,string>} */ ({});
      for(const f of mappable()){if(f.name===KEYF)continue;const p=file.ptrs.find(p=>{const last=norm(p.slice(p.lastIndexOf('/')+1));return last===norm(f.name)||last===norm(f.title||'')});if(p)fields[f.name]=p}
      const r=/** @type {Record<string,any>} */ ({name:n,...(v('title')?{title:v('title')}:{}),path:file.name,format:file.format,'x-retrieved':v('retrieved')});
      if(v('priority'))r['x-priority']=Number(v('priority'));if(file.at)r['x-records']=file.at;r['x-map']={key:v('key'),fields};
      pkg.resources.splice(pkg.resources.indexOf(mergedOf(pkg)),0,r);const X=mergedOf(pkg)['x-merge'];X.from=[...from(pkg),n];
      if(W.HDT_PREVIEW){samples[n]=W.HDT_PREVIEW.data[n]=sampleOf(file.list,v('key'));keepSamples()}
      after()});
  const el=(/** @type {string} */ n)=>/** @type {any} */ (fm.elements.namedItem(n));
  el('file').addEventListener('change',async()=>{const f=el('file').files[0],err=/** @type {HTMLElement} */ (fm.querySelector('#merr'));file=null;err.textContent='';el('key').innerHTML='';if(!f)return;
    try{const ext=(/\.(\w+)$/.exec(f.name)||[])[1]?.toLowerCase(),format=ext==='jsonl'?'ndjson':ext||'json',found=findRecords(W.hdtMapping.parseText(await f.text(),format));
      if(!found||!found.list.length)throw new Error('no list of records in this file');
      const P=/** @type {Set<string>} */ (new Set());for(const x of found.list.slice(0,200))if(x&&typeof x==='object')pointers(x,'',P);
      file={name:f.name,format,...found,ptrs:[...P]};
      const stem=f.name.replace(/\.\w+$/,''),kl=norm(KEYF),guess=file.ptrs.find(p=>norm(p)===kl)||file.ptrs.find(p=>/id|code|key/i.test(p))||file.ptrs[0];
      el('key').innerHTML=file.ptrs.map(p=>opt(p,p,guess)).join('');
      if(!el('name').value)el('name').value=stem.toLowerCase().replace(/[^a-z0-9_.-]+/g,'-').replace(/^[^a-z0-9]+/,'');
      if(!el('title').value)el('title').value=stem;
      if(!el('retrieved').value)el('retrieved').value=new Date(f.lastModified).toISOString().slice(0,10);
    }catch(e){err.textContent=`${f.name}: ${/** @type {Error} */ (e).message}`}})}
/** Up to 100 records of a new source for the preview: those whose key the sample already has first. */
function sampleOf(/** @type {any[]} */ list,/** @type {string} */ key){
  const have=new Set();if(W.hdtPreviewKeys)for(const k of W.hdtPreviewKeys())have.add(String(k).toLowerCase());
  const k=(/** @type {any} */ x)=>String(W.hdtMapping.get({v:x},key)??'').trim().toLowerCase();
  return list.map((x,i)=>[have.has(k(x))?0:1,i]).sort((a,b)=>a[0]-b[0]||a[1]-b[1]).slice(0,100).map(([,i])=>list[i])}
function removeSource(/** @type {string} */ n){const X=mergedOf(pkg)['x-merge'],S=X.survivorship||{};
  X.from=from(pkg).filter(s=>s!==n);pkg.resources=pkg.resources.filter((/** @type {any} */ r)=>r.name!==n);
  if(X.deprecated)X.deprecated=X.deprecated.filter((/** @type {any} */ d)=>d.source!==n);
  for(const r of [S,...Object.values(S.fields||{})])for(const k of ['priority','trust'])if(/** @type {any} */ (r)[k])delete /** @type {any} */ (r)[k][n];
  delete samples[n];if(W.HDT_PREVIEW)delete W.HDT_PREVIEW.data[n];keepSamples()}

// ---- the Edit settings button, the changes box and the edit dialog ----
const nav=document.querySelector('nav'),main=document.querySelector('main');if(!nav||!main)return;
const btn=document.createElement('button');btn.type='button';btn.id='editbtn';btn.setAttribute('aria-pressed','false');btn.textContent='Edit settings';
btn.title='Change field mappings, source priority and trust, and survivorship rules, then download the edited datapackage.json';nav.insertBefore(btn,nav.querySelector('input'));
const box=document.createElement('section');box.id='changes';box.setAttribute('aria-label','Your changes');main.prepend(box);
const ed=document.createElement('section');ed.id='editor';ed.setAttribute('aria-labelledby','editor-t');ed.hidden=true;box.after(ed);
function drawEditor(){ed.hidden=!on;if(!on){ed.innerHTML='';return}
  const newF=fieldsOf(pkg).filter(f=>f['x-formula']==null&&!fieldsOf(ORIG).some(x=>x.name===f.name)),newS=from(pkg).filter(s=>!from(ORIG).includes(s));
  const cell=(/** @type {string} */ s,/** @type {string} */ f)=>`<td><div class="mc" data-src="${esc(s)}" data-f="${esc(f)}"></div></td>`;
  const grid=(/** @type {string} */ title,/** @type {string[]} */ fields,/** @type {string[]} */ sources)=>fields.length&&sources.length?`<h3>${title}</h3><div class="tw" tabindex="0" role="region" aria-label="${title}"><table><thead><tr><th>Field</th>${sources.map(s=>`<th>${esc(sTitle(s))}</th>`).join('')}</tr></thead><tbody>${fields.map(f=>`<tr><td>${esc(fTitle(f))}</td>${sources.map(s=>cell(s,f)).join('')}</tr>`).join('')}</tbody></table></div>`:'';
  ed.innerHTML=`<h2 id="editor-t">Add and edit</h2><p class="acts"><button type="button" data-e="field">Add field</button> ${W.hdtMapping?'<button type="button" data-e="source">Add source</button> ':''}<button type="button" data-e="dep">Deprecate a value</button>
   <select data-e="edit" aria-label="Edit or remove a field"><option value="">Edit a field…</option>${fieldsOf(pkg).map(f=>opt(f.name,fTitle(f.name),'')).join('')}</select></p>`+
   grid('New fields',newF.map(f=>f.name),from(pkg))+
   grid('New sources',mappable().map(f=>f.name),newS)+
   (newS.length?`<p class="acts">${newS.map(s=>`<button type="button" data-e="drop" data-s="${esc(s)}">Remove ${esc(sTitle(s))}</button>`).join(' ')}</p>`:'');
  drawMap()}
ed.addEventListener('click',e=>{const t=/** @type {any} */ (e.target),a=t.dataset&&t.dataset.e;
  if(a==='field')openField('');else if(a==='source')openSource();else if(a==='dep')openDeprecate();else if(a==='drop'){removeSource(t.dataset.s);after()}});
ed.addEventListener('change',e=>{const t=/** @type {any} */ (e.target);if(t.dataset.e==='edit'&&t.value){openField(t.value);t.value=''}});
const dlg=document.createElement('dialog');dlg.id='medit';dlg.setAttribute('aria-labelledby','medit-t');document.body.appendChild(dlg);
let on=false;
btn.onclick=()=>{on=!on;btn.setAttribute('aria-pressed',String(on));btn.textContent=on?'Done editing':'Edit settings';document.body.classList.toggle('editing',on);drawCells();drawChanges();drawEditor();drawPreview()};

function drawChanges(){const L=changes();box.hidden=!on&&!L.length;if(box.hidden){box.innerHTML='';return}
  box.innerHTML=`<h2>Your changes</h2><p class="desc">${L.length?`${L.length} change${L.length===1?'':'s'} to <code>${esc(FILE)}</code>, kept in this browser until you download or discard them. Save the download over <code>${esc(FILE)}</code> and run <code>node merge.js ${esc(FILE)} out.html --manage manage.html</code> to apply them; the counts on this page change after that run.`:'No changes yet. Edit a mapping, a source or a rule below.'}</p>`+
   (L.length?`<ul class="chg">${L.map(c=>`<li><b>${esc(c.what)}</b>: <code>${esc(c.from)}</code> → <code>${esc(c.to)}</code></li>`).join('')}</ul>
   <p class="acts"><button type="button" id="mdl">Download ${esc(FILE)}</button> <button type="button" id="mcopy">Copy JSON</button> <button type="button" id="mdiscard">Discard changes</button> <span id="mmsg" role="status" class="mute"></span></p>`:'')}
box.addEventListener('click',e=>{const t=/** @type {any} */ (e.target),msg=(/** @type {string} */ s)=>{const m=document.getElementById('mmsg');if(m)m.textContent=s};
  if(t.id==='mdl')saveFile(FILE,new Blob([JSON.stringify(pkg,null,1)+'\n'],{type:'application/json'})).then(()=>msg('Downloaded.'));
  else if(t.id==='mcopy')Promise.resolve().then(()=>navigator.clipboard.writeText(JSON.stringify(pkg,null,1))).then(()=>msg('Copied.'),()=>msg('Copying is blocked here; use Download.'));
  else if(t.id==='mdiscard'){pkg=clone(ORIG);keepSamples();after()}});
// downloads go through the claude.ai artifact viewer's downloads capability when the page runs there (it blocks <a download>), else a link
function saveFile(/** @type {string} */ name,/** @type {Blob} */ blob){
  if(W.hdtSave){W.hdtSave(name,blob);return Promise.resolve()}  // in the table's Data window in the artifact viewer, where the table page saves it
  const link=()=>{const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;document.body.appendChild(a);a.click();setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},0)};
  if(W.claude&&typeof W.claude.use==='function')return Promise.resolve(W.claude.use('downloads')).then((/** @type {any} */ d)=>d?d.save({filename:name,data:blob}):link(),link);
  link();return Promise.resolve()}

// ---- cells: show the edited value, and the controls while editing ----
const tagList=document.createElement('datalist');tagList.id='mtags';document.body.appendChild(tagList);
function drawTags(){tagList.innerHTML=allTags().map(t=>`<option value="${esc(t)}">`).join('');
  document.querySelectorAll('.tg').forEach(el=>{const n=/** @type {any} */ (el).dataset.f,f=fieldsOf(pkg).find(x=>x.name===n),L=tagsIn(f),ch=f&&JSON.stringify(L)!==JSON.stringify(tagsIn(fieldsOf(ORIG).find(x=>x.name===n)));
    el.innerHTML=L.map(t=>on&&f?`<button type="button" class="tag" data-a="untag" data-t="${esc(t)}" aria-label="Remove tag ${esc(t)} from ${esc(fTitle(n))}">${esc(t)} <span aria-hidden="true">×</span></button>`:`<span class="tag">${esc(t)}</span>`).join(' ')+(ch&&!on?' <span class="tag edited">edited</span>':'')+
      (on&&f?` <input class="ed" data-a="tag" list="mtags" placeholder="Add tag" aria-label="Add a tag to ${esc(fTitle(n))}">`:'')})}
// mapping cells only: redrawn after each save (the other controls keep their focus and what was typed)
// the type cell follows the edits, with a button that opens the field's form
function drawTypes(){document.querySelectorAll('.fy').forEach(el=>{const n=/** @type {any} */ (el).dataset.f,text=(/** @type {any} */ f)=>[f.type||'string',f.unit,W.displayText(f)].filter(Boolean).join(' · '),rt=W.hdtRules.text;
    const f=fieldsOf(pkg).find(x=>x.name===n),o=fieldsOf(ORIG).find(x=>x.name===n);if(!f){el.innerHTML='<span class="mute">removed</span>';return}
    el.innerHTML=esc(text(f))+(o&&(text(o)!==text(f)||rt(o)!==rt(f))?' <span class="tag edited">edited</span>':'')+(rt(f)?`<div class="mute">${esc(rt(f))}</div>`:'')+(on?`<div><button type="button" class="ed" data-a="field" aria-label="Edit field ${esc(fTitle(n))}: type, unit, value rules and display">Edit field</button></div>`:'')})}
function drawMap(){drawTags();drawTypes();document.querySelectorAll('.mc').forEach(el=>{const d=/** @type {any} */ (el).dataset,m=getMap(pkg,d.src,d.f),was=getMap(ORIG,d.src,d.f),ch=JSON.stringify(m)!==JSON.stringify(was);
    if(ch||!el.querySelector('.orig')){if(!el.querySelector('.orig')){const o=document.createElement('div');o.className='orig';while(el.firstChild)o.appendChild(el.firstChild);el.appendChild(o)}}
    const o=/** @type {HTMLElement} */ (el.querySelector('.orig'));o.hidden=ch;el.querySelectorAll('.now,.ed').forEach(x=>x.remove());
    if(ch)el.insertAdjacentHTML('beforeend',`<div class="now">${m==null?'<span class="mute">not mapped</span>':`<code>${esc(W.mapText(m))}</code>`} <span class="tag edited">edited</span></div>`);
    if(on||ch){const P=W.hdtFields.pointers(m);if(P.length&&W.hdtFields.missing(d.src,P).length===P.length)el.insertAdjacentHTML('beforeend',`<div class="now warn">${esc(sTitle(d.src))} has no such field</div>`)}
    if(on)el.insertAdjacentHTML('beforeend',`<button type="button" class="ed" data-a="map" aria-label="${m==null?'Map':'Edit'} ${esc(fTitle(d.f))} from ${esc(sTitle(d.src))}">${m==null?'Map':'Edit'}</button>`)})}
function drawCells(){drawMap();
  document.querySelectorAll('.ev').forEach(el=>{const d=/** @type {any} */ (el).dataset,v=res(pkg,d.src)[d.p],was=res(ORIG,d.src)[d.p];
    el.querySelectorAll('.ed').forEach(x=>x.remove());if(!el.querySelector('.v')){const s=document.createElement('span');s.className='v';s.textContent=el.textContent;el.textContent='';el.appendChild(s)}
    const vs=/** @type {HTMLElement} */ (el.querySelector('.v'));vs.hidden=on;if(!on)vs.textContent=String(v??(d.p==='x-staleDays'?(surv(pkg).maxAgeDays??'—'):'—'))+(JSON.stringify(v)!==JSON.stringify(was)?' (edited)':'');
    if(on)el.insertAdjacentHTML('beforeend',`<input class="ed" type="number" step="any" data-a="src" value="${v??''}" aria-label="${esc(sTitle(d.src))}: ${d.p==='x-priority'?'priority (lower wins)':d.p==='x-trust'?'trust (0 to 1)':'stale after (days)'}" style="width:6em">`)});
  document.querySelectorAll('.rl').forEach(el=>{const d=/** @type {any} */ (el).dataset,r=ruleOf(pkg,d.rf);el.querySelectorAll('.ed').forEach(x=>x.remove());
    if(on)el.insertAdjacentHTML('beforeend',`<span class="ed"><label>Rules <input data-a="rules" value="${esc((r.rules||[]).join(', '))}" placeholder="${d.rf?'as the whole table':'fresh, priority, recency'}" aria-describedby="rlhelp"></label> <label>Stale after (days) <input data-a="age" type="number" min="0" value="${r.maxAgeDays??''}" style="width:5em"></label> <span class="err" role="alert"></span></span>`)});
  if(on&&!document.getElementById('rlhelp')){const p=document.createElement('p');p.id='rlhelp';p.className='mute';p.textContent='Rules, in order, separated by commas: '+RULES.join(', ')+'. Leave empty for the default.';const t=document.getElementById('t-rules');if(t&&t.parentElement)t.parentElement.after(p)}
  const rh=document.getElementById('rlhelp');if(rh)rh.hidden=!on;
  document.querySelectorAll('.um').forEach(el=>{const d=/** @type {any} */ (el).dataset,td=/** @type {HTMLElement} */ (el.closest('td'));if(!td)return;td.querySelectorAll('.ed').forEach(x=>x.remove());
    if(on)td.insertAdjacentHTML('beforeend',`<span class="ed"> <select data-a="to" aria-label="Map ${esc(d.u)} from ${esc(sTitle(d.src))} to a field"><option value="">Map to…</option>${mappable().filter((/** @type {any} */ f)=>f.name!==KEYF).map((/** @type {any} */ f)=>`<option value="${esc(f.name)}">${esc(fTitle(f.name))}${getMap(pkg,d.src,f.name)!=null?' (mapped)':''}</option>`).join('')}</select></span>`)});
}
main.addEventListener('change',e=>{const t=/** @type {any} */ (e.target);if(!t.classList)return;
  const ev=t.closest('.ev'),rl=t.closest('.rl'),um=t.closest('td')&&t.closest('td').querySelector('.um');
  if(t.dataset.a==='src'&&ev){const d=ev.dataset,x=t.value.trim(),n=Number(x);if(x===''){delete res(pkg,d.src)[d.p];save()}else if(isFinite(n)&&(d.p!=='x-trust'||(n>=0&&n<=1))){res(pkg,d.src)[d.p]=n;save()}else{t.setAttribute('aria-invalid','true');t.title=d.p==='x-trust'?'Trust is a number from 0 to 1':'Give a number'}}
  else if(rl&&(t.dataset.a==='rules'||t.dataset.a==='age')){const d=rl.dataset,er=rl.querySelector('.err');
    if(t.dataset.a==='rules'){const L=t.value.split(/[,→>\s]+/).map((/** @type {string} */ x)=>x.trim()).filter(Boolean),bad=L.filter((/** @type {string} */ x)=>!RULES.includes(x));
      if(bad.length){er.textContent='Unknown rule: '+bad.join(', ');t.setAttribute('aria-invalid','true');return}er.textContent='';t.removeAttribute('aria-invalid');setRule(d.rf,'rules',L.length?L:null);save()}
    else{const x=t.value.trim(),n=Number(x);if(x!==''&&!(Number.isInteger(n)&&n>=0)){er.textContent='Stale after is a whole number of days';return}er.textContent='';setRule(d.rf,'maxAgeDays',x===''?null:n);save()}}
  else if(t.dataset.a==='tag')addTag(t);
  else if(t.dataset.a==='to'&&um&&t.value){const d=um.dataset;setMap(d.src,t.value,d.u);save();t.title='Mapped to '+fTitle(t.value)}});
function addTag(/** @type {any} */ t){const n=t.closest('.tg').dataset.f,was=tagsIn(fieldsOf(pkg).find(x=>x.name===n)),L=readTags([...was,t.value].join(',')),at=document.activeElement===t;t.value='';
  if(L.length>was.length){setTags(n,L);save();if(at)tagInput(n)}}
// Enter adds without waiting for the change event, which WebKit can leave out
main.addEventListener('keydown',e=>{const t=/** @type {any} */ (e.target);if(e.key==='Enter'&&t.dataset.a==='tag'){e.preventDefault();addTag(t)}});
const tagInput=(/** @type {string} */ n)=>{const i=/** @type {any} */ (document.querySelector(`.tg[data-f="${CSS.escape(n)}"] input`));if(i)i.focus()};
main.addEventListener('click',e=>{const b=/** @type {any} */ (e.target).closest('[data-a="untag"]');if(!b)return;const n=b.closest('.tg').dataset.f;
  setTags(n,tagsIn(fieldsOf(pkg).find(x=>x.name===n)).filter(x=>x!==b.dataset.t));save();tagInput(n)});
main.addEventListener('click',e=>{const t=/** @type {any} */ (e.target);if(t.dataset&&t.dataset.a==='field')openField(t.closest('.fy').dataset.f)});
main.addEventListener('click',e=>{const t=/** @type {any} */ (e.target);if(t.dataset&&t.dataset.a==='map'){const d=t.closest('.mc').dataset;openEdit(d.src,d.f,t)}});

function openEdit(/** @type {string} */ src,/** @type {string} */ f,/** @type {HTMLElement} */ back){
  const m0=getMap(pkg,src,f),m=m0==null?{}:typeof m0==='string'||Array.isArray(m0)?{from:m0}:m0,other={};
  for(const k in m)if(!FORM_KEYS.includes(k))/** @type {any} */ (other)[k]=m[k];
  const val=(/** @type {any} */ x)=>x==null?'':esc(x),fld=(/** @type {string} */ n,/** @type {string} */ l,/** @type {string} */ inner,/** @type {string} */ help)=>`<label class="fl">${l}${help?` <span class="mute">${help}</span>`:''}${inner}</label>`;
  dlg.innerHTML=`<form method="dialog" novalidate><h2 id="medit-t">${esc(fTitle(f))} from ${esc(sTitle(src))}</h2>
   ${fld('from','Pointer',`<input name="from" value="${val([].concat(m.from??[]).join(' | '))}" placeholder="/field" spellcheck="false">`,'JSON Pointer into the record; several with | (the first with a value wins)')}
   <div id="mfields"></div><div class="warn" role="status" id="mwarn"></div>
   <div class="row">${fld('unit','Unit',`<input name="unit" value="${val(m.unit)}" list="munits" placeholder="UCUM code" spellcheck="false">`,'')}${fld('scale','Scale',`<input name="scale" value="${val(m.scale)}" inputmode="decimal">`,'')}${fld('offset','Offset',`<input name="offset" value="${val(m.offset)}" inputmode="decimal">`,'')}${fld('round','Round to',`<input name="round" value="${val(m.round)}" inputmode="numeric">`,'decimals')}</div>
   <div class="row">${fld('case','Case',`<select name="case"><option value="">as given</option><option value="upper"${m.case==='upper'?' selected':''}>UPPER</option><option value="lower"${m.case==='lower'?' selected':''}>lower</option></select>`,'')}${fld('match','Match',`<input name="match" value="${val(m.match)}" placeholder="regular expression" spellcheck="false">`,'the first group is the value')}</div>
   ${fld('map','Value map',`<textarea name="map" rows="2" spellcheck="false" placeholder='{"AWS": "Automatic"}'>${m.map?esc(JSON.stringify(m.map)):''}</textarea>`,'JSON: source value → shown value')}
   ${fld('missing','Missing values',`<input name="missing" value="${val((m.missing||[]).join(', '))}" placeholder="n/a, -">`,'comma-separated')}
   ${fld('other','Other options',`<textarea name="other" rows="2" spellcheck="false">${Object.keys(other).length?esc(JSON.stringify(other)):''}</textarea>`,'JSON, e.g. lookup, template, const, split')}
   <div class="err" role="alert" id="merr"></div>
   <p class="acts"><button value="save" id="msave">Save</button> ${m0!=null?'<button value="remove" id="mremove" formnovalidate>Remove mapping</button> ':''}<button value="cancel" formnovalidate>Cancel</button></p>
   <datalist id="munits">${[...UNITS].map(u=>`<option value="${esc(u)}">`).join('')}</datalist></form>`;
  const fm=/** @type {HTMLFormElement} */ (dlg.querySelector('form')),err=/** @type {HTMLElement} */ (dlg.querySelector('#merr'));
  const FL=W.hdtFields,warn=/** @type {HTMLElement} */ (dlg.querySelector('#mwarn'));
  const check=()=>{const r=readForm(fm);err.innerHTML=r.errors.map(esc).join('<br>');warn.innerHTML=FL.warnings(src,sTitle(src),FL.pointers(r.m)).map(esc).join('<br>');return r};
  fm.addEventListener('input',()=>{check()});
  fm.addEventListener('submit',e=>{const sub=/** @type {any} */ (e).submitter,a=sub&&sub.value;
    if(a==='save'){const r=check();if(r.errors.length){e.preventDefault();return}setMap(src,f,r.m);save()}
    else if(a==='remove'){setMap(src,f,null);save()}});
  dlg.addEventListener('close',()=>{if(back&&back.isConnected)back.focus();else{const n=document.querySelector(`.mc[data-src="${CSS.escape(src)}"][data-f="${CSS.escape(f)}"] .ed`);if(n)/** @type {HTMLElement} */ (n).focus()}},{once:true});
  FL.picker(dlg.querySelector('#mfields'),fm.elements.namedItem('from'),{src,title:sTitle(src),names:[f,fTitle(f)],used:usedBy(src)});if(m0!=null)check();
  dlg.showModal();/** @type {HTMLElement} */ (fm.elements.namedItem('from')).focus()}
/** The columns that read a pointer of a source, by title. */
function usedBy(/** @type {string} */ src){const by=/** @type {Map<string,string[]>} */ (new Map()),M=res(pkg,src)['x-map']||{};
  const add=(/** @type {any} */ m,/** @type {string} */ t)=>{for(const p of W.hdtFields.pointers(m))by.set(p,[...(by.get(p)||[]),t])};
  add(M.key,fTitle(KEYF));for(const k in M.fields||{})add(M.fields[k],fTitle(k));add(M.recordId,'the record id');add(M.link,'the link');
  return(/** @type {string} */ p)=>by.get(p)||[]}

const css=document.createElement('style');css.textContent=`#editor{margin:16px 0;padding:4px 14px 10px;border:1px solid var(--line);border-radius:8px}#editor h2{margin-top:8px}#editor button,#editor select,#editbtn,#changes button,#medit button,.ed button{font:inherit;padding:4px 10px;border:1px solid var(--line);border-radius:6px;background:var(--head);color:var(--fg);cursor:pointer}
#editbtn[aria-pressed=true]{border-color:var(--acc);color:var(--acc)}#changes{margin:16px 0;padding:4px 14px 10px;border:1px solid var(--acc);border-radius:8px}#changes h2{margin-top:8px}
.chg{margin:8px 0;padding-left:20px}.chg code{background:var(--head);padding:0 3px;border-radius:3px}.acts{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
button.ed{margin-top:4px;min-height:24px;font:inherit;font-size:12px;padding:1px 8px;border:1px solid var(--line);border-radius:5px;background:var(--head);color:var(--acc);cursor:pointer}
.ed input,.ed select,input.ed,#medit input,#medit select,#medit textarea{font:inherit;font-size:13px;padding:3px 6px;border:1px solid var(--line);border-radius:5px;background:var(--bg);color:var(--fg)}
.tag.edited{color:var(--acc)}.tg{min-width:0}.editing .tg{display:flex;flex-wrap:wrap;gap:4px;min-width:130px}button.tag{font:inherit;font-size:12px;min-height:24px;background:var(--bg);color:var(--fg);cursor:pointer}.tg input.ed{width:90px;margin:0}.err{color:var(--bad);font-size:13px}[aria-invalid=true]{border-color:var(--bad)!important}
#medit{max-width:640px;width:calc(100% - 32px);border:1px solid var(--line);border-radius:10px;background:var(--bg);color:var(--fg);padding:16px 20px}#medit::backdrop{background:rgb(0 0 0/.35)}
#medit h2{margin:0 0 10px}#medit .fl{display:flex;flex-direction:column;gap:3px;margin:0 0 10px;font-weight:600;font-size:13px}#medit .fl .mute{font-weight:400}
#medit .row{display:flex;gap:10px;flex-wrap:wrap}#medit [hidden]{display:none}#medit fieldset{border:1px solid var(--line);border-radius:8px;margin:0 0 10px;padding:8px 12px 10px}#medit legend{font-weight:600;font-size:13px;padding:0 4px}#medit fieldset p{margin:0 0 8px;font-size:13px}#medit .ck{font-size:13px;margin-right:14px}#mcur,#mdec{flex:1 1 120px}.rl .ed{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:4px}#medit .row .fl{flex:1 1 120px}#medit textarea{font-family:ui-monospace,monospace;font-size:12px}`;document.head.appendChild(css);
drawCells();drawChanges();drawEditor();drawPreview();
W.hdtEdit={get pkg(){return pkg},changes};  // for the self-test
})();
