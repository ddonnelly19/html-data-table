#!/usr/bin/env node
'use strict';
// Self-test for schema-from.js: OData CSDL and CDS models become Table Schema fields that merge.js accepts.
const path=require('path'),fs=require('fs');
const {schemaFrom}=require('./schema-from.js');
const {checkPackage}=require('./merge.js');
let fails=0;
/** @param {string} name @param {any} cond @param {any} [info] */
const ok=(name,cond,info)=>{console.log((cond?'PASS ':'FAIL ')+name+(cond||info==null?'':'  ('+info+')'));if(!cond)fails++};
const dir=path.join(__dirname,'..','..','examples','schema-from'),read=(/** @type {string} */ f)=>fs.readFileSync(path.join(dir,f),'utf8');
/** @param {import('./schema-from.js').SchemaResult} r @returns {Record<string,any>} */
const by=r=>Object.fromEntries(r.schema.fields.map((/** @type {import('./schema-from.js').FieldDef} */ f)=>[f.name,f]));

const x=schemaFrom(read('stations.xml')),X=by(x);
ok('CSDL: first entity type, keys and Edm types',x.name==='station'&&x.schema.primaryKey.join()==='ID'&&X.elevation.type==='integer'&&X.temp.type==='number'&&X.opened.type==='date'&&X.tags.type==='array'&&X.ID.constraints.required===true);
ok('CSDL: inline and out-of-line annotations through vocabulary aliases (Measures.Unit, Common.Label, Core.Description)',X.elevation.unit==='m'&&X.temp.unit==='Cel'&&X.name.title==='Name'&&X.temp.description==='Mean temperature & more');
ok('CSDL: what is not carried over is noted',x.notes.some(n=>/path currency/.test(n))&&x.notes.some(n=>/GeographyPoint read as string/.test(n))&&x.notes.some(n=>/navigation properties skipped: network/.test(n))&&!X.price.unit);
ok('CSDL: entity by name',schemaFrom(read('stations.xml'),{entity:'Network'}).schema.primaryKey.join()==='code');
ok('CSDL: unknown entity is an error',(()=>{try{schemaFrom(read('stations.xml'),{entity:'Nope'})}catch(e){return /no EntityType "Nope" \(found Station, Network\)/.test(/** @type {Error} */ (e).message)}})());

const c=schemaFrom(read('stations.cds')),C=by(c);
ok('CDS: entity, key, types (String(n), Decimal(p,s), many)',c.name==='stations'&&c.schema.primaryKey.join()==='ID'&&C.elevation.type==='integer'&&C.temp.type==='number'&&C.tags.type==='array'&&!C.network);
ok('CDS: @title, @(…) groups, @Measures.Unit, annotate … with',c.title==='Weather stations'&&c.description==='Synthetic stations'&&C.name.title==='Name'&&C.temp.title==='Mean temperature'&&C.temp.unit==='Cel'&&C.wind.unit==='km/h'&&C.wind.title==='Mean wind'&&C.opened.description==='First day of data');
ok('CDS: path units and associations are noted',c.notes.some(n=>/currency_code is not a fixed value/.test(n))&&c.notes.some(n=>/network: Association skipped/.test(n)));
ok('unknown units are noted, not passed on',schemaFrom('entity E { key id : Integer; w : Decimal @Measures.Unit: \'furlong\'; }').notes.some(n=>/"furlong" is not a UCUM code/.test(n)));

// the output drops into a Data Package that merge.js accepts
for(const[r,label]of/** @type {[import('./schema-from.js').SchemaResult,string][]} */ ([[x,'CSDL'],[c,'CDS']])){let err='';
  try{checkPackage({resources:[{name:'a',data:[],'x-retrieved':'2026-01-01','x-map':{key:'/id',fields:{elevation:'/e'}}},
    {name:r.name,path:'out.json',schema:r.schema,'x-merge':{from:['a']}}]})}catch(e){err=/** @type {Error} */ (e).message}
  ok(label+' output passes checkPackage as the merged resource',!err,err)}
console.log(fails?fails+' FAILED':'ALL PASSED');process.exit(fails?1:0);
