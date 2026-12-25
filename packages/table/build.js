#!/usr/bin/env node
/// <reference types="node" />
// Fill template.html with a spec and data.  node build.js spec.json data.json out.html   (node build.js --init data.json > spec.json drafts the spec)
//   node build.js --feed <dir|Set.json> [--view view.json] out.html   builds from a feed (the source contract: a crawler's OData feed,
//   or the one merge.js --odata writes), with an optional view for title, notes, config and column flags (from-feed.js).
// spec.json: {title, subtitle, notes (HTML), links: [{href, text, tip, newTab}] (buttons beside the title), config: {key, idCols, fileName, presets (deprecated: read as tags), tags: {name: {tip, color}}, status: {col, colors: [[regex, color]]}, freeze, compareMax, rowNoun},
//             cols: [...], meta: {asOf, sources: {name: date}}}   data.json: list of row objects.
// Both are checked first (validate.js); problems are listed and the build stops. merge.js makes both from several sources.
const fs=require('fs'),path=require('path');
const die=(/** @type {any} */ msg)=>{console.error(msg);process.exit(1)};
const esc=(/** @type {any} */ s)=>String(s).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
// JSON for use inside <script>: no "<" survives, so no value can close or reopen the script element.
const BS=String.fromCharCode(92); // backslash
const json=(/** @type {any} */ v)=>JSON.stringify(v).replace(/</g,BS+'u003c');

