// Fill loader.js from a table spec:  tsx generate.js incidents.json  ->  out/loader.template.js
const fs=require('fs'),path=require('path');
const NAME=/^[a-z0-9_]+(\.[a-z0-9_]+)*$/;
const BS=String.fromCharCode(92); // backslash

function generate(spec){
  const need=(cond,msg)=>{if(!cond)throw new Error('spec: '+msg)};
  need(/^[A-Za-z0-9_]+$/.test(spec.name||''),'name must be letters, digits or _');
  if(spec.generic)return fill(spec);
  need(NAME.test(spec.table||''),'table is missing or not a table name');
  need(spec.title,'title is missing');
  need(Array.isArray(spec.fields)&&spec.fields.length,'fields is empty');
  const names=spec.fields.map(f=>f[0]);
  for(const [n,label] of spec.fields){need(NAME.test(n),'bad field name '+n);need(label,'no label for '+n)}
  need(new Set(names).size===names.length,'a field is listed twice');
  need(!names.includes('src'),'src is used for the record link');
  need(spec.idCols?.length&&spec.idCols.every(c=>names.includes(c)),'idCols must name listed fields');
  const q=spec.query||'';
  const full={rowNoun:'records',fileName:spec.table,...spec,
    query:q.includes('ORDERBY')?q:[q,'ORDERBY'+spec.idCols[0]].filter(Boolean).join('^')};
  return fill(full);
}

function fill(full){
  // A UI Script served as .jsdbx loses ${...} and $[...], so no "$" is left in the embedded spec.
  const json=JSON.stringify(full).replaceAll('$',()=>BS+'u0024');
  const tpl=fs.readFileSync(path.join(__dirname,'loader.js'),'utf8').replace(/\r\n/g,'\n');
  if(!tpl.includes('__SPEC__'))throw new Error('loader.js is missing __SPEC__');
  const convert=fs.readFileSync(path.join(__dirname,'convert.js'),'utf8').replace(/\r\n/g,'\n');
  return tpl.replace('__CONVERT__',()=>convert).replace('__SPEC__',()=>json);
}
module.exports={generate};

if(require.main===module){
  if(!process.argv[2])throw new Error('Usage: tsx generate.js spec.json');
  const out=path.join(__dirname,'out');fs.mkdirSync(out,{recursive:true});
  fs.writeFileSync(path.join(out,'loader.template.js'),generate(JSON.parse(fs.readFileSync(process.argv[2],'utf8'))));
  console.log('wrote out/loader.template.js');
}
