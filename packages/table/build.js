#!/usr/bin/env node
// Fill template.html with a spec and data.  node build.js spec.json data.json out.html
// spec.json: {title, subtitle, notes (HTML), links: [{href, text, tip, newTab}] (buttons beside the title), config: {key, idCols, fileName, presets (deprecated: read as tags), tags: {name: {tip, color}}, status: {col, colors: [[regex, color]]}, freeze, compareMax, rowNoun},
//             cols: [...], meta: {asOf, sources: {name: date}}}   data.json: list of row objects.
// Both are checked first (validate.js); problems are listed and the build stops. merge.js makes both from several sources.
const fs=require('fs'),path=require('path');
const die=msg=>{console.error(msg);process.exit(1)};
const esc=s=>String(s).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
// JSON for use inside <script>: no "<" survives, so no value can close or reopen the script element.
const BS=String.fromCharCode(92); // backslash
const json=v=>JSON.stringify(v).replace(/</g,BS+'u003c');

function build(spec,rows,tpl=path.join(__dirname,'template.html')){
  const v=require('../model/validate.js').validate(spec,rows);
  for(const w of v.warnings)console.warn('warning: '+w);
  if(v.errors.length)die('The spec or data has '+v.errors.length+' problem'+(v.errors.length>1?'s':'')+':\n  '+v.errors.join('\n  '));
  const ids=spec.config.idCols;
  const keys=rows.map(r=>JSON.stringify(ids.map(k=>String(r[k]))));
  if(new Set(keys).size!==keys.length)die('idCols do not make rows unique; add a column to config.idCols');
  const meta=spec.meta||{asOf:'',sources:{}},sources=Object.entries(meta.sources||{});
  for(const r of rows){ // per-row Last Checked from source fetch dates, unless the data already has it
    if('chk' in r)continue;
    const ds=(r.src||[]).flatMap(x=>sources.filter(([n])=>x.n.startsWith(n)).map(([,d])=>d));
    r.chk=ds.sort().pop()||'—';
  }
  let cols=spec.cols;
  if(sources.length&&!cols.some(c=>c.k==='chk')){
    let at=cols.findIndex(c=>c.src);if(at<0)at=cols.length;
    cols=[...cols.slice(0,at),{k:'chk',l:'Last Checked',sel:1,dh:1},...cols.slice(at)];
  }
  const sub={__CONFIG__:json(spec.config),__COLS__:json(cols),__META__:json(meta),__DATA__:json(rows),
    __TITLE__:esc(spec.title),__SUBTITLE__:(spec.subtitle||'').replaceAll('{count}',()=>rows.length),__NOTES__:spec.notes||'',
    __LINKS__:(spec.links||[]).length?`<nav class="hlinks" aria-label="Related pages">${spec.links.map(l=>`<a href="${esc(l.href)}"${l.tip?` title="${esc(l.tip)}"`:''}${l.newTab?' target="_blank" rel="noopener"':''}>${esc(l.text)}</a>`).join('')}</nav>`:''};
  const s=fs.readFileSync(tpl,'utf8').replace(/\r\n/g,'\n');
  for(const k in sub)if(!s.includes(k)&&(k!=='__LINKS__'||sub[k]))die('template is missing '+k);  // __LINKS__ is optional for older templates
  // One pass over the template, so placeholder text or "$" inside a value is left alone.
  return s.replace(new RegExp(Object.keys(sub).join('|'),'g'),k=>sub[k]);
}
module.exports={build};

if(require.main===module){
  const [specFile,dataFile,out,...extra]=process.argv.slice(2);
  if(!out||extra.length)die('Usage: node build.js spec.json data.json out.html');
  const read=f=>JSON.parse(fs.readFileSync(f,'utf8'));
  const spec=read(specFile),rows=read(dataFile);
  fs.writeFileSync(out,build(spec,rows));
  console.log(`wrote ${out} (${rows.length} rows)`);
}
