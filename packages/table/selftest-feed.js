#!/usr/bin/env node
'use strict';
// Self-test for the source contract (feed.js) and the table's reading of it (table/from-feed.js): a crawler-style feed
// ($metadata.xml, entity type and set names that differ, @odata.nextLink pages), annotations kept apart from values,
// and writeFeed output read back unchanged.
const path=require('path');
const {readFeed,parseFeed,writeFeed,splitPage,fromRecords}=require('../feed/feed.js');
const {fromFeed}=require('./from-feed.js');
let fails=0;
/** @param {string} name @param {any} cond @param {any} [info] */
const ok=(name,cond,info)=>{console.log((cond?'PASS ':'FAIL ')+name+(cond||info==null?'':'  ('+info+')'));if(!cond)fails++};
const throws=(/** @type {() => any} */ f,/** @type {RegExp} */ re)=>{try{f();return false}catch(e){return re.test(/** @type {Error} */ (e).message)}};
const ex=path.join(__dirname,'..','..','examples','feed');

const a=readFeed(path.join(ex,'site-a','Stations.json'));
ok('crawler feed: $metadata.xml, set Stations of type Station, key and Edm types',a.set==='Stations'&&a.entityType==='Station'&&a.primaryKey.join()==='id'&&a.fields.map(f=>f.type).join()==='string,string,integer,number,date');
ok('crawler feed: Measures.Unit and Core.Description carried over',a.fields[2].unit==='m'&&a.fields[3].unit==='Cel'&&a.fields[3].description==='climate.temp_mean');
ok('@odata.nextLink pages are followed',a.rows.length===3&&a.pages===2&&a.rows[2].id==='ST-003');
ok('a folder reads its first entity set',readFeed(path.join(ex,'site-b')).rows.length===3);

const p=splitPage({value:[{id:1,'@odata.etag':'x','@hdt.checked':'2026-01-01',v:2,'v@hdt.claims':[{value:2}],'v@odata.type':'#Int'}],'@hdt.meta':{asOf:'2026-01-01'}});
ok('annotations are kept apart from values; odata ones dropped',JSON.stringify(p.rows[0])==='{"id":1,"v":2}'&&p.annotations[0].row['hdt.checked']==='2026-01-01'&&p.annotations[0].props.v['hdt.claims'][0].value===2&&!('odata.etag' in p.annotations[0].row)&&p.meta.asOf==='2026-01-01');
ok('a page without value is an error',throws(()=>splitPage({rows:[]}),/no "value" list/));
ok('a missing entity set is named',throws(()=>parseFeed({'$metadata':writeFeed([{set:'A',fields:[{name:'id',type:'string'}],key:'id',rows:[]}])['$metadata']},'B'),/no entity set "B" \(found A\)/));
ok('a nextLink loop is an error',throws(()=>parseFeed({'$metadata':writeFeed([{set:'A',fields:[{name:'id',type:'string'}],key:'id',rows:[]}])['$metadata'],'A.json':'{"value":[],"@odata.nextLink":"A.json"}'}),/loops back/));

// writeFeed then parseFeed: names that are not OData identifiers, annotations, meta and the PROV-O link
const files=writeFeed([{set:'my-set',title:'My set',key:'the-id',meta:{asOf:'2026-02-02'},provenance:'prov.jsonld',
  fields:[{name:'the-id',type:'string'},{name:'w',type:'number',unit:'kg',title:'Weight'},{name:'tags',type:'array'}],
  rows:[{'the-id':'a',w:1.5,'w@hdt.claims':[{value:1.5,rank:'preferred',refs:[]}],tags:['x'],'@hdt.sources':[{id:'s',title:'S',url:'https://s.example'}]}]}]);
const b=parseFeed(files,'my_set');
ok('writeFeed: identifiers, labels, units and the key read back',b.primaryKey.join()==='the_id'&&b.fields[1].title==='Weight'&&b.fields[1].unit==='kg'&&b.title==='My set');
ok('writeFeed: annotations, meta and provenance link read back',b.annotations[0].props.w['hdt.claims'][0].rank==='preferred'&&b.annotations[0].row['hdt.sources'][0].id==='s'&&b.meta.asOf==='2026-02-02'&&b.provenance==='prov.jsonld');

