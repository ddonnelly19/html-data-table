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
const SOURCES=/** @type {string[]} */ ([].concat(mergedOf(ORIG)['x-merge'].from||[]));
const FIELDS=(mergedOf(ORIG).schema.fields||[]).filter((/** @type {any} */ f)=>f['x-formula']==null);
const fTitle=(/** @type {string} */ n)=>{const f=(mergedOf(ORIG).schema.fields||[]).find((/** @type {any} */ x)=>x.name===n)||{};return (f['x-table']||{}).l||f.title||n};
const sTitle=(/** @type {string} */ n)=>res(ORIG,n).title||n;

// ---- reading and writing the package ----
const getMap=(/** @type {any} */ p,/** @type {string} */ s,/** @type {string} */ f)=>{const M=res(p,s)['x-map']||{};return f===KEYF?M.key:(M.fields||{})[f]};
function setMap(/** @type {string} */ s,/** @type {string} */ f,/** @type {any} */ m){const r=res(pkg,s);const M=r['x-map']=r['x-map']||{};
  if(f===KEYF){if(m==null)delete M.key;else M.key=m}else{M.fields=M.fields||{};if(m==null)delete M.fields[f];else M.fields[f]=m}}
const surv=(/** @type {any} */ p)=>{const X=mergedOf(p)['x-merge']=mergedOf(p)['x-merge']||{};return X.survivorship=X.survivorship||{}};
const ruleOf=(/** @type {any} */ p,/** @type {string} */ rf)=>{const S=surv(p);return rf?((S.fields||{})[rf]||{}):S};
function setRule(/** @type {string} */ rf,/** @type {string} */ k,/** @type {any} */ v){const S=surv(pkg);let r=S;if(rf){S.fields=S.fields||{};r=S.fields[rf]=S.fields[rf]||{}}
  if(v==null)delete r[k];else r[k]=v;if(rf&&!Object.keys(r).length)delete S.fields[rf]}
const save=()=>{if(JSON.stringify(pkg)===JSON.stringify(ORIG))store.del();else store.set(JSON.stringify(pkg));drawChanges();drawMap()};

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
  for(const name of SOURCES){const s={name},a=res(ORIG,name),b=res(pkg,name);
    for(const [p,l] of [['x-priority','priority'],['x-trust','trust'],['x-staleDays','stale after (days)']])if(J(a[p])!==J(b[p]))out.push({what:`${sTitle(s.name)} · ${l}`,from:a[p]??'—',to:b[p]??'—'});
    const fs=new Set([KEYF,...Object.keys((a['x-map']||{}).fields||{}),...Object.keys((b['x-map']||{}).fields||{})]);
    for(const f of fs){const x=getMap(ORIG,s.name,f),y=getMap(pkg,s.name,f);if(J(x)!==J(y))out.push({what:`${sTitle(s.name)} · ${fTitle(f)}`,from:x==null?'not mapped':W.mapText(x),to:y==null?'not mapped':W.mapText(y)})}}
  const rfs=new Set(['',...Object.keys(ruleOf(ORIG,'').fields||{}),...Object.keys(ruleOf(pkg,'').fields||{})]);
  for(const rf of rfs){const a=ruleOf(ORIG,rf),b=ruleOf(pkg,rf),who=rf?fTitle(rf):'Whole table';
    if(J(a.rules)!==J(b.rules))out.push({what:`Rules · ${who}`,from:(a.rules||[]).join(' → ')||'default',to:(b.rules||[]).join(' → ')||'default'});
    if(J(a.maxAgeDays)!==J(b.maxAgeDays))out.push({what:`Rules · ${who} · stale after (days)`,from:a.maxAgeDays??'—',to:b.maxAgeDays??'—'})}
  return out}

