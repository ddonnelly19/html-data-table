#!/usr/bin/env node
/// <reference types="node" />
'use strict';
// Data management page for a merged table (merge.js --manage manage.html): one self-contained HTML page with the
// sources (id, priority, trust, staleness, fetch date and how it was fetched, records read and matched), the
// survivorship rules, how each column is made (manage-flow.js), the field mapping (fields × sources, with how many rows each source fills), unmapped source
// fields, value and key problems, conflicts (rows where sources disagree) and deprecated values.
// The table page shows it in its Data window, one tab at a time (manage-window.js); it also works on its own.
//   manage(pkg, result, {tableHref})  ->  HTML string     (result = merge(pkg, ...))

const fs=require('fs'),path=require('path'),M=require('../feed/mapping.js'),ruleText=require('./constraints.js').text;
const RULES=['fresh','priority','recency','majority','completeness','trust'];  // survivorship rules merge.js knows (its RULES)
// JSON and script text that cannot close the <script> element
const BS=String.fromCharCode(92),json=(/** @type {any} */ v)=>JSON.stringify(v).replace(/</g,BS+'u003c'),safe=(/** @type {string} */ t)=>t.replace(/<\/script/gi,BS+'u003c/script');
const esc=(/** @type {any} */ s)=>String(s??'').replace(/[&<>"']/g,c=>(/** @type {Record<string,string>} */ ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}))[c]);
const days=(/** @type {any} */ a,/** @type {any} */ b)=>Math.round((Date.parse(a)-Date.parse(b))/864e5);
const show=(/** @type {any} */ v)=>v==null||v===''?'—':Array.isArray(v)?v.map(x=>x&&typeof x==='object'?x.v??x.name:x).join('; '):typeof v==='object'?JSON.stringify(v):String(v);
/** @type {Record<string,string>} */
const WHY={priority:'source priority',majority:'most sources agree',fresh:'other values are stale',recency:'most recently fetched',
  completeness:'most complete source',trust:'highest trust',order:'tie: first source in the list',agree:'all sources agree',single:'only one source',formula:'computed',union:'combined from every source'};

// Live preview of edits (manage-preview.js): the merge code itself, run in the page on a sample of the records
function preview(/** @type {any} */ result,/** @type {number} */ total,/** @type {{preview?:number,previewBytes?:number}} */ opts){
  const limit=opts.preview??50;if(!limit||!result.inputs)return'';
  const s=sample(result,limit,opts.previewBytes??1e6),read=(/** @type {string} */ f)=>fs.readFileSync(path.join(__dirname,f),'utf8');
  const mod=(/** @type {string} */ name,/** @type {string} */ file)=>`__hdtModule(${json(name)},function(module,exports,require){\n${read(file)}\n});\n`;
  // what merge() read from the feeds, for a package that leaves it to them
  const feeds=Object.fromEntries(result.package.resources.filter((/** @type {any} */ r)=>r.format==='odata').map((/** @type {any} */ r)=>[r.name,{'x-retrieved':r['x-retrieved'],'x-map':r['x-map']}]));
  const schema=result.package.resources.find((/** @type {any} */ r)=>r['x-merge']).schema;
  return safe(`window.HDT_PREVIEW=${json({data:s.data,lookups:result.lookups,rows:s.rows,total,feeds,schema})};
(function(){const M={fs:{},path:{},'./feed-sources.js':{resolveFeeds:pkg=>({pkg,data:{}})}};
const __hdtModule=(name,f)=>{const module={exports:{}};f(module,module.exports,n=>M[n]);M[name]=module.exports};
${mod('../feed/mapping.js','../feed/mapping.js')}M['./constraints.js']=window.hdtRules;${mod('./merge.js','merge.js')}window.hdtMerge=M['./merge.js'].merge;window.hdtSourceFields=M['./merge.js'].sourceFields;window.hdtFormula=M['./merge.js'].parseFormula;window.hdtMapping=M['../feed/mapping.js']})();
${read('manage-preview.js')}`)+'\n';
}

// a mapping in a few words: pointer(s), template or constant, then the steps it applies
function mapText(/** @type {any} */ m){
  if(m==null)return'';if(typeof m==='string')return m;
  const from=m.template?`template ${m.template}`:'const' in m?`const ${JSON.stringify(m.const)}`:[].concat(m.from||[]).join(' | ');
  const steps=[m.match&&`match /${m.match}/`,m.map&&`map (${Object.keys(m.map).length})`,m.lookup&&`lookup ${m.lookup}`,m.case,
    (m.scale!=null||m.offset!=null)&&`×${m.scale??1}${m.offset?` + ${m.offset}`:''}`,m.unit&&`from ${m.unit}`,m.round!=null&&`round ${m.round}`,
    m.missing&&`missing ${JSON.stringify(m.missing)}`].filter(Boolean);
  return from+(steps.length?' · '+steps.join(' · '):'');
}
// how the table shows a field, in a few words, from its x-table flags; '' for the defaults (manage-edit.js uses it in the page)
function displayText(/** @type {any} */ f){const x=f['x-table']||{},num=f.type==='number'||f.type==='integer';
  return[num&&x.id&&'ID',num&&!x.id&&x.group===false&&'no thousands separator',num&&x.money&&`currency ${x.money===1||x.money===true?'$':x.money}`,num&&x.dec!=null&&`${x.dec} decimal${x.dec===1?'':'s'}`,
    num&&!x.id&&x.agg&&`summary ${x.agg}`,num&&!x.id&&x.better&&(x.better==='none'?'no best value':`${x.better}er is better`),x.wide&&'wrapped text',x.dh&&'hidden by default'].filter(Boolean).join(', ')}
const table=(/** @type {any} */ id,/** @type {any} */ head,/** @type {any} */ rows,/** @type {any} */ empty)=>rows.length
  ?`<div class="tw" tabindex="0" role="region" aria-label="${esc(head.join(', '))}"><table id="${id}"><thead><tr>${head.map((/** @type {any} */ h)=>`<th tabindex="0" aria-sort="none">${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((/** @type {any} */ r)=>`<tr${r.id?` id="${esc(r.id)}"`:''}>${r.map((/** @type {any} */ c)=>c&&c.html!=null?`<td${c.cls?` class="${c.cls}"`:''}>${c.html}</td>`:`<td${typeof c==='number'?' class="n"':''}>${esc(show(c))}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`
  :`<p class="empty">${esc(empty)}</p>`;
const h=(/** @type {any} */ s)=>({html:s}),plural=(/** @type {any} */ n,/** @type {any} */ w)=>`${n} ${w}${n===1?'':'s'}`;

// The records the page previews edits on: those of up to `limit` rows (rows that differ or have deprecated values first, then
// rows several sources share), with a few that have no key, kept under about maxBytes. Each source's records are an object
// by their original key, so "@key" mappings give the same result as in the full files.
function sample(/** @type {any} */ result,/** @type {number} */ limit,/** @type {number} */ maxBytes){
  // the join key, not the table's first identifying column, which may be a label (spec idCols)
  const{rows,inputs={}}=result,K=/** @type {any} */ ([]).concat(result.package.resources.find((/** @type {any} */ r)=>r['x-merge']).schema.primaryKey)[0];
  const score=(/** @type {any} */ r)=>(r.dis?4:0)+(Object.values(r.claims||{}).some((/** @type {any} */ C)=>C.some((/** @type {any} */ c)=>c.rank==='deprecated'))?2:0)+((r.src||[]).length>1?1:0);
  const by=/** @type {Map<string,[string,any][]>} */ (new Map()),data=/** @type {Record<string,Record<string,any>>} */ ({});
  let bytes=0,n=0;
  const add=(/** @type {string} */ s,/** @type {any} */ x)=>{data[s][String(x.rec.key)]=x.rec.v;bytes+=JSON.stringify(x.rec.v).length};
  for(const[s,L]of Object.entries(inputs)){data[s]={};let lone=0;
    for(const x of /** @type {any[]} */ (L)){if(x.key==null){if(lone++<3)add(s,x);continue}
      const k=String(x.key);let a=by.get(k);if(!a)by.set(k,a=[]);a.push([s,x])}}
  for(const r of rows.slice().sort((/** @type {any} */ a,/** @type {any} */ b)=>score(b)-score(a))){
    if(n>=limit||(n&&bytes>=maxBytes))break;const a=by.get(String(r[K]));if(!a)continue;for(const[s,x]of a)add(s,x);n++}
  return{data,rows:n};
}

// The package the editor changes. A feed source may leave its mapping to the feed; the editor needs it written out, or
// mapping one field would replace all the others.
function editable(/** @type {any} */ pkg,/** @type {any} */ result){
  const out=JSON.parse(JSON.stringify(pkg));
  for(const r of out.resources){if(r.format!=='odata'||r['x-map']&&r['x-map'].fields)continue;
    const f=result.package.resources.find((/** @type {any} */ x)=>x.name===r.name);if(f&&f['x-map'])r['x-map']={...f['x-map'],...r['x-map']}}
  return out;
}

// the fields of each source for the Map form (manage-fields.js), at most MAX_FIELDS each; no sample values when records are to stay out of the page
const MAX_FIELDS=1000;
function sourceFields(/** @type {any[]} */ src,/** @type {any} */ report,/** @type {boolean} */ samples){
  return Object.fromEntries(src.filter(s=>report.sources[s.name]&&report.sources[s.name].fields).map(s=>{const r=report.sources[s.name];
    return[s.name,{n:r.records,...(r.fields.length>MAX_FIELDS?{more:true}:{}),list:r.fields.slice(0,MAX_FIELDS).map((/** @type {any} */ f)=>{const{sample,...x}=f,t=String(sample);
      return samples&&sample!=null?{...x,sample:t.length>60?t.slice(0,59)+'…':t}:x})}]}))}

function manage(/** @type {any} */ pkg,/** @type {any} */ result,/** @type {{tableHref?:string,maxRows?:number,pkgFile?:string,preview?:number,previewBytes?:number}} */ opts={}){
  const{rows,report}=result,R=new Map(pkg.resources.map((/** @type {any} */ r)=>[r.name,r]));
  const T=pkg.resources.find((/** @type {any} */ r)=>r['x-merge']),X=T['x-merge'],S=X.survivorship||{},F=T.schema.fields;
  const K=/** @type {any} */ ([].concat(T.schema.primaryKey))[0],label=F.find((/** @type {any} */ f)=>f.name!==K&&(f.type||'string')==='string'&&f['x-formula']==null);
  const asOf=result.spec.meta.asOf,src=X.from.map((/** @type {any} */ n)=>R.get(n)),title=(/** @type {any} */ n)=>(R.get(n)||{}).title||n;
  const rowName=(/** @type {any} */ r)=>esc(r[K])+(label&&r[label.name]&&r[label.name]!=='—'?` <span class="mute">${esc(r[label.name])}</span>`:'');
  const fieldTitle=(/** @type {any} */ n)=>{const f=F.find((/** @type {any} */ f)=>f.name===n)||{};return(f['x-table']||{}).l||f.title||n};
  // a merged value as the table shows it: numbers to the field's decimals (x-table.dec, else 2), integers with separators
  const fmt=(/** @type {any} */ n,/** @type {any} */ v)=>{if(typeof v!=='number')return show(v);const f=F.find((/** @type {any} */ x)=>x.name===n)||{};
    return f.type==='integer'||Number.isInteger(v)?((f['x-table']||{}).group===false||(f['x-table']||{}).id?String(v):v.toLocaleString('en-US')):v.toFixed((f['x-table']||{}).dec??2)};

  // links into the table page's Values tab ("#table/…" for a copy of this page inside the table page); plain text without one
  const link=opts.tableHref,isCol=(/** @type {any} */ n)=>((F.find((/** @type {any} */ f)=>f.name===n)||{})['x-table']||{}).column!==false;
  const viewer=(/** @type {Record<string,string>} */ q,/** @type {any} */ text,/** @type {string} */ label='')=>h(link?`<a class="pv" href="${esc(link+(String(link).startsWith('#')?'/':'#')+'provenance='+encodeURIComponent(JSON.stringify(q)))}"${label?` aria-label="${esc(label)}"`:''}>${esc(text)}</a>`:esc(text));

  // values each source gave, and those shown, among the table's columns (as the table's Values tab counts them); shownIn: per field
  const gave=/** @type {Record<string,{n:number,shown:number}>} */ ({}),shownIn=/** @type {Record<string,Record<string,number>>} */ ({});
  for(const r of rows)for(const[k,C]of Object.entries(r.claims||{}))for(const c of C)for(const ref of c.refs||[]){const s=ref.source,on=c.rank==='preferred';
    if(on){const x=shownIn[k]=shownIn[k]||{};x[s]=(x[s]||0)+1}
    if(isCol(k)){const g=gave[s]=gave[s]||{n:0,shown:0};g.n++;if(on)g.shown++}}

  // sources
  const stale=(/** @type {any} */ s)=>{const a=s['x-staleDays']??S.maxAgeDays;return a!=null&&days(asOf,s['x-retrieved'])>a};
  const srcRows=src.map((/** @type {any} */ s)=>{const r=report.sources[s.name]||{},f=s['x-fetch'],link=s.sources&&s.sources[0]&&s.sources[0].path;
    const probs=Object.values(r.issues||{}).reduce((a,x)=>a+x.count,0);
    return Object.assign([{html:`<b>${esc(s.name)}</b>`,cls:'nw'},h(link&&/^https?:/.test(link)?`<a href="${esc(link)}" target="_blank" rel="noopener">${esc(s.title||s.name)}</a>`:esc(s.title||s.name)),
      ...[['x-priority',s['x-priority']],['x-trust',s['x-trust']],['x-staleDays',s['x-staleDays']??S.maxAgeDays]].map(([p,v])=>({html:`<span class="ev" data-src="${esc(s.name)}" data-p="${p}">${esc(v??'—')}</span>`,cls:typeof v==='number'?'n':''})),{html:esc(s['x-retrieved']),cls:'nw'},{html:`${days(asOf,s['x-retrieved'])}${stale(s)?' <span class="tag bad">stale</span>':''}`,cls:'n'},
      h(f?esc([f.agent&&[f.agent.name,f.agent.version].filter(Boolean).join(' '),f.method].filter(Boolean).join(' · '))+(f.startedAt?`<div class="mute">${esc(f.startedAt)}${f.endedAt?' → '+esc(f.endedAt):''}</div>`:'')+(f.note?`<div class="mute">${esc(f.note)}</div>`:''):'<span class="mute">not recorded</span>'),
      r.records??0,{html:r.matched?viewer({src:s.name},r.matched,`${r.matched} matched: their values in the table`).html:'0',cls:'n'},
      ...((/** @type {{n:number,shown:number}} */ g)=>[{html:g.n?viewer({src:s.name},g.n,`${g.n} values from ${title(s.name)}`).html:'0',cls:'n'},
        {html:g.shown?viewer({src:s.name,kind:'shown'},g.shown,`${g.shown} shown values from ${title(s.name)}`).html+` <span class="mute">${Math.round(100*g.shown/g.n)}%</span>`:'0',cls:'n'}])(gave[s.name]||{n:0,shown:0}),
      {html:r.unmatchedCount?`<span class="warn">${r.unmatchedCount}</span>`:'0',cls:'n'},{html:r.duplicates?`<span class="warn">${r.duplicates.length}</span>`:'0',cls:'n'},
      {html:(r.unmapped||[]).length?`<a href="#unmapped">${r.unmapped.length}</a>`:'0',cls:'n'},{html:probs?`<a href="#problems" class="warn">${probs}</a>`:'0',cls:'n'}],{id:'source-'+s.name})});

  // rules
  const survText=(/** @type {any} */ r)=>[r.rules&&'rules: '+r.rules.join(' → '),r.priority&&'priority: '+Object.entries(r.priority).map(([k,v])=>k+' '+v).join(', '),
    r.trust&&'trust: '+Object.entries(r.trust).map(([k,v])=>k+' '+v).join(', '),r.decay&&`decay: half-life ${r.decay.halfLifeDays} d${r.decay.min!=null?', min '+r.decay.min:''}`,
    r.maxAgeDays!=null&&`stale after ${r.maxAgeDays} d`,r.tolerance!=null&&'tolerance '+r.tolerance,r.compare&&'compare '+r.compare,r.flag===false&&'never flagged'].filter(Boolean).join(' · ');
  const rl=(/** @type {string} */ rf,/** @type {string} */ t)=>h(`<span class="rl" data-rf="${esc(rf)}">${esc(t)}</span>`);  // marked for Edit settings (manage-edit.js)
  const ruleRows=[['Whole table',rl('',survText({...S,rules:S.rules||['fresh','priority','recency']})||'—')]];
  for(const[k,r]of Object.entries(S.fields||{}))ruleRows.push(Object.assign([h(`<a href="#field-${encodeURIComponent(k)}">${esc(fieldTitle(k))}</a>`),rl(k,survText(r)||'—')],{id:'rule-'+k}));
  if(S.classes)for(const[v,c]of Object.entries(S.classes.values||{})){ruleRows.push([`${fieldTitle(S.classes.field)} = ${v}`,survText(c)||'—']);
    for(const[k,r]of Object.entries(c.fields||{}))ruleRows.push([`${fieldTitle(S.classes.field)} = ${v}: ${fieldTitle(k)}`,survText(r)||'—'])}

  // field mapping, with how many rows each source fills (from the statements)
  const filled=/** @type {Record<string,any>} */ ({});for(const r of rows)for(const[k,C]of Object.entries(r.claims||{}))for(const c of C)for(const ref of c.refs||[]){const x=filled[k]=filled[k]||{};x[ref.source]=(x[ref.source]||0)+1}
  const mapRows=F.map((/** @type {any} */ f)=>{const n=f.name,fx=f['x-formula'];
    const x=f['x-table']||{},lab=x.l||f.title||n,col=x.column===false?'not a column':'';
    const own=(S.fields||{})[n],first=h(`<b>${esc(lab)}</b><div class="mute">${esc(n)}${col?' · '+col:''}</div><div><a href="#flow-${encodeURIComponent(n)}" aria-label="${esc('Flow of '+lab)}">Flow</a> · <a href="#${own?'rule-'+encodeURIComponent(n):'rules'}">${own?'Its rules':'Table rules'}</a>${link&&n!==K&&isCol(n)?' · '+viewer({col:n},'Values',`Values of ${lab} in the table`).html:''}</div>`);
    return Object.assign([first,h(`<div class="fy" data-f="${esc(n)}">${esc([f.type||'string',f.unit,displayText(f)].filter(Boolean).join(' · '))}${ruleText(f)?`<div class="mute">${esc(ruleText(f))}</div>`:''}</div>`),
      h(`<div class="tg" data-f="${esc(n)}">${(x.tags||[]).map((/** @type {any} */ t)=>`<span class="tag">${esc(t)}</span>`).join(' ')}</div>`),
      ...src.map((/** @type {any} */ s)=>{const M=s['x-map']||{},m=n===K?M.key:(M.fields||{})[n];if(fx!=null)return h('<span class="mute">—</span>');
        const at=`class="mc" data-src="${esc(s.name)}" data-f="${esc(n)}"`;
        if(m==null)return h(`<div ${at}><span class="mute">not mapped</span></div>`);const c=n===K?(report.sources[s.name]||{}).matched:(filled[n]||{})[s.name]||0;
        const filledText=`${c} of ${rows.length} rows`;
        return h(`<div ${at}><code>${esc(mapText(m))}</code><div class="mute">${c&&n!==K&&isCol(n)?viewer({col:n,src:s.name},filledText,`${filledText}: ${lab} from ${title(s.name)} in the table`).html:filledText}${c&&n!==K&&isCol(n)?', '+(((shownIn[n]||{})[s.name])?viewer({col:n,src:s.name,kind:'shown'},shownIn[n][s.name]+' shown',`${shownIn[n][s.name]} shown ${lab} values from ${title(s.name)}`).html:'none shown'):''}</div></div>`)}),
      fx!=null?h(`<code>= ${esc(fx)}</code>`):''],{id:'field-'+n})});

  // unmapped fields and problems
  const unRows=src.flatMap((/** @type {any} */ s)=>((report.sources[s.name]||{}).unmapped||[]).map((/** @type {any} */ u)=>[s.name,h(`<code class="um" data-src="${esc(s.name)}" data-u="${esc(u.field)}">${esc(u.field)}</code>`),u.count,u.sample]));
  // a value that breaks a rule comes with its row, which opens that value in the table's Values tab
  const samples=(/** @type {any} */ x,/** @type {string} */ src='')=>x.keys?h(x.samples.map((/** @type {any} */ v,/** @type {number} */ i)=>{const key=String(x.keys[i]);
    return(isCol(x.field)&&x.field!==K&&v!=='—'?viewer({col:x.field,...(src?{src}:{}),q:key},key,`${key}: ${fieldTitle(x.field)} in the table`).html:esc(key))+' '+esc(typeof v==='string'?v:fmt(x.field,v))}).join(', ')):x.samples.map(show).join(', ');
  const probRows=src.flatMap((/** @type {any} */ s)=>{const r=report.sources[s.name]||{};return[
    ...Object.entries(r.issues||{}).map(([k,x])=>[s.name,k,x.count,samples(x,s.name)]),
    ...(r.unmatchedCount?[[s.name,'record without a key',r.unmatchedCount,(r.unmatched||[]).map(show).join(', ')]]:[]),
    ...(r.duplicates?[[s.name,'duplicate key (later records skipped)',r.duplicates.length,r.duplicates.slice(0,10).map(show).join(', ')]]:[])]}).concat(Object.entries(report.issues||{}).map(([k,x])=>['merged table',k,x.count,samples(x)]));

  // conflicts and deprecated values, from the statements
  const conflicts=[],deprecated=[];
  for(const r of rows)for(const[k,C]of Object.entries(r.claims||{})){
    const live=C.filter((/** @type {any} */ c)=>c.rank!=='deprecated'),win=live.find((/** @type {any} */ c)=>c.rank==='preferred');
    if(live.length>1&&!live.some((/** @type {any} */ c)=>c.why==='union'))conflicts.push(Object.assign([h(rowName(r)),fieldTitle(k),h(live.map((/** @type {any} */ c)=>`${c.rank==='preferred'?'✓ ':''}${esc(fmt(k,c.value))} <span class="mute">(${c.refs.map((/** @type {any} */ x)=>esc(title(x.source))).join(', ')})</span>`).join('<br>')),win?(WHY[win.why]||win.why||'')+(win.refs[0]&&!['agree','single','formula'].includes(win.why)?' → '+title(win.refs[0].source):''):''],{field:k}));
    for(const c of C)if(c.rank==='deprecated')for(const x of c.refs)deprecated.push([isCol(k)?viewer({col:k,src:x.source,kind:'deprecated',q:String(r[K])},String(r[K])+(label&&r[label.name]&&r[label.name]!=='—'?' '+r[label.name]:'')):h(rowName(r)),fieldTitle(k),title(x.source),h(`<s>${esc(fmt(k,c.value))}</s>`),x.original,c.reason])}
  // With a table page, its Values tab lists the conflicting values, so this page has the counts and links. Fields that are
  // not columns there (x-table.column false), and a page with no table, keep the list here.
  const count=/** @type {Record<string,number>} */ ({});for(const c of conflicts)count[c.field]=(count[c.field]||0)+1;
  const byField=Object.entries(count).sort((a,b)=>b[1]-a[1]).map(([k,n])=>[fieldTitle(k),link&&isCol(k)?viewer({col:k,kind:'differ'},n):n,`${Math.round(n/rows.length*1000)/10}%`]);
  const listed=link?conflicts.filter(c=>!isCol(c.field)):conflicts;
  const MAX=opts.maxRows||1000,cap=(/** @type {any} */ a)=>a.length>MAX?a.slice(0,MAX):a,more=(/** @type {any} */ a)=>a.length>MAX?`<p class="mute">Showing the first ${MAX} of ${a.length}.</p>`:'';

  const sections=[
    ['sources','Sources',`${src.length} sources, as of ${esc(asOf)}. Lower priority wins; stale means older than its limit before the as-of date.`,
      table('t-sources',['Id','Title','Priority','Trust','Stale after (days)','Retrieved','Age (days)','Fetched by','Records','Matched','Values given','Shown','Without key','Duplicate keys','Unmapped fields','Value problems'],srcRows,'No sources.')],
    ['flow','Column flow','How a column is made: where each source’s value is read, what changes it on the way, and how the shown value is picked.','<div id="flowbox"></div>'],
    ['rules','Survivorship rules','Most specific wins: whole table, class, field, field within the class.',table('t-rules',['Applies to','Rules'],ruleRows,'')],
    ['mapping','Field mapping','Each field of the merged table and where every source takes it from, with how many rows it fills.',
      table('t-mapping',['Field','Type · unit · display · value rules','Tags',...src.map((/** @type {any} */ s)=>s.title||s.name),'Formula'],mapRows,'')],
    ['unmapped','Unmapped source fields','Source fields that no mapping reads (leave them out with x-map.ignore).',table('t-unmapped',['Source','Field','Records','Sample'],unRows,'Every source field is mapped or ignored.')],
    ['problems','Value and key problems','Values that could not be read, values missing from a map or lookup, values that break a rule of their field (they are still used), and records that could not be joined.',table('t-problems',['Source','Problem','Count','Samples'],probRows,'No problems.')],
    ['conflicts','Conflicts',`${plural(conflicts.length,'value')} where sources disagree, in ${plural(new Set(conflicts.map(c=>c[0].html)).size,'row')}.`,
      (link&&conflicts.length>listed.length?`<p>${viewer({kind:'differ'},'See the conflicting values in the table').html}: each value, every source's version and why the shown one won.</p>`:'')+table('t-byfield',['Field','Rows','Share of rows'],byField,'No conflicts.')+(listed.length?table('t-conflicts',['Row','Field','Values (✓ shown)','Why the shown value won'],cap(listed),'')+more(listed):'')],
    ['deprecated','Deprecated values','Values marked known-wrong in x-merge.deprecated: kept, never shown.',table('t-deprecated',['Row','Field','Source','Value','As given','Reason'],cap(deprecated),'No deprecated values.')+more(deprecated)],
  ];
  // the tab of the table's Data window each section is in (manage-window.js)
  const TAB=/** @type {Record<string,string>} */ ({sources:'sources',rules:'sources',flow:'columns',mapping:'columns',unmapped:'columns',problems:'problems',conflicts:'problems',deprecated:'problems'});
  const name=T.title||pkg.title||T.name;
  return`<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(name)}: data management</title>
<style>
:root{--bg:#fff;--fg:#1d2125;--mute:#6b7280;--line:#e5e7eb;--acc:#1864ab;--head:#f8f9fa;--warn:#c2410c;--bad:#c92a2a}
@media (prefers-color-scheme:dark){:root{--bg:#16181c;--fg:#e6e8eb;--mute:#9aa1ab;--line:#2c3038;--acc:#4dabf7;--head:#1e2127;--warn:#fd7e14;--bad:#ff6b6b}}
body{margin:0;background:var(--bg);color:var(--fg);font:14px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
header{padding:18px 24px 8px;overflow-wrap:anywhere}h1{font-size:20px;margin:0 0 4px}h2{font-size:16px;margin:28px 0 4px}
nav{position:sticky;top:0;background:var(--bg);border-bottom:1px solid var(--line);padding:8px 24px;display:flex;gap:14px;flex-wrap:wrap;align-items:center;z-index:2}
nav a{color:var(--acc);text-decoration:none}nav input{margin-left:auto;padding:5px 8px;border:1px solid var(--line);border-radius:6px;background:var(--bg);color:var(--fg);min-width:200px}
main{padding:0 24px 40px}@media (max-width:600px){header,main,nav{padding-left:12px;padding-right:12px}nav input{margin-left:0;min-width:0;width:100%}}.sum{display:flex;gap:28px;flex-wrap:wrap;margin:8px 0}.sum b{display:block;font-size:20px}
.tw{overflow:auto;max-height:75vh;margin:8px 0;border:1px solid var(--line);border-radius:6px}.tw:focus-visible{outline:2px solid var(--acc)}
table{border-collapse:collapse;width:100%;font-size:13px}th,td{padding:5px 10px;border-bottom:1px solid var(--line);text-align:left;vertical-align:top}
th{background:var(--head);position:sticky;top:0;cursor:pointer;user-select:none;white-space:nowrap}th:hover,th:focus-visible{color:var(--acc)}th:focus-visible{outline:2px solid var(--acc);outline-offset:-2px}
td.nw{white-space:nowrap}td.n{text-align:right;font-variant-numeric:tabular-nums}code{font-size:12px;word-break:break-word}a{color:var(--acc)}
.mute,.empty{color:var(--mute)}.warn{color:var(--warn);font-weight:600}.tag{font-size:11px;padding:0 6px;border-radius:10px;border:1px solid currentColor}.bad{color:var(--bad)}
p.desc{color:var(--mute);margin:0}#t-sources td:nth-child(8){min-width:190px}
tr{scroll-margin-top:90px}tr:target td,tr.target td{background:var(--head);box-shadow:inset 0 2px var(--acc),inset 0 -2px var(--acc)}
</style></head><body>
<header><h1>${esc(name)}: data management</h1><div class="mute">${opts.tableHref?`<a href="${esc(opts.tableHref)}">Open the table</a> · `:''}Built from <code>${esc(pkg.name||'datapackage.json')}</code> as of ${esc(asOf)}</div>
<div class="sum"><div><b>${rows.length}</b>rows</div><div><b>${src.length}</b>sources</div><div><b>${F.length}</b>fields</div><div><b>${conflicts.length}</b>conflicting values</div><div><b>${report.deprecated}</b>deprecated values</div><div><b>${unRows.length}</b>unmapped source fields</div><div><b>${probRows.reduce((/** @type {any} */ a,/** @type {any} */ r)=>a+r[2],0)}</b>value and key problems</div></div></header>
<nav>${sections.map(([id,t])=>`<a href="#${id}" data-tab="${TAB[id]}">${t}</a>`).join('')}<input id="q" type="search" placeholder="Filter every table…" aria-label="Filter every table"></nav>
<main>${sections.map(([id,t,d,body])=>`<section id="${id}" data-tab="${TAB[id]}"><h2>${t}</h2><p class="desc">${d}</p>${body}</section>`).join('')}</main>
<script>
// click a header to sort (again to reverse); the box filters every table
document.querySelectorAll('th').forEach(th=>th.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();th.click()}}));
document.querySelectorAll('th').forEach(th=>th.addEventListener('click',()=>{const t=th.closest('table'),i=[...th.parentNode.children].indexOf(th),b=t.tBodies[0];
  const dir=th.dataset.dir==='1'?-1:1;th.parentNode.querySelectorAll('th').forEach(x=>{delete x.dataset.dir;x.setAttribute('aria-sort','none')});th.dataset.dir=dir===1?'1':'-1';th.setAttribute('aria-sort',dir===1?'ascending':'descending');
  const val=tr=>{const s=tr.children[i].innerText.trim(),n=parseFloat(s.replace(/,/g,''));return /^-?[\\d,.]+%?$/.test(s)&&!isNaN(n)?n:s.toLowerCase()};
  [...b.rows].sort((x,y)=>{const a=val(x),c=val(y);return(a<c?-1:a>c?1:0)*dir}).forEach(tr=>b.appendChild(tr))}));
document.getElementById('q').addEventListener('input',e=>{const q=e.target.value.toLowerCase();document.querySelectorAll('tbody tr').forEach(tr=>{tr.hidden=!!q&&!tr.innerText.toLowerCase().includes(q)})});
</script>
<script>
// Edit settings (manage-edit.js): the package as built, the units and rules it accepts
window.HDT_EDIT=${json({pkg:editable(pkg,result),units:[...Object.keys(M.UNITS),...Object.keys(M.ALIAS||{})],rules:RULES,file:opts.pkgFile||'datapackage.json',fields:sourceFields(src,report,opts.preview!==0)})};
window.HDT_FLOW=${json({filled,matched:Object.fromEntries(src.map((/** @type {any} */ s)=>[s.name,(report.sources[s.name]||{}).matched||0])),rows:rows.length,why:WHY,sym:Object.fromEntries([...Object.keys(M.UNITS),...Object.keys(M.ALIAS)].map(u=>[u,M.symbol(u)]))})};
window.mapText=${safe(mapText.toString())};window.displayText=${safe(displayText.toString())};
window.hdtRules=(function(){const module={exports:{}};
${safe(fs.readFileSync(path.join(__dirname,'constraints.js'),'utf8'))}
return module.exports})();
${preview(result,rows.length,opts)}${safe(fs.readFileSync(path.join(__dirname,'manage-flow.js'),'utf8'))}
${safe(fs.readFileSync(path.join(__dirname,'manage-fields.js'),'utf8'))}
${safe(fs.readFileSync(path.join(__dirname,'manage-edit.js'),'utf8'))}
${safe(fs.readFileSync(path.join(__dirname,'manage-window.js'),'utf8'))}
</script></body></html>
`;
}
module.exports={manage,mapText};
