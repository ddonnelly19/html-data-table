#!/usr/bin/env node
'use strict';
// Reads an existing model and writes Table Schema fields for a Data Package's merged resource (see docs/data-model.md):
// OData v4 CSDL ($metadata XML) or SAP CAP CDS (CDL). Types, keys, labels, descriptions and units (OData Measures.Unit,
// CDS @Measures.Unit) are carried over; units become UCUM codes where merge.js knows them.
//   node packages/feed/schema-from.js model.xml|model.cds [EntityName] > schema.json
// Prints {name, title, schema: {fields, primaryKey}} for the entity (the first one when no name is given), and lists
// what it could not carry over on stderr.
const fs=require('fs');
const {unit}=/** @type {any} */ (require('./mapping.js'));

// ---- types ----
/** @typedef {{name:string, type:string, title?:string, description?:string, unit?:string, constraints?:{required:boolean}}} FieldDef */
/** @typedef {{title?:string, description?:string, unit?:string, key?:boolean}} FieldMeta */
/** @typedef {{name:string, attrs:Record<string,string>, children:XmlEl[], text?:string}} XmlEl */
/** @typedef {{name:string, title?:string, description?:string, schema:{fields:FieldDef[], primaryKey:string[]}, notes:string[]}} SchemaResult */

/** @type {Record<string,string>} */
const EDM={'Edm.String':'string','Edm.Guid':'string','Edm.Boolean':'boolean','Edm.Byte':'integer','Edm.SByte':'integer',
  'Edm.Int16':'integer','Edm.Int32':'integer','Edm.Int64':'integer','Edm.Decimal':'number','Edm.Double':'number','Edm.Single':'number',
  'Edm.Date':'date','Edm.DateTimeOffset':'datetime','Edm.TimeOfDay':'string','Edm.Duration':'string'};
/** @type {Record<string,string>} */
const CDS={UUID:'string',String:'string',LargeString:'string',Boolean:'boolean',UInt8:'integer',Int16:'integer',Int32:'integer',
  Int64:'integer',Integer:'integer',Integer64:'integer',Decimal:'number',Double:'number',Date:'date',Time:'string',DateTime:'datetime',Timestamp:'datetime'};

/** @param {string} name @param {string} type @param {FieldMeta} meta @param {string[]} notes @param {string} where @returns {FieldDef} */
function field(name,type,{title,description,unit:u,key},notes,where){
  /** @type {FieldDef} */ const f={name,type};if(title)f.title=title;if(description)f.description=description;
  if(u!=null){const c=unit(u);if(c&&(type==='number'||type==='integer'))f.unit=c;else notes.push(`${where}: unit "${u}" ${c?'is on a non-number field':'is not a UCUM code merge.js knows'}; put it in the title or map it by hand`)}
  if(key)f.constraints={required:true};
  return f;
}

