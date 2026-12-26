// Data management page: live preview of edits (#183). manage.js puts this script in the page after the merge code
// (window.hdtMerge) and window.HDT_PREVIEW ({data: sample records by source, lookups, rows: sampled rows, total}).
// manage-edit.js calls window.hdtPreview(edited, asBuilt, show) after each change; both packages are merged on the same
// sample, and what differs is listed.
(function(){
'use strict';
const W=/** @type {any} */ (window),P=W.HDT_PREVIEW;if(!P||!W.hdtMerge)return;
const MAX=100;
const esc=(/** @type {any} */ s)=>String(s??'').replace(/[&<>"']/g,c=>(/** @type {Record<string,string>} */ ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}))[c]);
const clone=(/** @type {any} */ o)=>JSON.parse(JSON.stringify(o));
const show=(/** @type {any} */ v)=>v==null||v===''||v==='—'||(Array.isArray(v)&&!v.length)?'—':Array.isArray(v)?v.map(x=>x&&typeof x==='object'?x.v??x.name:x).join('; '):String(v);

/** The package as the page can merge it: sources and lookups take their records from the sample, not from files. */
function run(/** @type {any} */ pkg){
  const p=clone(pkg),data=clone(P.data);
  for(const r of p.resources){
    if(r['x-merge']){if(!(r.schema.fields||[]).length)r.schema=clone(P.schema);continue}
    const f=r.format==='odata'&&P.feeds[r.name];if(!f)continue;
    if(r['x-retrieved']==null)r['x-retrieved']=f['x-retrieved'];
    const M=r['x-map']=r['x-map']||{},F=f['x-map']||{};
    if(M.key==null)M.key=F.key;
    if(M.fields==null)M.fields=clone(F.fields||{});
    // a unit the feed declares, for a mapping of the same property that names none
    else for(const[k,m]of Object.entries(M.fields)){const u=F.fields&&F.fields[k];if(u&&u.unit&&(typeof m==='string'?m:!(/** @type {any} */ (m)).unit&&(/** @type {any} */ (m)).from)===u.from)M.fields[k]={...(typeof m==='string'?{from:m}:/** @type {any} */ (m)),unit:u.unit}}}
  for(const r of p.resources){
    if(r['x-lookup']){data[r.name]=clone(P.lookups[r.name]||{});r['x-lookup']={};r.path='preview'}
    else if(data[r.name]){r.path='preview';delete r.data;delete r['x-records']}
    else if(!r['x-merge'])throw new Error(`No sample of ${r.title||r.name} is kept in this browser: remove the source and add it again to preview it.`)}
  return W.hdtMerge(p,{data});
}
function compare(/** @type {any} */ a,/** @type {any} */ b,/** @type {any} */ pkg){
  const T=pkg.resources.find((/** @type {any} */ r)=>r['x-merge']),K=/** @type {string} */ ([].concat(T.schema.primaryKey)[0]);
  const title=(/** @type {string} */ n)=>{const f=T.schema.fields.find((/** @type {any} */ x)=>x.name===n)||{};return (f['x-table']||{}).l||f.title||n};
  const by=(/** @type {any} */ r)=>new Map(r.rows.map((/** @type {any} */ x)=>[String(x[K]),x])),A=by(a),B=by(b);
  // numbers as the table shows them, so a change no one would see is not listed
  const dec=new Map(b.spec.cols.map((/** @type {any} */ c)=>[c.k,c.int?0:c.dec??2]));
  const text=(/** @type {string} */ n,/** @type {any} */ v)=>typeof v==='number'?String(Number(v.toFixed(/** @type {number} */ (dec.get(n)??2)))):show(v);
  const cells=/** @type {string[][]} */ ([]),added=[...B.keys()].filter(k=>!A.has(k)),gone=[...A.keys()].filter(k=>!B.has(k));
  const names=[...new Set([...a.spec.cols,...b.spec.cols].map((/** @type {any} */ c)=>c.k))].filter(n=>n!=='src'&&n!==K);
  for(const[k,y]of B){const x=A.get(k);if(!x)continue;
    for(const n of names){const was=text(n,x[n]),now=text(n,y[n]);if(was!==now)cells.push([k,title(n),was,now])}}
  const sum=(/** @type {any} */ r)=>({
    disagreements:Object.values(r.report.disagreements).reduce((/** @type {number} */ s,/** @type {any} */ n)=>s+n,0),
    problems:[...Object.values(r.report.sources),r.report].reduce((/** @type {number} */ s,/** @type {any} */ x)=>s+Object.values(x.issues).reduce((/** @type {number} */ t,/** @type {any} */ i)=>t+i.count,0),0),
    unmatched:Object.values(r.report.sources).reduce((/** @type {number} */ s,/** @type {any} */ x)=>s+x.unmatchedCount,0)});
  const issues=[...Object.values(b.report.sources),{title:'Merged table',issues:b.report.issues}].flatMap((/** @type {any} */ s)=>Object.entries(s.issues).map(([k,i])=>`${s.title}: ${k} (${/** @type {any} */ (i).count}×)`));
  return{cells,added,gone,was:sum(a),now:sum(b),rows:[a.rows.length,b.rows.length],issues};
}

const box=document.createElement('section');box.id='preview';box.setAttribute('aria-labelledby','preview-t');box.hidden=true;
let base=/** @type {any} */ (null),last=/** @type {any} */ (null);
W.hdtPreview=(/** @type {any} */ pkg,/** @type {any} */ orig,/** @type {boolean} */ visible)=>{
  // manage-edit.js, later in the page, makes the changes box this goes after
  if(!box.isConnected){const after=document.getElementById('editor')||document.getElementById('changes');if(!after)return;after.after(box)}
  box.hidden=!visible;if(!visible)return;
  const head=`<h2 id="preview-t">Preview</h2><p class="desc">What your changes do to ${P.rows} of ${P.total} rows, merged here in the page.${P.rows<P.total?' Rows that differ between sources come first; the full result comes from running <code>merge.js</code>.':''}</p>`;
  try{
    base=base||run(orig);const r=compare(base,run(pkg),pkg);last=r;
    const n=(/** @type {string} */ label,/** @type {number} */ a,/** @type {number} */ b)=>`<li>${label}: ${a===b?a:`${a} → <b>${b}</b>`}</li>`;
    const list=(/** @type {string} */ label,/** @type {string[]} */ L)=>L.length?`<p>${label}: ${esc(L.slice(0,20).join(', '))}${L.length>20?` and ${L.length-20} more`:''}</p>`:'';
    box.innerHTML=head+`<div role="status"><ul class="pvsum">${n('Rows',r.rows[0],r.rows[1])}<li>Values changed: <b>${r.cells.length}</b></li>${n('Disagreements',r.was.disagreements,r.now.disagreements)}${n('Value and key problems',r.was.problems,r.now.problems)}${n('Records without a key',r.was.unmatched,r.now.unmatched)}</ul></div>`+
      list('Rows added',r.added)+list('Rows removed',r.gone)+
      (r.cells.length?`<div class="tw" tabindex="0" role="region" aria-label="Changed values"><table id="t-preview"><thead><tr><th>Row</th><th>Field</th><th>Now</th><th>With your changes</th></tr></thead><tbody>${r.cells.slice(0,MAX).map(c=>`<tr>${c.map(v=>`<td>${esc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>${r.cells.length>MAX?`<p class="mute">First ${MAX} of ${r.cells.length}.</p>`:''}`:'')+
      (r.issues.length?`<details><summary>Problems with your changes (${r.issues.length})</summary><ul>${r.issues.map((/** @type {string} */ i)=>`<li>${esc(i)}</li>`).join('')}</ul></details>`:'');
  }catch(e){last=null;box.innerHTML=head+`<p class="err" role="alert">${esc(/** @type {Error} */ (e).message).replace(/\n/g,'<br>')}</p>`}
};
const css=document.createElement('style');css.textContent='#preview{margin:16px 0;padding:4px 14px 10px;border:1px solid var(--line);border-radius:8px}#preview h2{margin-top:8px}.pvsum{display:flex;gap:4px 24px;flex-wrap:wrap;list-style:none;padding:0;margin:8px 0}';document.head.appendChild(css);
W.hdtPreviewRun=run;  // for the column flow's example row (manage-flow.js)
W.hdtPreviewResult=()=>last;  // for the self-test
// the keys of the sampled rows, so a new source's sample can be picked to overlap them
W.hdtPreviewKeys=()=>{if(!base||!W.HDT_EDIT)return[];const T=W.HDT_EDIT.pkg.resources.find((/** @type {any} */ r)=>r['x-merge']),K=/** @type {string} */ ([].concat(T.schema.primaryKey)[0]);return base.rows.map((/** @type {any} */ r)=>r[K])};
})();