// ---- the Edit settings button, the changes box and the edit dialog ----
const nav=document.querySelector('nav'),main=document.querySelector('main');if(!nav||!main)return;
const btn=document.createElement('button');btn.type='button';btn.id='editbtn';btn.setAttribute('aria-pressed','false');btn.textContent='Edit settings';
btn.title='Change field mappings, source priority and trust, and survivorship rules, then download the edited datapackage.json';nav.insertBefore(btn,nav.querySelector('input'));
const box=document.createElement('section');box.id='changes';box.setAttribute('aria-label','Your changes');main.prepend(box);
const dlg=document.createElement('dialog');dlg.id='medit';dlg.setAttribute('aria-labelledby','medit-t');document.body.appendChild(dlg);
let on=false;
btn.onclick=()=>{on=!on;btn.setAttribute('aria-pressed',String(on));btn.textContent=on?'Done editing':'Edit settings';document.body.classList.toggle('editing',on);drawCells();drawChanges()};

function drawChanges(){const L=changes();box.hidden=!on&&!L.length;if(box.hidden){box.innerHTML='';return}
  box.innerHTML=`<h2>Your changes</h2><p class="desc">${L.length?`${L.length} change${L.length===1?'':'s'} to <code>${esc(FILE)}</code>, kept in this browser until you download or discard them. Save the download over <code>${esc(FILE)}</code> and run <code>node merge.js ${esc(FILE)} out.html --manage manage.html</code> to apply them; the counts on this page change after that run.`:'No changes yet. Edit a mapping, a source or a rule below.'}</p>`+
   (L.length?`<ul class="chg">${L.map(c=>`<li><b>${esc(c.what)}</b>: <code>${esc(c.from)}</code> → <code>${esc(c.to)}</code></li>`).join('')}</ul>
   <p class="acts"><button type="button" id="mdl">Download ${esc(FILE)}</button> <button type="button" id="mcopy">Copy JSON</button> <button type="button" id="mdiscard">Discard changes</button> <span id="mmsg" role="status" class="mute"></span></p>`:'')}
box.addEventListener('click',e=>{const t=/** @type {any} */ (e.target),msg=(/** @type {string} */ s)=>{const m=document.getElementById('mmsg');if(m)m.textContent=s};
  if(t.id==='mdl')saveFile(FILE,new Blob([JSON.stringify(pkg,null,1)+'\n'],{type:'application/json'})).then(()=>msg('Downloaded.'));
  else if(t.id==='mcopy')Promise.resolve().then(()=>navigator.clipboard.writeText(JSON.stringify(pkg,null,1))).then(()=>msg('Copied.'),()=>msg('Copying is blocked here; use Download.'));
  else if(t.id==='mdiscard'){pkg=clone(ORIG);save();drawCells()}});
// downloads go through the claude.ai artifact viewer's downloads capability when the page runs there (it blocks <a download>), else a link
function saveFile(/** @type {string} */ name,/** @type {Blob} */ blob){
  const link=()=>{const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;document.body.appendChild(a);a.click();setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},0)};
  if(W.claude&&typeof W.claude.use==='function')return Promise.resolve(W.claude.use('downloads')).then((/** @type {any} */ d)=>d?d.save({filename:name,data:blob}):link(),link);
  link();return Promise.resolve()}

