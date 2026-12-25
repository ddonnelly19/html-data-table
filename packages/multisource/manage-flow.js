// Data management page: Column flow. Draws how one column of the merged table is made: a lane per source (the field it is
// read from, then each step its x-map entry applies), the rules that pick the shown value, and the result; or a formula
// with its inputs. manage.js puts this script in the page after window.HDT_FLOW ({filled, matched, rows, why, sym, key}).
// manage-edit.js calls window.hdtFlow(pkg) after each change, so the diagram follows the edits. When the page embeds a
// sample (manage-preview.js), an example row runs through the steps with the merge's own code, one step more at a time.
(function(){
'use strict';
const W=/** @type {any} */ (window),D=W.HDT_FLOW,box=document.getElementById('flowbox');if(!D||!box)return;
const host=/** @type {HTMLElement} */ (box);
/** @typedef {Record<string,any>} Obj */
/** @typedef {{t:string, d:string, m?:Obj, type?:string}} Step   one node: title, detail (HTML), and the mapping up to and including it */
const esc=(/** @type {any} */ s)=>String(s??'').replace(/[&<>"']/g,c=>(/** @type {Record<string,string>} */ ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}))[c]);
const code=(/** @type {any} */ s)=>`<code>${esc(s)}</code>`,sym=(/** @type {any} */ u)=>D.sym[u]||(u in D.sym?'no unit':u);
const show=(/** @type {any} */ v)=>v==null||v===''||(Array.isArray(v)&&!v.length)?'—':Array.isArray(v)?v.map(x=>x&&typeof x==='object'?x.v??x.name??JSON.stringify(x):x).join('; '):typeof v==='object'?JSON.stringify(v):String(v);
const short=(/** @type {string} */ s)=>s.length>90?s.slice(0,89)+'…':s;
const numeric=(/** @type {Obj} */ f)=>f.type==='number'||f.type==='integer';
let pkg=/** @type {any} */ (W.HDT_EDIT.pkg),col='',row='',ran=/** @type {{key:string,res:any}|null} */ (null);

const mergedOf=(/** @type {any} */ p)=>p.resources.find((/** @type {any} */ r)=>r['x-merge']);
const lab=(/** @type {Obj} */ f)=>(f['x-table']||{}).l||f.title||f.name;
/** The sample merged with the current settings, or null (no sample in the page, or settings that cannot be merged). */
function example(){const key=JSON.stringify(pkg);if(!ran||ran.key!==key){let res=null;try{res=W.hdtPreviewRun?W.hdtPreviewRun(pkg):null}catch(e){}ran={key,res}}return ran.res}

// ---- one mapping as steps ----
/** @param {Obj} m @param {Obj} f @param {any} p @param {boolean} text the example gives this number as text, such as "4,000 ft" @returns {Step[]} in the order mapValue (packages/feed/mapping.js) applies them */
function stepsOf(m,f,p,text){
  /** @type {Step[]} */ const out=[];/** @type {Obj} */ let cur={};let type=f.type==='array'?'array':'string';
  const add=(/** @type {string} */ t,/** @type {string} */ d,/** @type {Obj} */ more={})=>{cur={...cur,...more};out.push({t,d,m:cur,type})};
  const miss=m.missing?{missing:m.missing}:{},gone=m.missing?`<div class="mute">blank if ${m.missing.map(code).join(', ')}</div>`:'';
  if('const' in m)add('Fixed value',code(JSON.stringify(m.const))+gone,{const:m.const,...miss});
  else if(m.template)add('Combine fields',code(m.template)+gone,{template:m.template,...miss});
  else{const L=/** @type {string[]} */ ([]).concat(m.from??[]);
    add(L.length>1?'First with a value':'Source field',L.map(x=>x==='@key'?'the record’s own key':code(x)).join(' or ')+(f.type==='array'&&L.some(x=>x.includes('*'))?'<div class="mute">every match is an item</div>':'')+gone,{from:m.from,...miss})}
  if(m.match)add('Extract',`the part matching ${code(m.match)}`,{match:m.match,...(m.flags?{flags:m.flags}:{})});
  if(m.map){const E=Object.entries(m.map);add('Translate',E.slice(0,3).map(([a,b])=>`${a==='*'?'anything else':code(a)} → ${b==null?'blank':esc(b)}`).join('<br>')+(E.length>3?`<div class="mute">and ${E.length-3} more</div>`:''),{map:m.map})}
  if(m.lookup){const r=p.resources.find((/** @type {any} */ x)=>x.name===m.lookup)||{};add('Look up',`in ${esc(r.title||m.lookup)}`,{lookup:m.lookup})}
  if(numeric(f)){type='number';if(text&&!m.map&&!m.lookup)add('Read as','a number');
    if(m.scale!=null||m.offset!=null)add('Calculate',[m.scale!=null&&`× ${m.scale}`,m.offset!=null&&(m.offset<0?`− ${-m.offset}`:`+ ${m.offset}`)].filter(Boolean).join(' '),{...(m.scale!=null?{scale:m.scale}:{}),...(m.offset!=null?{offset:m.offset}:{})});
    if(m.unit&&f.unit&&sym(m.unit)!==sym(f.unit))add('Convert unit',`${esc(sym(m.unit))} → ${esc(sym(f.unit))}`,{unit:m.unit});
    if(f.type==='integer'){type='integer';add('Round','to a whole number')}
    else if(m.round!=null)add('Round',`to ${m.round} decimal${m.round===1?'':'s'}`,{round:m.round})}
  else if(f.type==='boolean'){type='boolean';add('Read as','yes or no')}
  else if(f.type==='date'||f.type==='datetime'){type=f.type;add('Read as',f.type==='date'?'a date':'a date and time')}
  else if(f.type==='array'){if(m.split!=null)add('Split',`into items at ${code(m.split)}`,{split:m.split})}
  else if(m.case)add('Change case',m.case==='upper'?'to UPPER case':'to lower case',{case:m.case});
  return out;
}
const norm=(/** @type {any} */ m)=>typeof m==='string'||Array.isArray(m)?{from:m}:m;

// ---- drawing ----
/** @param {string} t @param {string} d @param {string} [v] example value (HTML) @param {string} [cls] */
const node=(t,d,v,cls='')=>`<div class="fn ${cls}"><div class="ft">${esc(t)}</div><div class="fd">${d}</div>${v?`<div class="fv">${v}</div>`:''}</div>`;
const val=(/** @type {any} */ v)=>esc(short(show(v)));
const goTo=(/** @type {Obj} */ f)=>`<a href="#flow-${esc(encodeURIComponent(f.name))}">${esc(lab(f))}</a>`;

/** The rules that apply to a field, as the nodes of the merge box. */
function rulesHtml(/** @type {Obj} */ f,/** @type {any} */ p,/** @type {string[]} */ srcs,/** @type {(n:string)=>string} */ title){
  const X=mergedOf(p)['x-merge'],S=X.survivorship||{},r={...S,...((S.fields||{})[f.name]||{})},own=(S.fields||{})[f.name];
  const L=/** @type {string[]} */ ([]);
  if(r.combine==='union'&&f.type==='array')L.push(`Combines the items of ${r.combineFrom?r.combineFrom.map(title).map(esc).join(', '):'every source'}, without repeats`);
  else if(srcs.length<2)L.push('One source, so nothing to choose between');
  else{
    // the same ranking as merge.js: the field's own map, then the table's, then each source's x-priority
    const from=/** @type {string[]} */ (X.from),base=(/** @type {string} */ n)=>(p.resources.find((/** @type {any} */ x)=>x.name===n)||{})['x-priority']??1e6+from.indexOf(n);
    const rank=(/** @type {string} */ n)=>r.priority&&n in r.priority?r.priority[n]:(r.priority?1e9:0)+base(n);
    const order=srcs.slice().sort((a,b)=>rank(a)-rank(b)).map(title).map(esc).join(', then ');
    const text=/** @type {Obj} */ ({fresh:'Values that are not stale',priority:`Source order: ${order}`,recency:'Most recently fetched',majority:'The value most sources give',completeness:'The most complete source',trust:'The most trusted source'});
    L.push(`<ol>${(r.rules||['fresh','priority','recency']).map((/** @type {string} */ x)=>`<li>${text[x]||esc(x)}</li>`).join('')}</ol>`);
    if(r.tolerance!=null)L.push(`Values within ${esc(r.tolerance)} count as the same`)}
  if(S.classes&&f.name!==S.classes.field){const c=mergedOf(p).schema.fields.find((/** @type {any} */ x)=>x.name===S.classes.field);L.push(`Some rules depend on ${esc(c?lab(c):S.classes.field)}`)}
  for(const d of(X.deprecated||[]).filter((/** @type {any} */ d)=>d.field===f.name).slice(0,3))L.push(`Never ${esc(title(d.source))}’s ${d.value!==undefined?code(d.value):'value'}${d.key!==undefined?` for ${esc(d.key)}`:''}: ${esc(d.reason)}`);
  return L.map(x=>`<div>${x}</div>`).join('')+`<div><a href="#${own?'rule-'+esc(encodeURIComponent(f.name)):'rules'}">${own?'Its rules':'Table rules'}</a></div>`;
}

function draw(){
  const res=example(),p=res?res.package:pkg,T=mergedOf(p),F=/** @type {Obj[]} */ (T.schema.fields||[]),X=T['x-merge'],K=/** @type {string} */ ([].concat(T.schema.primaryKey)[0]);
  if(!F.length){host.innerHTML='<p class="empty">No columns.</p>';return}
  const f=F.find(x=>x.name===col)||F.find(x=>x.name!==K)||F[0];col=f.name;
  const R=(/** @type {string} */ n)=>p.resources.find((/** @type {any} */ r)=>r.name===n)||{},title=(/** @type {string} */ n)=>R(n).title||n;
  const map=(/** @type {string} */ n)=>{const M=R(n)['x-map']||{},m=f.name===K?M.key:(M.fields||{})[f.name];return m==null?null:norm(m)};
  const srcs=/** @type {string[]} */ (X.from).filter(n=>map(n)),none=/** @type {string[]} */ (X.from).filter(n=>!map(n)),fx=f['x-formula'];
  const dec=(/** @type {Obj} */ g)=>(g['x-table']||{}).dec??2;
  const fmt=(/** @type {any} */ v,/** @type {Obj} */ g)=>typeof v==='number'?(Number.isInteger(v)?((g['x-table']||{}).group===false||(g['x-table']||{}).id)?String(v):v.toLocaleString('en-US'):v.toFixed(dec(g)))+(g.unit&&sym(g.unit)!=='no unit'?' '+sym(g.unit):''):short(show(v));

  // the example row: the one picked, else the first of those that say most about this column (a value to show, then rows that differ, then shared ones)
  const rows=/** @type {Obj[]} */ (res?res.rows:[]),score=(/** @type {Obj} */ r)=>{const C=f.name===K?r.src||[]:(r.claims||{})[f.name]||[];return(show(r[f.name])==='—'?0:1000)+C.length*10+C.reduce((/** @type {number} */ a,/** @type {any} */ c)=>a+(c.refs||[]).length,0)};
  const ex=rows.find(r=>String(r[K])===row)||rows.reduce((/** @type {Obj|undefined} */ a,r)=>!a||score(r)>score(a)?r:a,undefined);
  const name=F.find(x=>x.name!==K&&(x.type||'string')==='string'&&x['x-formula']==null),rowText=(/** @type {Obj} */ r)=>show(r[K])+(name&&show(r[name.name])!=='—'?' · '+show(r[name.name]):'');
  const claims=/** @type {any[]} */ (ex&&(ex.claims||{})[f.name]||[]);

  const cell=(/** @type {string} */ n)=>{const c=claims.find(c=>(c.refs||[]).some((/** @type {any} */ r)=>r.source===n));return c&&c.rank};
  const out=node('Column',`<b>${esc(lab(f))}</b><div class="mute">${esc([f.type||'string',f.unit&&sym(f.unit)].filter(Boolean).join(' · '))}</div>`,ex?esc(fmt(ex[f.name],f)):'','fout');
  let left='',mid='',note='';
  if(fx!=null){
    const names=/** @type {string[]} */ ([...new Set([...String(fx).matchAll(/\{([^{}]+)\}/g)].map(x=>x[1].trim()))]);
    left=names.map(n=>{const g=F.find(x=>x.name===n);return`<li class="flane"><div class="fs">${g?node('Input column',goTo(g),ex?esc(fmt(ex[n],g)):''):node('Input column',esc(n),'','fbad')}</div></li>`}).join('');
    const text=esc(fx).replace(/\{([^{}]+)\}/g,(_,n)=>{const g=F.find(x=>x.name===n.trim());return`<b>${g?esc(lab(g)):n}</b>`});
    mid=node('Formula',text+`<div class="mute">blank when an input is blank</div>`,'','fmerge')
      +(f.type==='integer'?'<span class="farr" aria-hidden="true"></span>'+node('Round','to a whole number'):'');
  }else{
    left=srcs.map(n=>{const m=/** @type {Obj} */ (map(n)),rk=cell(n),inp=res&&ex&&(res.inputs[n]||[]).find((/** @type {any} */ x)=>String(x.key)===String(ex[K]));
      const c=(f.name===K?D.matched[n]:(D.filled[f.name]||{})[n])||0,miss=/** @type {string[]} */ ([]).concat(T.schema.missingValues||['','—'],R(n)['x-missingValues']||[]);
      // the example's value after some of the steps, by the merge's own mapping code
      const at=(/** @type {Step} */ s)=>W.hdtMapping.mapValue(s.m,inp.rec,{...f,type:s.type},{missing:miss,lookups:res.lookups});
      let steps=stepsOf(m,f,p,false);if(inp&&numeric(f)){const raw=at({...steps[0],type:'string'}).raw;if(typeof raw==='string'&&isNaN(Number(raw)))steps=stepsOf(m,f,p,true)}
      let stop=false;
      const S=steps.map((s,i)=>{let v='';
        if(inp&&!stop){const r=at(s);
          // the first node shows the value as the source gave it
          if(r.blank){stop=true;v=`<span class="mute">${r.issue?esc(r.issue):'no value'}</span>`}else v=val(i?typeof r.v==='number'?Number(r.v.toFixed(Math.max(4,dec(f)))):r.v:r.raw)}
        return`<div class="fs"><span class="farr" aria-hidden="true"></span>${node(s.t,s.d,v)}</div>`}).join('');
      const state=!ex?'':!inp?'not in this row':stop?'gives no value':f.name===K?'':rk==='preferred'?'✓ shown':rk==='deprecated'?'✗ deprecated':'not shown';
      const conv=R(n)['x-convert'];
      return`<li class="flane ${rk==='preferred'?'fwin':''}">${node('Source',`<a href="#source-${esc(encodeURIComponent(n))}">${esc(title(n))}</a><div class="mute">fills ${c} of ${D.rows} rows</div>${conv?'<div class="mute">converted to a feed before the merge</div>':''}`,state&&esc(state),'fsrc')}<div class="fsteps">${S}</div></li>`}).join('');
    const why=claims.find(c=>c.rank==='preferred');
    mid=f.name===K?node('Join','Records with the same key become one row','','fmerge')
      :node('Pick the shown value',rulesHtml(f,p,srcs,title),why?esc(why.why==='single'&&claims.length>1?'other values are deprecated':D.why[why.why]||why.why||''):'','fmerge');
    if(none.length&&srcs.length)note=`<p class="mute">Not given by ${none.map(title).map(esc).join(', ')}.</p>`;
  }
  const users=F.filter(g=>g['x-formula']!=null&&[...String(g['x-formula']).matchAll(/\{([^{}]+)\}/g)].some(x=>x[1].trim()===f.name));
  if(users.length)note+=`<p>Used to compute ${users.map(goTo).join(', ')}.</p>`;
  const i=F.indexOf(f),act=/** @type {any} */ (document.activeElement),keep=act&&host.contains(act)&&act.id;
  host.innerHTML=`<div class="fbar"><label>Column <select id="flowcol">${F.map(g=>`<option value="${esc(g.name)}"${g===f?' selected':''}>${esc(lab(g))}</option>`).join('')}</select></label>
    <button type="button" id="flowprev"${i?'':' disabled'}>Previous</button><button type="button" id="flownext"${i<F.length-1?'':' disabled'}>Next</button>
    ${ex?`<label>Example row <select id="flowrow">${rows.map(r=>`<option value="${esc(r[K])}"${r===ex?' selected':''}>${esc(short(rowText(r)))}</option>`).join('')}</select></label>`:''}
    <a href="#field-${esc(encodeURIComponent(f.name))}">Field mapping</a></div>
   ${f.description?`<p class="desc">${esc(f.description)}</p>`:''}
   ${left||fx!=null?`<div class="flow" role="group" aria-label="${esc('How '+lab(f)+' is made')}"><ul class="flanes" aria-label="${fx!=null?'Inputs':'Sources'}">${left}</ul><div class="fend">${mid}<span class="farr" aria-hidden="true"></span>${out}</div></div>`:`<p class="empty">No source gives ${esc(lab(f))} a value.</p>`}${note}`;
  if(keep){const k=/** @type {any} */ (document.getElementById(keep));if(k)(k.disabled?/** @type {any} */ (document.getElementById('flowcol')):k).focus()}
}
const names=()=>/** @type {string[]} */ ([.../** @type {any} */ (document.getElementById('flowcol')).options].map((/** @type {any} */ o)=>o.value));
host.addEventListener('change',e=>{const t=/** @type {any} */ (e.target);if(t.id==='flowcol')col=t.value;else if(t.id==='flowrow')row=t.value;else return;draw()});
host.addEventListener('click',e=>{const t=/** @type {any} */ (e.target),d=t.id==='flowprev'?-1:t.id==='flownext'?1:0;if(d){const L=names();col=L[L.indexOf(col)+d]||col;draw()}});
// #flow-<name> opens a column's flow (the mapping rows and the table's Data window link here)
function fromHash(/** @type {string} */ hash){const m=/^#flow-(.+)$/.exec(hash);if(!m)return;let n;try{n=decodeURIComponent(m[1])}catch(e){return}col=n;draw();
  const s=document.getElementById('flow');if(!s)return;
  const nav=document.querySelector('nav');s.style.scrollMarginTop=(nav?nav.offsetHeight:0)+8+'px';s.scrollIntoView()}
// the link clicked may have been redrawn away: the focus goes to the column picker
const go=(/** @type {string} */ hash)=>{if(!/^#flow-/.test(hash))return;fromHash(hash);const c=document.getElementById('flowcol');if(c)c.focus({preventScroll:true})};
window.addEventListener('hashchange',()=>go(location.hash));
// Links to a flow are followed here: one to the current hash fires no hashchange, and in a page embedded as a srcdoc frame a
// hash link would leave the frame (there the address stays as it is)
const open=(/** @type {string} */ id)=>{const h='#'+id;if(location.protocol==='about:'||location.hash===h)go(h);else location.hash=h};
document.addEventListener('click',e=>{const t=/** @type {any} */ (e.target),a=t.closest&&t.closest('a[href^="#flow-"]');if(!a||e.defaultPrevented||/** @type {MouseEvent} */ (e).ctrlKey||/** @type {MouseEvent} */ (e).metaKey||/** @type {MouseEvent} */ (e).shiftKey)return;e.preventDefault();open(a.getAttribute('href').slice(1))});

const css=document.createElement('style');css.textContent=`.fbar{display:flex;gap:8px 12px;flex-wrap:wrap;align-items:center;margin:10px 0}.fbar label{max-width:100%}
.fbar select,.fbar button{font:inherit;padding:4px 8px;border:1px solid var(--line);border-radius:6px;background:var(--bg);color:var(--fg);max-width:260px}.fbar button{background:var(--head);cursor:pointer}.fbar button:disabled{color:var(--mute);cursor:default}
.flow{display:flex;align-items:stretch;margin:12px 0}.flanes{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;justify-content:center;gap:10px;min-width:0}
.flane{display:flex;align-items:flex-start;--fl:var(--mute)}.fs{display:flex;align-items:center}.fs:last-child{flex:1}.fs:last-child::after{content:"";flex:1;min-width:26px;border-top:2px solid var(--fl);margin-right:6px}.fwin{--fl:var(--acc)}
.fsteps{display:flex;align-items:center;flex-wrap:wrap;gap:8px 0;min-width:0;flex:1}.fend{display:flex;align-items:center;border-left:2px solid var(--mute);padding-left:26px;position:relative;flex:none}
.fend::before{content:"";position:absolute;left:0;top:50%;width:20px;border-top:2px solid var(--mute)}
.farr{flex:none;width:26px;height:10px;position:relative;color:var(--fl,var(--mute))}.farr::before{content:"";position:absolute;left:2px;right:5px;top:4px;border-top:2px solid}.farr::after{content:"";position:absolute;right:3px;top:0;border:5px solid transparent;border-left-color:currentColor;border-right:0}
.fn{box-sizing:border-box;border:1px solid var(--line);border-radius:8px;padding:6px 10px;background:var(--bg);font-size:13px;max-width:210px;min-width:92px;overflow-wrap:anywhere}.fsrc{background:var(--head);width:170px;flex:none}.fwin .fn{border-color:var(--acc)}
.ft{font-size:11px;color:var(--mute);font-weight:600}.fsrc .ft,.fout .ft{color:var(--fg)}.fv{margin-top:5px;padding-top:4px;border-top:1px dashed var(--line);font-weight:600;font-variant-numeric:tabular-nums}.fv .mute{font-weight:400}
.fmerge{max-width:250px;border-width:2px}.fmerge ol{margin:2px 0;padding-left:18px}.fmerge .fd>div+div{margin-top:4px}.fout{border:2px solid var(--acc)}.fbad{border-color:var(--bad)}
@media (max-width:900px){.flow{flex-direction:column}.flanes{gap:14px}.fs:last-child::after{display:none}.flane,.fs,.fsteps,.fend{flex-direction:column;align-items:stretch;flex-wrap:nowrap}.fsteps{gap:0}.fn,.fsrc,.fmerge{max-width:none;width:auto}
.fend{border-left:0;padding:20px 0 0}.fend::before{left:50%;top:0;width:0;height:18px;border-top:0;border-left:2px solid var(--mute)}.farr{align-self:center;width:10px;height:18px}.farr::before{left:4px;right:auto;top:0;bottom:4px;border-top:0;border-left:2px solid}.farr::after{right:0;top:auto;bottom:0;border:5px solid transparent;border-top-color:currentColor;border-bottom:0}}`;document.head.appendChild(css);
W.hdtFlow=(/** @type {any} */ p)=>{pkg=p;draw()};
W.hdtFlowOpen=open;  // open('flow-<name>'), for a page that embeds this one
draw();fromHash(location.hash);
})();