// the table's view of a feed
const t=fromFeed(a);
ok('fromFeed: one column per property, labels from names, flags from types, unit symbols',t.spec.cols.map((/** @type {any} */ c)=>c.l).join()==='Id,Name,Elevation,Temp Mean,Opened'&&t.spec.cols[2].int===1&&t.spec.cols[3].unit==='°C'&&t.spec.cols[4].date===1&&!t.spec.cols.some((/** @type {any} */ c)=>c.src));
ok('fromFeed: config from the set and key',t.spec.config.idCols.join()==='id'&&t.spec.config.fileName==='Stations'&&t.spec.title==='Stations');
const v=fromFeed(b,{title:'T',cols:[{k:'the-id',l:'Key'},{k:'tags',column:false},{k:'extra',l:'Extra'}]});
ok('fromFeed: a view renames back to its keys, lays flags over and drops or adds columns',v.spec.cols.map((/** @type {any} */ c)=>c.k).join()==='the-id,w,extra,src'&&v.spec.cols[0].l==='Key'&&v.spec.config.idCols.join()==='the-id'&&v.rows[0]['the-id']==='a');
ok('fromFeed: annotations become the provenance row fields',v.rows[0].claims.w[0].value===1.5&&v.rows[0].src[0].n==='S'&&v.rows[0].src[0].u==='https://s.example');
ok('fromFeed: null becomes the table blank for its type',fromFeed(parseFeed(writeFeed([{set:'A',key:'id',fields:[{name:'id',type:'string'},{name:'n',type:'number'},{name:'s',type:'string'},{name:'l',type:'array'}],rows:[{id:'x',n:null,s:null,l:null}]}]))).rows.map(r=>JSON.stringify([r.n,r.s,r.l]))[0]==='[null,"—",[]]');
{const L=fromFeed(parseFeed(writeFeed([{set:'A',key:'id',fields:[{name:'id',type:'string'},{name:'l',type:'array'}],rows:[{id:'x',l:['one','two'],'l@hdt.items':[{url:'https://one.example',note:'n'},null]}]}]))).rows[0].l;
 ok('fromFeed: @hdt.items gives list items back their links and notes',L[0].v==='one'&&L[0].url==='https://one.example'&&L[0].note==='n'&&L[1]==='two',JSON.stringify(L))}
{const m=/** @type {any} */ (fromFeed(readFeed(path.join(ex,'site-b'))).spec.meta);
 ok('fromFeed: @hdt.fetch becomes meta.fetch, and its end date the data date; a relative PROV-O link is not carried into the page',m.fetch.agent.name==='crawler'&&m.asOf==='2026-12-03'&&m.sources.Stations==='2026-12-03'&&!m.provenance,JSON.stringify(m))}