// ---- cells: show the edited value, and the controls while editing ----
// mapping cells only: redrawn after each save (the other controls keep their focus and what was typed)
function drawMap(){document.querySelectorAll('.mc').forEach(el=>{const d=/** @type {any} */ (el).dataset,m=getMap(pkg,d.src,d.f),was=getMap(ORIG,d.src,d.f),ch=JSON.stringify(m)!==JSON.stringify(was);
    if(ch||!el.querySelector('.orig')){if(!el.querySelector('.orig')){const o=document.createElement('div');o.className='orig';while(el.firstChild)o.appendChild(el.firstChild);el.appendChild(o)}}
    const o=/** @type {HTMLElement} */ (el.querySelector('.orig'));o.hidden=ch;el.querySelectorAll('.now,.ed').forEach(x=>x.remove());
    if(ch)el.insertAdjacentHTML('beforeend',`<div class="now">${m==null?'<span class="mute">not mapped</span>':`<code>${esc(W.mapText(m))}</code>`} <span class="tag edited">edited</span></div>`);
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
    if(on)td.insertAdjacentHTML('beforeend',`<span class="ed"> <select data-a="to" aria-label="Map ${esc(d.u)} from ${esc(sTitle(d.src))} to a field"><option value="">Map to…</option>${FIELDS.filter((/** @type {any} */ f)=>f.name!==KEYF).map((/** @type {any} */ f)=>`<option value="${esc(f.name)}">${esc(fTitle(f.name))}${getMap(pkg,d.src,f.name)!=null?' (mapped)':''}</option>`).join('')}</select></span>`)});
}
main.addEventListener('change',e=>{const t=/** @type {any} */ (e.target);if(!t.classList)return;
  const ev=t.closest('.ev'),rl=t.closest('.rl'),um=t.closest('td')&&t.closest('td').querySelector('.um');
  if(t.dataset.a==='src'&&ev){const d=ev.dataset,x=t.value.trim(),n=Number(x);if(x===''){delete res(pkg,d.src)[d.p];save()}else if(isFinite(n)&&(d.p!=='x-trust'||(n>=0&&n<=1))){res(pkg,d.src)[d.p]=n;save()}else{t.setAttribute('aria-invalid','true');t.title=d.p==='x-trust'?'Trust is a number from 0 to 1':'Give a number'}}
  else if(rl&&(t.dataset.a==='rules'||t.dataset.a==='age')){const d=rl.dataset,er=rl.querySelector('.err');
    if(t.dataset.a==='rules'){const L=t.value.split(/[,→>\s]+/).map((/** @type {string} */ x)=>x.trim()).filter(Boolean),bad=L.filter((/** @type {string} */ x)=>!RULES.includes(x));
      if(bad.length){er.textContent='Unknown rule: '+bad.join(', ');t.setAttribute('aria-invalid','true');return}er.textContent='';t.removeAttribute('aria-invalid');setRule(d.rf,'rules',L.length?L:null);save()}
    else{const x=t.value.trim(),n=Number(x);if(x!==''&&!(Number.isInteger(n)&&n>=0)){er.textContent='Stale after is a whole number of days';return}er.textContent='';setRule(d.rf,'maxAgeDays',x===''?null:n);save()}}
  else if(t.dataset.a==='to'&&um&&t.value){const d=um.dataset;setMap(d.src,t.value,d.u);save();t.title='Mapped to '+fTitle(t.value)}});
main.addEventListener('click',e=>{const t=/** @type {any} */ (e.target);if(t.dataset&&t.dataset.a==='map'){const d=t.closest('.mc').dataset;openEdit(d.src,d.f,t)}});

