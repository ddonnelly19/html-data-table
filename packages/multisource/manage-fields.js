// Data management page: the source fields offered in the Map form (#212). manage.js puts this script in the page before
// manage-edit.js, which calls it. The fields come from window.HDT_EDIT.fields ({source: {n: records, more: list was cut,
// list: [{field: pointer, count: records with a value, sample, type}]}}); an added source's from its sample.
(function(){
'use strict';
const W=/** @type {any} */ (window),CFG=W.HDT_EDIT;if(!CFG)return;
/** @typedef {{field:string,count:number,sample?:any,type?:string}} Field */
/** @typedef {{n:number,more?:boolean,sampled?:boolean,list:Field[]}} Fields */
const esc=(/** @type {any} */ s)=>String(s??'').replace(/[&<>"']/g,c=>(/** @type {Record<string,string>} */ ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}))[c]);
const segs=(/** @type {string} */ p)=>p.split('/').slice(1),norm=(/** @type {string} */ s)=>s.toLowerCase().replace(/[^a-z0-9]/g,'');
const words=(/** @type {string} */ s)=>s.replace(/([a-z])([A-Z])/g,'$1 $2').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

const cache=/** @type {Map<any,Fields>} */ (new Map());
/** @param {string} src @returns {Fields|null} null when the page does not know the source's fields */
function fields(src){
  if(CFG.fields&&CFG.fields[src])return CFG.fields[src];
  const L=W.HDT_PREVIEW&&W.HDT_PREVIEW.data[src];if(!Array.isArray(L)||!W.hdtSourceFields)return null;
  let F=cache.get(L);if(!F)cache.set(L,F={n:L.length,sampled:true,list:W.hdtSourceFields(L.map(v=>({v})),['','—'])});
  return F}

/** The pointers a mapping reads: from, and the {pointers} of a template. @param {any} m @returns {string[]} */
function pointers(m){
  if(m==null)return[];if(typeof m==='string')return[m];if(Array.isArray(m))return m;
  return[...[].concat(m.from??[]),...[...String(m.template??'').matchAll(/\{([^}]*)\}/g)].map(x=>x[1])]}

/** Those of the pointers that no record of the source has. Pointers into a list or an always empty field cannot be checked, so they pass.
 * @param {string} src @param {string[]} ptrs @returns {string[]} */
function missing(src,ptrs){
  const F=fields(src);if(!F||F.more)return[];
  return ptrs.filter(p=>{if(!/^\/./.test(p))return false;const S=segs(p);
    return!F.list.some(f=>{const T=segs(f.field);
      return S.every((s,i)=>i>=T.length||s==='*'||s===T[i])&&(S.length<=T.length||f.type==='array'||!f.count)})})}

/** How alike a pointer's last part and a name are: 0 the same, 1 the same last word, 2 one holds the other, 3 a typo apart; Infinity otherwise.
 * @param {string} p @param {string} name */
function near(p,name){
  const last=(segs(p).pop()||''),a=norm(last),b=norm(name);if(!a||!b)return Infinity;if(a===b)return 0;
  const x=words(last).pop()||'',y=words(name).pop()||'';if(x===b||(x===y&&x.length>2))return 1;
  if(Math.min(a.length,b.length)>2&&(a.includes(b)||b.includes(a)))return 2;
  const n=Math.min(a.length,b.length);return n>3&&distance(a,b)<=(n>4?2:1)?3:Infinity}
function distance(/** @type {string} */ a,/** @type {string} */ b){
  let r=Array.from({length:b.length+1},(_,i)=>i);
  for(let i=1;i<=a.length;i++){const n=[i];for(let j=1;j<=b.length;j++)n[j]=Math.min(r[j]+1,n[j-1]+1,r[j-1]+(a[i-1]===b[j-1]?0:1));r=n}
  return r[b.length]}
/** Fields closest to any of the names first; those not alike are left out unless all is set, then unused ones come first.
 * @param {Field[]} list @param {string[]} names @param {(p:string)=>boolean} [used] */
function rank(list,names,used){
  return list.map((f,i)=>({f,i,s:Math.min(...names.map(n=>near(f.field,n))),u:used&&used(f.field)?1:0}))
    .filter(x=>used||x.s<Infinity).sort((a,b)=>(a.s===b.s?0:a.s-b.s)||a.u-b.u||a.i-b.i).map(x=>x.f)}

/** What the form says about pointers the source does not have. @param {string} src @param {string} title @param {string[]} ptrs @returns {string[]} */
function warnings(src,title,ptrs){
  const F=fields(src);if(!F)return[];
  return missing(src,ptrs).map(p=>{const s=rank(F.list,[segs(p).pop()||''])[0];
    return`${title} has no field ${p}${F.sampled?' in the records kept here':''}.${s?` Did you mean ${s.field}?`:''} You can still save it.`})}

/**
 * Put the list of a source's fields under the pointer input. Typing filters it by the pointer being typed (the last one, after a |).
 * @param {HTMLElement} box @param {HTMLInputElement} input
 * @param {{src:string,title:string,names:string[],used:(p:string)=>string[]}} o names: the column's name and title; used: the columns that read a pointer
 */
function picker(box,input,o){
  const F=fields(o.src);if(!F||!F.list.length){box.hidden=true;return}
  const all=rank(F.list,o.names,p=>o.used(p).length>0),of=F.sampled?' sample records':' records';
  box.innerHTML=`<div class="mute" id="mfcount" role="status"></div><div class="pfs" role="group" aria-label="Fields of ${esc(o.title)}"></div>`;
  const count=/** @type {HTMLElement} */ (box.firstElementChild),list=/** @type {HTMLElement} */ (box.lastElementChild);
  const typed=()=>(input.value.split('|').pop()||'').trim();
  function draw(){
    const t=typed(),exact=all.some(f=>f.field===t),q=t.toLowerCase().replace(/^\//,'');
    let L=exact||!q?all:all.filter(f=>f.field.toLowerCase().includes(q)||(norm(q)&&norm(f.field).includes(norm(q)))),close=false;
    if(!L.length){L=rank(all,[segs(t).pop()||t]);close=true}
    const at=Math.max(0,L.findIndex(f=>f.field===t));
    count.textContent=(close?`No field matches${L.length?'; the closest:':'.'}`:L.length===all.length?`${all.length} fields in ${o.title}. Pick one, or type to filter.`:`${L.length} of ${all.length} fields`)+(F&&F.more?' (the list is cut)':'');
    list.hidden=!L.length;
    list.innerHTML=L.map((f,i)=>{const u=o.used(f.field);return`<button type="button" class="pf" data-p="${esc(f.field)}" aria-pressed="${f.field===t}" tabindex="${i===at?0:-1}"><code>${esc(f.field)}</code>${f.sample!=null?`<span class="ps">${esc(f.sample)}</span>`:''}<span class="mute">${f.count?`${f.type?f.type+' · ':''}${f.count} of ${F&&F.n}${of}`:'always empty'}${u.length?' · used by '+esc(u.join(', ')):''}</span></button>`}).join('');
    const on=/** @type {HTMLElement|null} */ (list.querySelector('[aria-pressed=true]'));list.scrollTop=on?on.offsetTop-list.offsetTop:0}
  list.addEventListener('click',e=>{const b=/** @type {any} */ (e.target).closest('.pf');if(!b)return;
    input.value=[...input.value.split('|').slice(0,-1).map(x=>x.trim()),b.dataset.p].join(' | ');input.dispatchEvent(new Event('input',{bubbles:true}));input.focus()});
  const go=(/** @type {any} */ el)=>{if(!el)return;list.querySelectorAll('.pf').forEach(x=>{/** @type {HTMLElement} */ (x).tabIndex=x===el?0:-1});el.focus()};
  input.addEventListener('keydown',e=>{if(e.key==='ArrowDown'&&!list.hidden){e.preventDefault();go(list.querySelector('.pf[tabindex="0"]'))}});
  list.addEventListener('keydown',e=>{const b=/** @type {any} */ (e.target).closest('.pf');if(!b)return;const k=e.key;
    if(k==='ArrowDown'||k==='ArrowUp'||k==='Home'||k==='End'){e.preventDefault();
      if(k==='ArrowUp'&&!b.previousElementSibling)input.focus();else go(k==='ArrowDown'?b.nextElementSibling:k==='ArrowUp'?b.previousElementSibling:k==='Home'?list.firstElementChild:list.lastElementChild)}});
  input.addEventListener('input',draw);draw()}

const css=document.createElement('style');css.textContent=`#mfields{margin:-4px 0 10px;font-size:13px}.pfs{max-height:190px;overflow:auto;margin-top:4px;border:1px solid var(--line);border-radius:6px}
#medit .pf{display:flex;flex-wrap:wrap;gap:2px 10px;align-items:baseline;width:100%;min-height:28px;padding:4px 8px;border:0;border-radius:0;background:var(--bg);text-align:left;font-size:13px}#medit .pf+.pf{border-top:1px solid var(--line)}
#medit .pf:hover,#medit .pf[aria-pressed=true]{background:var(--head)}#medit .pf[aria-pressed=true] code{color:var(--acc);font-weight:600}#medit .pf:focus-visible{outline:2px solid var(--acc);outline-offset:-2px}
.pf code{overflow-wrap:anywhere}.pf .ps{max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.pf .mute{margin-left:auto;font-size:12px}#mwarn{font-size:13px}#mwarn:not(:empty){margin-bottom:10px}`;document.head.appendChild(css);
W.hdtFields={fields,pointers,missing,warnings,picker};
})();