// ---- OData CSDL ----
/** @param {string} s @returns {XmlEl} */
function parseXml(s){
  /** @type {XmlEl} */ const root={name:'#root',attrs:{},children:[]};const stack=[root];
  const re=/<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[[\s\S]*?\]\]>|<(\/?)([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g;/** @type {RegExpExecArray|null} */ let m;
  const ent=(/** @type {string} */ v)=>v.replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&apos;/g,"'").replace(/&amp;/g,'&');
  let last=0;
  while((m=re.exec(s))){const t=s.slice(last,m.index).trim();last=re.lastIndex;if(t){const top=stack[stack.length-1];top.text=(top.text||'')+ent(t)}
    if(m[0].startsWith('<![CDATA[')){stack[stack.length-1].text=(stack[stack.length-1].text||'')+m[0].slice(9,-3);continue}
    if(!m[2])continue;
    if(m[1]){stack.pop();continue}
    /** @type {Record<string,string>} */ const attrs={};m[3].replace(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g,(/** @type {string} */ _,/** @type {string} */ k,/** @type {string} */ a,/** @type {string} */ b)=>{attrs[k]=ent(a??b);return ''});
    /** @type {XmlEl} */ const el={name:m[2].replace(/^.*:/,''),attrs,children:[]};stack[stack.length-1].children.push(el);if(!m[4])stack.push(el)}
  return root;
}
/** @param {XmlEl} el @param {string} name @param {XmlEl[]} [out] @returns {XmlEl[]} */
const all=(el,name,out=[])=>{for(const c of el.children){if(c.name===name)out.push(c);all(c,name,out)}return out};
/** @param {string} xml @param {string} [entity] @returns {SchemaResult} */
function fromCsdl(xml,entity){
  const doc=parseXml(xml),notes=/** @type {string[]} */ ([]);
  // vocabulary aliases (e.g. Measures -> Org.OData.Measures.V1) so terms can be matched by namespace
  /** @type {Record<string,string>} */ const alias={};for(const i of all(doc,'Include'))if(i.attrs.Alias)alias[i.attrs.Alias]=i.attrs.Namespace;
  for(const s of all(doc,'Schema'))if(s.attrs.Alias)alias[s.attrs.Alias]=s.attrs.Namespace;
  const term=(/** @type {string} */ t)=>{const k=t.lastIndexOf('.');const ns=t.slice(0,k);return(alias[ns]||ns)+'.'+t.slice(k+1)};
  /** @type {Record<string,string>} */ const TERMS={'Org.OData.Measures.V1.Unit':'unit','Org.OData.Core.V1.Description':'description','com.sap.vocabularies.Common.v1.Label':'title',
    'Org.OData.Core.V1.LongDescription':'description'};
  const annotate=(/** @type {XmlEl[]} */ anns,/** @type {Record<string,any>} */ into)=>{for(const a of anns){const k=TERMS[term(a.attrs.Term||'')];if(!k)continue;
    const v=a.attrs.String??(a.children.find(c=>c.name==='String')||{text:undefined}).text;if(v!=null)into[k]=v;else if(a.attrs.Path)notes.push(`${a.attrs.Term}: path ${a.attrs.Path} is not a fixed value, skipped`)}};
  const types=all(doc,'EntityType');if(!types.length)throw new Error('no EntityType in this CSDL document');
  const T=entity?types.find(t=>t.attrs.Name===entity):types[0];
  if(!T)throw new Error(`no EntityType "${entity}" (found ${types.map(t=>t.attrs.Name).join(', ')})`);
  const ns=(all(doc,'Schema').find(s=>s.children.includes(T))||/** @type {{attrs:Record<string,string>}} */ ({attrs:{}})).attrs.Namespace;
  const keys=all(T,'PropertyRef').map(r=>r.attrs.Name);
  // out-of-line <Annotations Target="NS.Type/Prop">
  /** @type {Record<string,XmlEl[]>} */ const outside={};for(const g of all(doc,'Annotations')){const t=g.attrs.Target||'';const [type,prop]=t.split('/');
    const tn=type.slice(type.lastIndexOf('.')+1),tns=type.slice(0,type.lastIndexOf('.'));
    if(tn===T.attrs.Name&&(!ns||(alias[tns]||tns)===ns))(outside[prop||'']=outside[prop||'']||[]).push(...g.children.filter(c=>c.name==='Annotation'))}
  /** @type {Record<string,any>} */ const meta={};annotate([...T.children.filter(c=>c.name==='Annotation'),...(outside['']||[])],meta);
  /** @type {FieldDef[]} */ const fields=[];
  for(const p of T.children.filter(c=>c.name==='Property')){const n=p.attrs.Name,t=p.attrs.Type||'';
    let type=EDM[t];const coll=/^Collection\(/.test(t);if(coll)type='array';
    if(!type){type='string';notes.push(`${n}: type ${t} read as string`)}
    /** @type {FieldMeta} */ const a={key:keys.includes(n)};annotate([...p.children.filter(c=>c.name==='Annotation'),...(outside[n]||[])],a);
    fields.push(field(n,type,a,notes,n))}
  const nav=T.children.filter(c=>c.name==='NavigationProperty').map(c=>c.attrs.Name);
  if(nav.length)notes.push(`navigation properties skipped: ${nav.join(', ')}`);
  return{name:T.attrs.Name,title:meta.title,description:meta.description,schema:{fields,primaryKey:keys},notes};
}

// ---- CDS (CDL) ----
/** @param {string} src @param {string} [entity] @returns {SchemaResult} */
function fromCds(src,entity){
  const notes=/** @type {string[]} */ ([]);const s=src.replace(/\/\*[\s\S]*?\*\//g,'').replace(/\/\/.*$/gm,'');
  // @name: value and @(name: value, name: value)
  const ann=(/** @type {string} */ txt)=>{const a=/** @type {Record<string,any>} */ ({});const parts=/** @type {string[]} */ ([]);
    txt.replace(/@\(([^)]*)\)|@([\w.]+\s*:\s*(?:'(?:[^']|'')*'|"[^"]*"|[\w.]+))/g,(/** @type {string} */ _,/** @type {string|undefined} */ g,/** @type {string} */ one)=>{parts.push(...(g!=null?g.split(/,(?=(?:[^']*'[^']*')*[^']*$)/):[one]));return ''});
    for(const p of parts){const m=/^\s*([\w.]+)\s*:\s*('(?:[^']|'')*'|"[^"]*"|[\w.]+)\s*$/.exec(p);if(!m)continue;const k=m[1],raw=m[2],v=/^['"]/.test(raw)?raw.slice(1,-1).replace(/''/g,"'"):null;
      const key=k==='title'||k==='Common.Label'?'title':k==='description'||k==='Core.Description'?'description':k==='Measures.Unit'?'unit':null;
      if(!key)continue;if(v==null){notes.push(`@${k}: ${raw} is not a fixed value, skipped`);continue}a[key]=v}return a};
  const ents=/** @type {{name:string, head:string, body:string}[]} */ ([]);const re=/((?:@[^;{}]*?\s)*)\s*entity\s+([\w.]+)\s*(?::\s*[\w.,\s]+)?\{/g;let m;
  while((m=re.exec(s))){let d=1,i=re.lastIndex;for(;i<s.length&&d;i++){if(s[i]==='{')d++;else if(s[i]==='}')d--}
    ents.push({name:m[2],head:m[1]||'',body:s.slice(re.lastIndex,i-1)});re.lastIndex=i}
  if(!ents.length)throw new Error('no entity in this CDS source');
  const E=entity?ents.find(e=>e.name===entity||e.name.endsWith('.'+entity)):ents[0];
  if(!E)throw new Error(`no entity "${entity}" (found ${ents.map(e=>e.name).join(', ')})`);
  const fields=/** @type {FieldDef[]} */ ([]),keys=/** @type {string[]} */ ([]);
  for(const raw of E.body.split(';').map(x=>x.trim()).filter(Boolean)){
    const m=/^((?:@[\s\S]*?\s)?)\s*(key\s+)?([A-Za-z_]\w*)\s*:\s*((?:many\s+|array\s+of\s+)?[\w.]+)(?:\s*\([^)]*\))?(?:\s+of\s+[\w.]+)?([\s\S]*)$/.exec(raw);
    if(!m){notes.push(`can't read element "${raw.slice(0,40)}"`);continue}
    const[,pre,key,n,t,rest]=m;
    if(/^(Association|Composition)$/.test(t)){notes.push(`${n}: ${t} skipped`);continue}
    const coll=/^(many|array)\s/.test(t),bt=t.replace(/^(many|array\s+of)\s+/,'').replace(/^cds\./,'');let type=coll?'array':CDS[bt];
    if(!type){type='string';notes.push(`${n}: type ${t} read as string`)}
    /** @type {FieldMeta} */ const a={...ann(pre),...ann(rest),key:!!key};if(key)keys.push(n);
    fields.push(field(n,type,a,notes,n))}
  // annotate <Entity> with { element @...; }
  const short=E.name.replace(/^.*\./,'');
  for(const a of s.matchAll(/annotate\s+([\w.]+)\s+with\s*((?:@[^{;]*?\s)*)\s*\{([^}]*)\}/g)){if(a[1]!==E.name&&a[1].replace(/^.*\./,'')!==short)continue;
    Object.assign(E,{head:E.head+' '+a[2]});
    for(const el of a[3].split(';').map(x=>x.trim()).filter(Boolean)){const m=/^([A-Za-z_]\w*)\s+([\s\S]*)$/.exec(el);const f=m&&fields.find(f=>f.name===m[1]);
      if(!f){notes.push(`annotate ${a[1]}: no element "${el.slice(0,30)}"`);continue}
      const x=ann(m[2]);Object.assign(f,field(f.name,f.type,{...f,...x,key:keys.includes(f.name)},notes,f.name))}}
  const h=ann(E.head);
  return{name:E.name.replace(/^.*\./,''),title:h.title,description:h.description,schema:{fields,primaryKey:keys},notes};
}

/** @param {string} text @param {{format?:string, entity?:string}} [opts] @returns {SchemaResult} */
function schemaFrom(text,{format,entity}={}){
  const fmt=format||(/^\s*</.test(text)?'csdl':'cds');
  const r=fmt==='csdl'?fromCsdl(text,entity):fromCds(text,entity);
  r.name=r.name.toLowerCase().replace(/[^a-z0-9_.-]+/g,'-');
  if(!r.title)delete r.title;if(!r.description)delete r.description;
  return r;
}

module.exports={schemaFrom,parseXml};

if(require.main===module){
  const[file,entity]=process.argv.slice(2);
  if(!file){console.error('Usage: node packages/feed/schema-from.js model.xml|model.cds [EntityName] > schema.json');process.exit(1)}
  try{const{notes,...r}=schemaFrom(fs.readFileSync(file,'utf8'),{format:/\.cds$/i.test(file)?'cds':/\.(xml|edmx)$/i.test(file)?'csdl':undefined,entity});
    process.stdout.write(JSON.stringify(r,null,1)+'\n');for(const n of notes)console.error('note: '+n)}
  catch(e){console.error(/** @type {Error} */ (e).message);process.exit(1)}
}