function openEdit(/** @type {string} */ src,/** @type {string} */ f,/** @type {HTMLElement} */ back){
  const m0=getMap(pkg,src,f),m=m0==null?{}:typeof m0==='string'||Array.isArray(m0)?{from:m0}:m0,other={};
  for(const k in m)if(!FORM_KEYS.includes(k))/** @type {any} */ (other)[k]=m[k];
  const val=(/** @type {any} */ x)=>x==null?'':esc(x),fld=(/** @type {string} */ n,/** @type {string} */ l,/** @type {string} */ inner,/** @type {string} */ help)=>`<label class="fl">${l}${help?` <span class="mute">${help}</span>`:''}${inner}</label>`;
  dlg.innerHTML=`<form method="dialog" novalidate><h2 id="medit-t">${esc(fTitle(f))} from ${esc(sTitle(src))}</h2>
   ${fld('from','Pointer',`<input name="from" value="${val([].concat(m.from??[]).join(' | '))}" placeholder="/field" spellcheck="false">`,'JSON Pointer into the record; several with | (the first with a value wins)')}
   <div class="row">${fld('unit','Unit',`<input name="unit" value="${val(m.unit)}" list="munits" placeholder="UCUM code" spellcheck="false">`,'')}${fld('scale','Scale',`<input name="scale" value="${val(m.scale)}" inputmode="decimal">`,'')}${fld('offset','Offset',`<input name="offset" value="${val(m.offset)}" inputmode="decimal">`,'')}${fld('round','Round to',`<input name="round" value="${val(m.round)}" inputmode="numeric">`,'decimals')}</div>
   <div class="row">${fld('case','Case',`<select name="case"><option value="">as given</option><option value="upper"${m.case==='upper'?' selected':''}>UPPER</option><option value="lower"${m.case==='lower'?' selected':''}>lower</option></select>`,'')}${fld('match','Match',`<input name="match" value="${val(m.match)}" placeholder="regular expression" spellcheck="false">`,'the first group is the value')}</div>
   ${fld('map','Value map',`<textarea name="map" rows="2" spellcheck="false" placeholder='{"AWS": "Automatic"}'>${m.map?esc(JSON.stringify(m.map)):''}</textarea>`,'JSON: source value → shown value')}
   ${fld('missing','Missing values',`<input name="missing" value="${val((m.missing||[]).join(', '))}" placeholder="n/a, -">`,'comma-separated')}
   ${fld('other','Other options',`<textarea name="other" rows="2" spellcheck="false">${Object.keys(other).length?esc(JSON.stringify(other)):''}</textarea>`,'JSON, e.g. lookup, template, const, split')}
   <div class="err" role="alert" id="merr"></div>
   <p class="acts"><button value="save" id="msave">Save</button> ${m0!=null?'<button value="remove" id="mremove" formnovalidate>Remove mapping</button> ':''}<button value="cancel" formnovalidate>Cancel</button></p>
   <datalist id="munits">${[...UNITS].map(u=>`<option value="${esc(u)}">`).join('')}</datalist></form>`;
  const fm=/** @type {HTMLFormElement} */ (dlg.querySelector('form')),err=/** @type {HTMLElement} */ (dlg.querySelector('#merr'));
  const check=()=>{const r=readForm(fm);err.innerHTML=r.errors.map(esc).join('<br>');return r};
  fm.addEventListener('input',()=>{check()});
  fm.addEventListener('submit',e=>{const sub=/** @type {any} */ (e).submitter,a=sub&&sub.value;
    if(a==='save'){const r=check();if(r.errors.length){e.preventDefault();return}setMap(src,f,r.m);save()}
    else if(a==='remove'){setMap(src,f,null);save()}});
  dlg.addEventListener('close',()=>{if(back&&back.isConnected)back.focus();else{const n=document.querySelector(`.mc[data-src="${CSS.escape(src)}"][data-f="${CSS.escape(f)}"] .ed`);if(n)/** @type {HTMLElement} */ (n).focus()}},{once:true});
  dlg.showModal();/** @type {HTMLElement} */ (fm.elements.namedItem('from')).focus()}

const css=document.createElement('style');css.textContent=`#editbtn,#changes button,#medit button,.ed button{font:inherit;padding:4px 10px;border:1px solid var(--line);border-radius:6px;background:var(--head);color:var(--fg);cursor:pointer}
#editbtn[aria-pressed=true]{border-color:var(--acc);color:var(--acc)}#changes{margin:16px 0;padding:4px 14px 10px;border:1px solid var(--acc);border-radius:8px}#changes h2{margin-top:8px}
.chg{margin:8px 0;padding-left:20px}.chg code{background:var(--head);padding:0 3px;border-radius:3px}.acts{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
button.ed{margin-top:4px;font:inherit;font-size:12px;padding:1px 8px;border:1px solid var(--line);border-radius:5px;background:var(--head);color:var(--acc);cursor:pointer}
.ed input,.ed select,input.ed,#medit input,#medit select,#medit textarea{font:inherit;font-size:13px;padding:3px 6px;border:1px solid var(--line);border-radius:5px;background:var(--bg);color:var(--fg)}
.tag.edited{color:var(--acc)}.err{color:var(--bad);font-size:13px}[aria-invalid=true]{border-color:var(--bad)!important}
#medit{max-width:640px;width:calc(100% - 32px);border:1px solid var(--line);border-radius:10px;background:var(--bg);color:var(--fg);padding:16px 20px}#medit::backdrop{background:rgb(0 0 0/.35)}
#medit h2{margin:0 0 10px}#medit .fl{display:flex;flex-direction:column;gap:3px;margin:0 0 10px;font-weight:600;font-size:13px}#medit .fl .mute{font-weight:400}
#medit .row{display:flex;gap:10px;flex-wrap:wrap}.rl .ed{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:4px}#medit .row .fl{flex:1 1 120px}#medit textarea{font-family:ui-monospace,monospace;font-size:12px}`;document.head.appendChild(css);
drawCells();drawChanges();
W.hdtEdit={get pkg(){return pkg},changes};  // for the self-test
})();
