#!/usr/bin/env node
'use strict';
// Self-test for the source contract (feed.js) and the table's reading of it (table/from-feed.js): a crawler-style feed
// ($metadata.xml, entity type and set names that differ, @odata.nextLink pages), annotations kept apart from values,
// and writeFeed output read back unchanged.
const path=require('path');
const {readFeed,parseFeed,writeFeed,splitPage}=require('../feed/feed.js');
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
{const m=/** @type {any} */ (fromFeed(readFeed(path.join(ex,'site-b'))).spec.meta);
 ok('fromFeed: @hdt.fetch becomes meta.fetch, and its end date the data date; a relative PROV-O link is not carried into the page',m.fetch.agent.name==='crawler'&&m.asOf==='2026-12-03'&&m.sources.Stations==='2026-12-03'&&!m.provenance,JSON.stringify(m))}
console.log(fails?fails+' FAILED':'ALL PASSED');process.exit(fails?1:0);