// fromRecords: a snapshot's records become a feed that reads back with the same values
{
  const records=[
    {id:'a',engine:{power:300,torque:{nm:400}},mass:1,code:5,tags:['x','y'],trims:[{n:'base',price:10},{n:'gt',price:20.5}],sold:null,at:'2026-01-02T03:04:05Z'},
    {id:'b',engine:{power:250.5,torque:{nm:350}},mass:null,code:'x',tags:[],trims:[],sold:'',at:null}];
  const fetch={agent:{name:'f',version:'1'},method:'GET /x',endpoints:['https://example.org/x'],endedAt:'2026-03-04T00:00:00Z'};
  const r=fromRecords(records,{set:'Cars',key:'id',fetch,units:{engine_power:'[HP]'}});
  const f=parseFeed(r.files),by=Object.fromEntries(f.fields.map(x=>[x.name,x])),[x,y]=f.rows;
  ok('fromRecords: nested objects flatten to parent_child',x.engine_power===300&&x.engine_torque_nm===400&&y.engine_power===250.5);
  ok('fromRecords: whole numbers and decimals are one number column with its unit',by.engine_power.type==='number'&&by.engine_power.unit==='[HP]'&&by.engine_torque_nm.type==='integer'&&by.mass.type==='integer'&&y.mass===null);
  ok('fromRecords: a list of scalars stays a list; a list of objects is one list per member',by.tags.type==='array'&&x.tags.join()==='x,y'&&x.trims_n.join()==='base,gt'&&x.trims_price.join()==='10,20.5'&&y.trims_n==null&&!by.trims);
  ok('fromRecords: mixed number and text is written as text and reported',by.code.type==='string'&&x.code==='5'&&y.code==='x'&&r.notes.includes('code: mixes number and text, written as text'));
  ok('fromRecords: a field blank in every row is kept and reported',by.sold.type==='string'&&'sold' in x&&r.notes.includes('sold: blank in every row'));
  ok('fromRecords: datetime',by.at.type==='datetime'&&x.at===records[0].at);
  ok('writeFeed: @hdt.fetch and @hdt.convert read back',JSON.stringify(f.fetch)===JSON.stringify(fetch)&&f.convert?.agent.name==='html-data-table/feed'&&f.convert?.records===2);
  const d=parseFeed(fromRecords([{id:1,w:'2.5',n:7}],{set:'S',key:'id',fields:[{name:'w',type:'number',title:'Weight'},{name:'n',type:'string'},{name:'extra',type:'integer'}]}).files);
  ok('fromRecords: declared types win',d.rows[0].w===2.5&&d.rows[0].n==='7'&&d.fields.find(x=>x.name==='w')?.title==='Weight'&&d.fields.some(x=>x.name==='extra'));
  ok('fromRecords: a value that does not fit its declared type is an error',throws(()=>fromRecords([{id:1,w:'heavy'}],{set:'S',key:'id',fields:[{name:'w',type:'number'}]}),/w is declared number but holds "heavy"/));
  ok('fromRecords: keyed and numbered records',parseFeed(fromRecords({p:{v:1}},{set:'S',key:'k',keyed:true}).files).rows[0].k==='p'&&parseFeed(fromRecords([{v:1},{v:1}],{set:'S',key:'row',numbered:true}).files).rows[1].row===2);
  ok('fromRecords: duplicate key and colliding names are errors',throws(()=>fromRecords([{id:1},{id:1}],{set:'S',key:'id'}),/not unique/)&&throws(()=>fromRecords([{id:1,a_b:1,a:{b:2}}],{set:'S',key:'id'}),/both flatten to the property a_b/));
  const dir=require('fs').mkdtempSync(path.join(require('os').tmpdir(),'hdt-fr-'));
  for(const[n,t]of Object.entries(r.files))require('fs').writeFileSync(path.join(dir,n),t);
  const page=fromFeed(readFeed(dir));
  ok('fromRecords: the table reads the feed',page.rows.length===2&&page.rows[0].engine_power===300);
  const merged=require('../multisource/merge.js').merge({resources:[{name:'s',format:'odata',path:'Cars.json','x-priority':1},{name:'t',path:'t.json','x-merge':{from:['s']}}]},{baseDir:dir});
  const g=merged.prov()['@graph'],node=(/** @type {string} */ p)=>g.find((/** @type {any} */ x)=>x['@id'].startsWith(p));
  const conv=node('urn:hdt:convert:s:'),snap=node('urn:hdt:snapshot:s'),src=node('urn:hdt:source:s');
  ok('PROV-O: the conversion sits between the fetch and the merge',conv&&snap&&conv['prov:used']['@id']===snap['@id']&&src['prov:wasGeneratedBy']['@id']===conv['@id']&&snap['prov:wasGeneratedBy']['@id'].startsWith('urn:hdt:fetch:s:')&&!!node(conv['prov:wasAssociatedWith']['@id']));
  require('fs').rmSync(dir,{recursive:true,force:true});
}

console.log(fails?fails+' FAILED':'ALL PASSED');process.exit(fails?1:0);