// A table with config.source loads its rows when the page opens: a small script (the shared mapping module plus loader.js)
// fetches the URL, maps the records to rows and sets window.__HDT_ROWS and __HDT_META; then the page script, held back as text, is started.
// The rows built into the page stay as the snapshot shown when the fetch fails.
// scripts (build option, --script on the command line): page code that runs first, in its own <script>; it registers the functions that
// config.source.transform names, as window.HDT_TRANSFORM.name = (data, {url, file}) => records.
function withLoader(/** @type {any} */ s,/** @type {any} */ cfg,/** @type {string[]} */ scripts=[]){
  const head='<script>\n// Generic data table template.';
  if(!s.includes(head))die('template: the page script was not found');
  const mapping=fs.readFileSync(path.join(__dirname,'..','feed','mapping.js'),'utf8'),loader=fs.readFileSync(path.join(__dirname,'loader.js'),'utf8');
  const safe=(/** @type {any} */ t)=>t.replace(/<\/script/gi,BS+'u003c/script');
  const own=scripts.map(t=>'<script>\nwindow.HDT_TRANSFORM=window.HDT_TRANSFORM||{};\n'+safe(t)+'\n</script>\n').join('');
  return s.replace(head,()=>own+'<script>\nwindow.__HDT_CFG='+json(cfg)+';\n'+safe(mapping)+'\n'+safe(loader)+'\n</script>\n<script type="text/hdt-main" id="hdt-main">\n// Generic data table template.');
}
// Rows are embedded column by column, so each key is written once: {n: rows, k: [keys], c: [one entry per key]}. An entry is
// the list of values, {d: [distinct strings], i: [index per row]} for a text column with few distinct values, or
// {s: {rowIndex: value}} for a key that only some rows have. The page turns it back into row objects (template.html).
// The 5,000-row orders page drops from 2.3 MB to 1.0 MB.
/** @param {any[]} rows */
function columnar(rows){
  const keys=/** @type {string[]} */ ([]),seen=new Set();
  for(const r of rows)for(const k of Object.keys(r))if(!seen.has(k)){seen.add(k);keys.push(k)}
  const c=keys.map(k=>{
    if(!rows.every(r=>Object.prototype.hasOwnProperty.call(r,k))){const s=/** @type {Record<number,any>} */ ({});rows.forEach((r,i)=>{if(Object.prototype.hasOwnProperty.call(r,k))s[i]=r[k]});return{s}}
    const v=rows.map(r=>r[k]);
    if(v.every(x=>typeof x==='string')){const d=[...new Set(v)];if(d.length*4<=v.length){const ix=new Map(d.map((x,i)=>[x,i]));return{d,i:v.map(x=>ix.get(x))}}}
    return v});
  return{n:rows.length,k:keys,c};
}
// manage (build option): the data management page (packages/multisource/manage.js) as HTML, kept inside this page for its Data window, so
// one file holds both. A link to #manage opens the window; one is added when the spec has none.
function build(/** @type {any} */ spec,/** @type {any} */ rows,tpl=path.join(__dirname,'template.html'),/** @type {{scripts?:string[],manage?:string}} */ opts={}){
  const v=require('./validate.js').validate(spec,rows);
  const src=spec.config&&spec.config.source;
  if(src&&src.transform&&!(opts.scripts||[]).some(t=>t.includes(src.transform)))console.warn(`warning: config.source.transform "${src.transform}" is not in any --script; the page will fall back to its saved rows`);
  if(opts.scripts&&opts.scripts.length&&!src)console.warn('warning: scripts are only added to a page with config.source');
  for(const w of v.warnings)console.warn('warning: '+w);
  if(v.errors.length)die('The spec or data has '+v.errors.length+' problem'+(v.errors.length>1?'s':'')+':\n  '+v.errors.join('\n  '));
  const ids=spec.config.idCols;
  const keys=rows.map((/** @type {any} */ r)=>JSON.stringify(ids.map((/** @type {any} */ k)=>String(r[k]))));
  if(new Set(keys).size!==keys.length)die('idCols do not make rows unique; add a column to config.idCols');
  // the page joins the idCols values with "|" for its row key: values that contain "|" can make two different rows share a key
  if(!spec.config.keyCol&&new Set(rows.map((/** @type {any} */ r)=>ids.map((/** @type {any} */ k)=>r[k]).join('|'))).size!==rows.length)die('idCols values joined with "|" repeat (a value contains "|"); set config.keyCol to a unique field');
  const meta=spec.meta||{asOf:'',sources:{}},sources=Object.entries(meta.sources||{});
  for(const r of rows){ // per-row Last Checked from source fetch dates, unless the data already has it
    if('chk' in r)continue;
    const ds=(r.src||[]).flatMap((/** @type {any} */ x)=>sources.filter(([n])=>x.n.startsWith(n)).map(([,d])=>d));
    r.chk=ds.sort().pop()||'—';
  }
  let cols=spec.cols;
  if(sources.length&&!cols.some((/** @type {any} */ c)=>c.k==='chk')){
    let at=cols.findIndex((/** @type {any} */ c)=>c.src);if(at<0)at=cols.length;
    cols=[...cols.slice(0,at),{k:'chk',l:'Last Checked',date:1,dh:1},...cols.slice(at)];
  }
  // Footer: the builder version and when the page was built (local time with its zone; the <time> element holds UTC).
  // SOURCE_DATE_EPOCH (seconds) fixes the time for a reproducible build.
  const at=process.env.SOURCE_DATE_EPOCH?new Date(+process.env.SOURCE_DATE_EPOCH*1000):new Date();
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false,timeZoneName:'short'}).formatToParts(at).map(p=>[p.type,p.value]));
  const when=`${parts.year}-${parts.month}-${parts.day} ${parts.hour==='24'?'00':parts.hour}:${parts.minute} ${parts.timeZoneName}`;
  const ver=require('./package.json').version;
  const links=[...(spec.links||[]),...(opts.manage&&!(spec.links||[]).some((/** @type {any} */ l)=>l.href==='#manage')?[{href:'#manage',text:'Data',tip:'Sources, how each column is made, where values came from, and problems'}]:[])];
  /** @type {Record<string,any>} */
  const sub={__BUILT__:`<div class="built" id="built">Built with html-data-table ${esc(ver)} · generated <time datetime="${at.toISOString()}">${esc(when)}</time></div>`,__CONFIG__:json(spec.config),__COLS__:json(cols),__META__:json(meta),__DATA__:json(columnar(rows)),
    __TITLE__:esc(spec.title),__SUBTITLE__:(spec.subtitle||'').replaceAll('{count}',()=>src?`<span class="hdt-count">${rows.length}</span>`:String(rows.length)),__NOTES__:spec.notes||'',
    __LINKS__:links.length?`<nav class="hlinks" aria-label="Related pages">${links.map((/** @type {any} */ l)=>`<a href="${esc(l.href)}"${l.tip?` title="${esc(l.tip)}"`:''}${l.newTab?' target="_blank" rel="noopener"':''}>${esc(l.text)}</a>`).join('')}</nav>`:''};
  let s=fs.readFileSync(tpl,'utf8').replace(/\r\n/g,'\n');
  if(spec.config.source)s=withLoader(s,{source:spec.config.source,cols,idCols:ids,keyCol:spec.config.keyCol,snapshot:rows.length},opts.scripts);
  for(const k in sub)if(!s.includes(k)&&(k!=='__LINKS__'||sub[k])&&k!=='__BUILT__')die('template is missing '+k);  // __LINKS__ and __BUILT__ are optional for older templates
  // One pass over the template, so placeholder text or "$" inside a value is left alone.
  s=s.replace(new RegExp(Object.keys(sub).join('|'),'g'),k=>sub[k]);
  if(opts.manage){const at=s.lastIndexOf('<dialog id="pvd"');if(at<0)die('template: the Data window was not found');s=s.slice(0,at)+'<script type="application/json" id="hdt-manage">'+json(opts.manage)+'</script>\n'+s.slice(at)}
  return s;
}
module.exports={build,columnar};

if(require.main===module){
  if(process.argv[2]==='--init'){  // node build.js --init data.json > spec.json: draft a spec from the rows (packages/table/init.js)
    const f=process.argv[3];if(!f||process.argv.length>4)die('Usage: node build.js --init data.json > spec.json');
    const {spec,notes}=require('./init.js').draftSpec(JSON.parse(fs.readFileSync(f,'utf8')),{name:path.basename(f).replace(/\.[^.]+$/,'').replace(/^data$/,path.basename(path.dirname(path.resolve(f))))});
    process.stdout.write(JSON.stringify(spec,null,1)+'\n');console.error('Draft spec; guessed:\n  '+notes.join('\n  '));process.exit(0)}
  if(process.argv[2]==='--feed'){
    const a=process.argv.slice(3),vi=a.indexOf('--view'),viewFile=vi>=0?a.splice(vi,2)[1]:null,[target,out,...extra]=a;
    if(!target||!out||extra.length)die('Usage: node build.js --feed <feed dir | Set.json> [--view view.json] out.html');
    /** @type {{spec:any, rows:any[]}} */ let page={spec:null,rows:[]};try{page=require('./from-feed.js').fromFeed(require('../feed/feed.js').readFeed(target),viewFile?JSON.parse(fs.readFileSync(viewFile,'utf8')):{})}
    catch(e){die(/** @type {Error} */ (e).message)}
    fs.writeFileSync(out,build(page.spec,page.rows));console.log(`wrote ${out} (${page.rows.length} rows)`);process.exit(0)}
  const args=process.argv.slice(2),scriptFiles=/** @type {string[]} */ ([]);
  for(let i=args.indexOf('--script');i>=0;i=args.indexOf('--script')){const f=args.splice(i,2)[1];if(!f)die('--script needs a file');scriptFiles.push(f)}
  const [specFile,dataFile,out,...extra]=args;
  if(!out||extra.length)die('Usage: node build.js [--script file.js]… spec.json data.json out.html  (or --feed <dir|Set.json> [--view view.json] out.html)');
  const read=(/** @type {any} */ f)=>JSON.parse(fs.readFileSync(f,'utf8'));
  const spec=read(specFile),rows=read(dataFile);
  fs.writeFileSync(out,build(spec,rows,undefined,{scripts:scriptFiles.map(f=>fs.readFileSync(f,'utf8'))}));
  console.log(`wrote ${out} (${rows.length} rows)`);
}
