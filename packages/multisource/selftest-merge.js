#!/usr/bin/env node
/// <reference types="node" />
// Self-test for merge.js (Data Package input, mapping, UCUM units, survivorship, statements, PROV-O, report) and
// validate.js, then the merged example page in a browser.
// Usage: node selftest-merge.js   (needs Playwright, like selftest.js)
const path=require('path'),fs=require('fs'),os=require('os'),url=require('url'),cp=require('child_process');
// Page-side globals used inside page.evaluate callbacks (serialized, run in the browser); declared only so the type checker knows them.
/** @type {any} */ var document;
/** @type {any} */ var window;
/** @type {any} */ var closeDetail;
/** @type {any} */ var openDetail;
/** @type {any} */ var openSrcView;
/** @type {any} */ var toggleCmp;
const {merge,convert,unit,parseCSV,checkPackage}=/** @type {any} */ (require('./merge.js'));
const {validate}=require('../table/validate.js');
const {build}=require('../table/build.js');
let fails=0;const ok=(/** @type {string} */ name,/** @type {any} */ cond,info='')=>{console.log((cond?'PASS ':'FAIL ')+name+(info?'  ('+info+')':''));if(!cond)fails++};
const near=(/** @type {any} */ a,/** @type {any} */ b,e=1e-6)=>Math.abs(a-b)<=e;
const throws=(/** @type {any} */ f,/** @type {any} */ re)=>{try{f();return false}catch(e){return re.test(/** @type {Error} */ (e).message)}};

// value rules (a field's constraints)
{const C=require('./constraints.js'),on=(/** @type {string} */ type,/** @type {any} */ constraints,/** @type {any[]} */ vals)=>{const f=/** @type {any} */ (C.checker({type,constraints}));return vals.map(v=>f(v).length).join('')};
ok('rules: limits, with unit rounding noise allowed',on('number',{minimum:0,maximum:914.4},[-1,0,914.4000000000001,914.5,null])==='10010'&&on('integer',{exclusiveMinimum:0,exclusiveMaximum:3},[0,1,3])==='101');
ok('rules: dates and date-times',on('date',{minimum:'2026-01-01'},['2025-12-31','2026-01-01'])==='10'&&on('datetime',{maximum:'2026-01-01T12:00:00'},['2026-01-01T12:00:00Z','2026-01-01T12:00:01'])==='01');
ok('rules: length, whole-value pattern and allowed values',on('string',{minLength:2,maxLength:3},['a','é😀','abcd'])==='101'&&on('string',{pattern:'a|ab'},['ab','abc','xab'])==='011'&&on('string',{pattern:'.{2}'},['é😀'])==='0'&&on('string',{enum:['x','y']},['x','z','—'])==='010'&&on('number',{enum:[1,2]},[1,3])==='01'&&on('array',{maxLength:1},[['a'],['a',{v:'b'}],[]])==='010');
const P=(/** @type {any} */ type,/** @type {any} */ constraints)=>C.problems({type,constraints}).join('; ');
ok('rules: what is wrong with them is said',/does not apply to a string field/.test(P('string',{minimum:1}))&&/not a rule the merge checks/.test(P('array',{jsonSchema:{}}))&&/must be a number/.test(P('number',{maximum:'big'}))&&/not a valid regular/.test(P('string',{pattern:'('}))&&/whole number/.test(P('string',{minLength:-1}))&&!P('string',{pattern:'\\-',required:true}));
const pkg=()=>({resources:[{name:'a',title:'A',data:[{id:'1',h:3000,k:['x'],n:'N'},{id:'2',h:9000,k:['x','y'],n:'N'},{id:'3',k:['x']}],'x-retrieved':'2026-01-01','x-map':{key:'/id',fields:{h:{from:'/h',unit:'[ft_i]'},k:'/k',n:'/n'}}},
  {name:'b',title:'B',data:[{id:'1',h:-1,k:['z']},{id:'2',h:-2}],'x-retrieved':'2026-01-01','x-map':{key:'/id',fields:{h:'/h',k:'/k'}}},
  {name:'t',path:'t.json',schema:{primaryKey:'id',fields:[{name:'id'},{name:'h',type:'number',unit:'m',constraints:{minimum:0,maximum:914.4}},{name:'k',type:'array',constraints:{maxLength:1}},{name:'n',constraints:{required:true,unique:true}},{name:'half',type:'number','x-formula':'{h} / 2',constraints:{maximum:1000}}]},
   'x-merge':{from:['a','b'],survivorship:{fields:{k:{combine:'union'}}},deprecated:[{source:'b',field:'h',key:'2',reason:'typo'}]}}]});
const r=merge(pkg()),J=JSON.stringify;
ok('rules: a source value is checked after conversion and reported with its source, row and original',J(r.report.sources.a.issues)===J({'h: above the maximum 914.4':{count:1,samples:['2743.2 (given as 9000)'],field:'h',keys:['2']}}),J(r.report.sources.a.issues));
ok('rules: a deprecated value is not reported again',J(r.report.sources.b.issues)===J({'h: below the minimum 0':{count:1,samples:[-1],field:'h',keys:['1']}}),J(r.report.sources.b.issues));
const m=r.report.issues;
ok('rules: computed, combined, required and unique are reported with the merged table',Object.keys(m).join('|')==='k: more than 1 item|half: above the maximum 1000|n: repeated, but values must be unique|n: required, but the row has no value'&&m['k: more than 1 item'].count===2&&m['half: above the maximum 1000'].keys[0]==='2'&&m['n: repeated, but values must be unique'].keys.join()==='2',J(m));
const bare=pkg();for(const f of/** @type {any[]} */ (/** @type {any} */ (bare.resources[2]).schema.fields))delete f.constraints;const q=merge(bare);
ok('rules: they change no value',J(q.rows)===J(r.rows)&&!Object.keys(q.report.issues).length);
const bad=pkg();/** @type {any} */ (bad.resources[2]).schema.fields[0].constraints={minimum:1};
ok('rules: a wrong rule stops the merge with its field',throws(()=>merge(bad),/field id: constraints\.minimum does not apply to a string field/))}

// the output drops into a Data Package that merge.js accepts
{const sf=require('../feed/schema-from.js').schemaFrom,sd=path.join(__dirname,'..','..','examples','schema-from');
for(const[r,label]of/** @type {[any,string][]} */ ([[sf(fs.readFileSync(path.join(sd,'stations.xml'),'utf8')),'CSDL'],[sf(fs.readFileSync(path.join(sd,'stations.cds'),'utf8')),'CDS']])){let err='';
  try{checkPackage({resources:[{name:'a',data:[],'x-retrieved':'2026-01-01','x-map':{key:'/id',fields:{elevation:'/e'}}},
    {name:r.name,path:'out.json',schema:r.schema,'x-merge':{from:['a']}}]})}catch(e){err=/** @type {Error} */ (e).message}
  ok('schema-from '+label+' output passes checkPackage as the merged resource',!err,err)}}
// the table reads merged data only through the feed: feed() + view read back by fromFeed give the same spec and rows
{const {parseFeed}=require('../feed/feed.js'),{fromFeed}=require('../table/from-feed.js'),ex=path.join(__dirname,'..','..','examples');
 const canon=(/** @type {any} */ v)=>JSON.stringify(v,(_,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])):x);
 for(const d of['multisource','feed']){const pk=JSON.parse(fs.readFileSync(path.join(ex,d,'datapackage.json'),'utf8')),r=merge(pk,{baseDir:path.join(ex,d)});
  const f=r.feed(),back=fromFeed(parseFeed(f.files,f.sets[0]),r.view);
  ok(`feed round trip (${d}): spec and rows the same as merge() gives`,canon(back.spec)===canon(r.spec)&&canon(back.rows)===canon(r.rows))}
 // sources given as feeds: key, field mapping and units from $metadata; schema from the first feed
 const pk=JSON.parse(fs.readFileSync(path.join(ex,'feed','datapackage.json'),'utf8')),r=merge(pk,{baseDir:path.join(ex,'feed')});
 const by=Object.fromEntries(r.rows.map((/** @type {any} */ x)=>[x.id,x])),B=r.package.resources.find((/** @type {any} */ x)=>x.name==='site-b');
 ok('feed sources: schema from the first feed, titles from names',r.package.resources[2].schema.fields.map((/** @type {any} */ f)=>f.title).join()==='Id,Name,Elevation,Temp Mean,Opened'&&r.package.resources[2].schema.primaryKey.join()==='id');
 ok('feed sources: key and same-name fields mapped (case and _ ignored), units from Measures.Unit',B['x-map'].key==='/Id'&&B['x-map'].fields.temp_mean.from==='/TempMean'&&B['x-map'].fields.temp_mean.unit==='[degF]'&&!('opened' in B['x-map'].fields));
 ok('feed sources: values converted and merged (43.7 °F = 6.5 °C agree; 2200 ft vs 640 m disagree)',by['ST-001'].temp_mean===6.5&&by['ST-001'].status.startsWith('Verified')&&by['ST-003'].dis&&by['ST-003'].dis.elevation&&by['ST-004'].elevation===2256&&r.rows.length===4);
 ok('feed sources: x-fetch, x-retrieved and x-prov from the feed\'s @hdt.fetch and @hdt.provenance',B['x-fetch'].agent.name==='crawler'&&B['x-fetch'].captures.length===1&&B['x-retrieved']==='2026-12-03'&&B['x-prov']==='site-b/prov.jsonld#fetch-Stations');
 {const pv=JSON.stringify(r.prov());ok('feed sources: PROV-O has the fetch activity and links the crawler\'s own PROV-O',pv.includes('"rdfs:seeAlso":{"@id":"site-b/prov.jsonld#fetch-Stations"}')&&pv.includes('urn:hdt:agent:crawler@1.8.0'))}
 ok('feed sources: the input package is not changed',!pk.resources[1]['x-map']&&!pk.resources[2].schema);
 ok('feed sources: a missing feed names the source',throws(()=>merge({...pk,resources:[{...pk.resources[0],path:'nope/Stations.json'},...pk.resources.slice(1)]},{baseDir:path.join(ex,'feed')}),/source site-a: .*(ENOENT|no such)/));
}
// units: UCUM codes and common spellings
ok('kg to [lb_av]',near(convert(997,'kg','[lb_av]'),2198.0088,1e-3));
ok('[degF] to Cel, and the °F/°C spellings',near(convert(212,'[degF]','Cel'),100)&&near(convert(-40,'°C','°F'),-40));
ok('torque spellings map to UCUM',unit('ft·lb')==='[lbf_av].[ft_i]'&&near(convert(100,'lb·ft','Nm'),135.5818,1e-3));
ok('mph to km/h',near(convert(60,'mph','km/h'),96.56064));
ok('CSV with quotes, commas and newlines',JSON.stringify(parseCSV('a,b\n"x, ""y""",2\r\n"multi\nline",\n'))===JSON.stringify([{a:'x, "y"',b:'2'},{a:'multi\nline',b:''}]));
// static OData (#162): $metadata round-trips through schema-from.js; each set's JSON holds the rows with only declared properties
{const pk=JSON.parse(fs.readFileSync(path.join(__dirname,'..','..','examples','multisource','datapackage.json'),'utf8'));
 const res=merge(pk,{baseDir:path.join(__dirname,'..','..','examples','multisource')}),{toOData}=require('./odata.js'),{schemaFrom}=require('../feed/schema-from.js');
 const od=toOData(pk,res),T=pk.resources.find((/** @type {any} */ r)=>r['x-merge']);
 const back=schemaFrom(od.files['$metadata'],{format:'csdl',entity:T.name}).schema;
 const same=(/** @type {any[]} */ a,/** @type {any[]} */ b)=>JSON.stringify(a.map(f=>[f.name,f.type,f.unit||'',f.title||'']))===JSON.stringify(b.map(f=>[f.name,f.type,f.unit||'',f.title||'']));
 const FF=require('./odata.js').feedFields(T);
 ok('odata: $metadata round-trips through schema-from.js (schema fields plus the status field)',FF.some((/** @type {any} */ f)=>f.name==='status')&&same(FF,back.fields)&&back.primaryKey.join()===T.schema.primaryKey.join(),JSON.stringify(back.fields.map((/** @type {any} */ f)=>f.name+':'+f.type)));
 const sets=JSON.parse(od.files['index.json']).value.map((/** @type {any} */ v)=>v.name),m=JSON.parse(od.files[T.name+'.json']);
 const props=new Set(FF.map((/** @type {any} */ f)=>f.name));
 ok('odata: one set per source plus the merged table, rows with declared properties only',sets.length===1+T['x-merge'].from.length&&m['@odata.context']==='$metadata#'+T.name&&m.value.length===res.rows.length&&m.value.every((/** @type {any} */ r)=>Object.keys(r).every(k=>props.has(k)||k.includes('@hdt.'))),sets.join());
 const b=JSON.parse(od.files['network_b.json']).value,st1=b.find((/** @type {any} */ r)=>r.id==='ST-001');
 ok('odata: a source set holds that source\'s converted values',!!st1&&st1.elev===1219&&b.some((/** @type {any} */ r)=>r['temp@hdt.deprecated']),JSON.stringify(st1));
 const cli=cp.execFileSync(process.execPath,[path.join(__dirname,'..','..','merge.js'),path.join(__dirname,'..','..','examples','multisource','datapackage.json'),'--odata',fs.mkdtempSync(path.join(os.tmpdir(),'hdt-od-'))]).toString();
 ok('merge.js --odata writes the files',/OData: \$metadata, index\.json and 3 entity sets/.test(cli),cli.split('\n').pop()||'');
 ok('odata: the merged set carries provenance annotations and links its PROV-O',m['@hdt.meta'].sourceIds['network-a']==='Network A'&&m.value.some((/** @type {any} */ r)=>r['elev@hdt.claims']&&r['elev@hdt.disagree']&&r['@hdt.sources']&&r['@hdt.statusNote'])&&JSON.parse(toOData(pk,res,{provenance:'prov.jsonld'}).files[T.name+'.json'])['@hdt.provenance']==='prov.jsonld')}
// CSV dialects (#156): a guessed semicolon or tab, a given delimiter and quote, no header row; a broken quote and a missing file say where
ok('CSV: semicolon and tab files are read without a dialect',JSON.stringify(parseCSV('a;b\n1,5;x\n'))==='[{"a":"1,5","b":"x"}]'&&JSON.stringify(parseCSV('a\tb\n1\t2\n'))==='[{"a":"1","b":"2"}]');
ok('CSV: dialect delimiter, quoteChar and header:false',JSON.stringify(parseCSV("a|b\n'x|y'|2\n",{delimiter:'|',quoteChar:"'"}))==='[{"a":"x|y","b":"2"}]'&&JSON.stringify(parseCSV('1,2\n3,4\n',{header:false}))==='[{"1":"1","2":"2"},{"1":"3","2":"4"}]');
ok('CSV: an unterminated quote is an error with its line',throws(()=>parseCSV('id,name\nS1,ok\n"S2,x\nS3,y\n'),/line 3 is never closed/));
{const d=fs.mkdtempSync(path.join(os.tmpdir(),'hdt-csv-')),pk=JSON.parse(fs.readFileSync(path.join(__dirname,'..','..','examples','multisource','datapackage.json'),'utf8'));
 for(const f of fs.readdirSync(path.join(__dirname,'..','..','examples','multisource')))if(/\.(json|csv)$/.test(f)&&f!=='datapackage.json')fs.copyFileSync(path.join(__dirname,'..','..','examples','multisource',f),path.join(d,f));
 const b=pk.resources.find((/** @type {any} */ r)=>/\.csv$/.test(String(r.path)));
 ok('merge: a missing source file names the source',throws(()=>merge(pk,{baseDir:path.join(d,'nowhere')}),new RegExp('source '+pk.resources.find((/** @type {any} */ r)=>r.path).name+' \\(.*\\): file not found')));
 fs.writeFileSync(path.join(d,b.path),fs.readFileSync(path.join(d,b.path),'utf8').replace(/,/g,';'));
 const res=merge(pk,{baseDir:d});ok('merge: a semicolon CSV source maps like the comma one',res.report.sources[b.name].matched===4,JSON.stringify(res.report.sources[b.name]).slice(0,200));
 fs.writeFileSync(path.join(d,b.path),'"broken\n');ok('merge: a broken CSV source names the source and line',throws(()=>merge(pk,{baseDir:d}),new RegExp('source '+b.name+' \\('+b.path.replace('.','\\.')+'\\): CSV: a quote opened on line 1')))}

// the example: two sources, different names, formats and units
const dir=path.join(__dirname,'..','..','examples','multisource'),pkg=JSON.parse(fs.readFileSync(path.join(dir,'datapackage.json'),'utf8'));
const res=merge(pkg,{baseDir:dir,now:'2026-12-13T00:00:00Z'}),{spec,rows,report}=res;
const by=Object.fromEntries(rows.map((/** @type {any} */ r)=>[r.id,r]));
ok('one row per station across both sources',rows.length===5&&by['ST-005']&&by['ST-003']);
ok('renamed, value-mapped and converted fields',by['ST-002'].kind==='Automatic'&&by['ST-003'].kind==='Manual'&&near(by['ST-001'].wind,22.85,0.01)&&by['ST-005'].elev===466);
ok('higher-priority source wins; the other value is a normal-rank statement and a disagreement',
  by['ST-001'].elev===1200&&by['ST-001'].claims.elev.map((/** @type {any} */ c)=>c.rank+':'+c.value).join()==='preferred:1200,normal:1219'&&by['ST-001'].dis.elev.length===2&&by['ST-001'].disShown.elev==='Network A');
ok('values within tolerance share one statement with two references',by['ST-002'].claims.temp.length===1&&by['ST-002'].claims.temp[0].refs.length===2&&!by['ST-002'].dis);
const r0=by['ST-001'].claims.elev[1].refs[0];
ok('references: source id, record id, original field and value, retrieved date',r0.source==='network-b'&&r0.record==='st-001'&&r0.field==='/elevation_ft'&&r0.original==='4000'&&r0.retrieved==='2026-12-03');
const t4=by['ST-004'].claims.temp;
ok('deprecated values keep their reason, never win and never count as a disagreement',t4.length===2&&t4[1].rank==='deprecated'&&/direct sun/.test(t4[1].reason)&&by['ST-004'].temp===13.4&&!by['ST-004'].dis&&report.deprecated===1);
ok('per-field priority overrides the source priority',by['ST-001'].claims.wind[0].refs[0].source==='network-b');
ok('status: verified, disagree, single source',by['ST-002'].status==='Verified (2 sources)'&&by['ST-001'].status==='Sources disagree'&&by['ST-003'].status==='Single source'&&/Elevation/.test(by['ST-001'].note));
ok('blank values: null for numbers, no statements',by['ST-003'].wind===null&&!by['ST-003'].claims.wind);
ok('row sources and Last Checked',by['ST-001'].src.map((/** @type {any} */ s)=>s.id).join()==='network-a,network-b'&&by['ST-001'].chk==='2026-12-03'&&by['ST-003'].chk==='2026-12-01');
{const F=require('./merge.js').sourceFields([{v:{a:null,b:'',o:null,l:[]}},{v:{a:1,b:'',o:{x:'y'},l:[1,2]}}],['']);
 ok('source fields: count, first sample and type; always blank ones count 0, an object that is null is not one',JSON.stringify(F)==='[{"field":"/a","count":1,"sample":1,"type":"number"},{"field":"/b","count":0,"sample":null},{"field":"/l","count":1,"sample":"[2 items]","type":"array"},{"field":"/o/x","count":1,"sample":"y","type":"string"}]',JSON.stringify(F));}
ok('unmapped source fields are reported, ignored ones are not',report.sources['network-a'].unmapped.map((/** @type {any} */ u)=>u.field).join()==='/owner'&&!report.sources['network-b'].unmapped.length);
ok('spec: columns from the schema, status and sources added, source ids in meta',spec.cols.map((/** @type {any} */ c)=>c.k).join()==='id,name,status,kind,elev,temp,wind,chill,src'&&spec.cols[4].int===1&&spec.meta.sources['Network B']==='2026-12-03'&&spec.meta.sourceIds['network-b']==='Network B');
ok('units: UCUM codes shown as symbols, a title that already has the unit is left alone',spec.cols.find((/** @type {any} */ c)=>c.k==='elev').unit==='m'&&spec.cols.find((/** @type {any} */ c)=>c.k==='temp').unit==='°C'&&spec.cols.find((/** @type {any} */ c)=>c.k==='wind').unit==='km/h'&&
  require('./merge.js').symbol('[mi_i]/h')==='mph'&&require('./merge.js').symbol('1')===''&&require('./merge.js').symbol('lb')==='lb');
{const {parseFormula,evalFormula,checkPackage}=/** @type {any} */ (require('./merge.js'));
 ok('formula field: computed after the merge from the shown values, rounded, with a statement naming its inputs',by['ST-001'].chill===2.7&&by['ST-001'].claims.chill[0].formula.includes('{wind}')&&by['ST-001'].claims.chill[0].inputs.join()==='temp,wind');
 ok('formula field: blank when an input is blank',by['ST-003'].chill===null&&!by['ST-003'].claims.chill);
 ok('formula parser: precedence, power is right-associative, functions, unary minus',evalFormula(parseFormula('1 + 2 * 3 ^ 2 ^ 1 - -{a} / 2').ast,{a:4})===21&&evalFormula(parseFormula('max(1, {a}, round(2.345, 2))').ast,{a:-1})===2.35);
 ok('formula parser runs no code',throws(()=>parseFormula('constructor(1)'),/unknown function/)&&throws(()=>parseFormula('{a}; 1'),/can't read/)&&throws(()=>parseFormula('(1'),/expected/));
 const bad=JSON.parse(JSON.stringify(pkg)),fs2=bad.resources.find((/** @type {any} */ r)=>r['x-merge']).schema.fields;
 fs2.find((/** @type {any} */ f)=>f.name==='elev')['x-formula']='{chill} + {nope}';fs2.find((/** @type {any} */ f)=>f.name==='chill')['x-formula']='{temp} *';bad.resources[0]['x-map'].fields.chill='/x';
 let m='';try{checkPackage(bad)}catch(x){m=/** @type {Error} */ (x).message}
 ok('checkPackage: formula errors (unknown field, later field, syntax, also mapped)',/\{nope\} is not a field/.test(m)&&/\{chill\} must come before elev/.test(m)&&/x-formula: unexpected end/.test(m)&&/maps chill, which is a formula field/.test(m),m)}
ok('statements say why the shown value won',by['ST-001'].claims.elev[0].why==='priority'&&by['ST-002'].claims.name[0].why==='agree'&&by['ST-003'].claims.name[0].why==='single'&&!by['ST-001'].claims.elev[1].why);
ok('merged output passes validation',validate(spec,rows).errors.length===0,validate(spec,rows).errors.join('; '));
const P=res.prov(),G=P['@graph'],byId=Object.fromEntries(G.map((/** @type {any} */ x)=>[x['@id'],x]));
const cell=byId['urn:hdt:cell:stations:ST-001:elev'],val=byId['urn:hdt:value:network-a:ST-001:elev'];
ok('PROV-O: run used both sources; cell generated by the run and derived from the preferred value',
  P['@context'].prov==='http://www.w3.org/ns/prov#'&&G.some((/** @type {any} */ x)=>x['@type']==='prov:Activity'&&x['prov:used'].length===2)&&cell['prov:value']===1200&&cell['prov:wasDerivedFrom'][0]['@id']===val['@id']);
ok('PROV-O: value derived from its record, which had the source as primary source; deprecated value invalidated',
  byId[val['prov:wasDerivedFrom']['@id']]['prov:hadPrimarySource']['@id']==='urn:hdt:source:network-a'&&!!byId['urn:hdt:value:network-b:st-004:temp']['prov:invalidatedAtTime']);

ok('PROV-O: a formula cell is derived from its input cells',byId['urn:hdt:cell:stations:ST-001:chill']['prov:wasDerivedFrom'].map((/** @type {any} */ x)=>x['@id']).join()==='urn:hdt:cell:stations:ST-001:temp,urn:hdt:cell:stations:ST-001:wind'&&!!byId['urn:hdt:cell:stations:ST-001:chill']['hdt:formula']);
{const src=byId['urn:hdt:source:network-a'],f=byId[src['prov:wasGeneratedBy']['@id']],ag=byId[f['prov:wasAssociatedWith']['@id']];
ok('PROV-O: x-fetch is a fetch activity by a software agent that used the endpoint and generated the source',
  f['@type']==='prov:Activity'&&f['prov:used'][0]['@id']==='https://example.org/network-a/v1/stations'&&f['hdt:method']==='GET /v1/stations'&&
  f['prov:startedAtTime']['@value']==='2026-12-01T06:00:00Z'&&ag['@type'].includes('prov:SoftwareAgent')&&ag['rdfs:label']==='station-export 1.4.0'&&
  !byId['urn:hdt:source:network-b']['prov:wasGeneratedBy']);
const bad=JSON.parse(JSON.stringify(pkg));bad.resources[0]['x-fetch']={agent:{},endpoints:'x',startedAt:'yesterday'};
let pr='';try{checkPackage(bad)}catch(e){pr=/** @type {Error} */ (e).message}
ok('checkPackage reports a bad x-fetch',/x-fetch.agent needs a name/.test(pr)&&/endpoints must be a list/.test(pr)&&/startedAt must be an ISO/.test(pr),pr)}

// rules on inline resources
/** @returns {any} */
const base=()=>({resources:[
  {name:'old',title:'Old',data:[{k:'1',w:'1,000 kg',c:'R'},{k:'x'}],'x-retrieved':'2025-01-01','x-map':{key:'/k',fields:{w:{from:'/w',unit:'kg'},c:{from:'/c',map:{R:'Red'}}}}},
  {name:'new',title:'New',data:{A:{w:2205,c:'B'}},'x-retrieved':'2026-06-01','x-map':{key:{from:'@key',lookup:'ids'},fields:{w:{from:'/w',unit:'lb'},c:{from:'/c',map:{R:'Red'}}}}},
  {name:'third',title:'Third',data:[{k:1,w:1000}],'x-retrieved':'2026-01-01','x-map':{key:'/k',fields:{w:{from:'/w',unit:'kg'}}}},
  {name:'ids',data:{A:1},'x-lookup':{}},
  {name:'out',path:'out.json',schema:{fields:[{name:'id',type:'integer'},{name:'w',type:'number',unit:'kg'},{name:'c',type:'string'}],primaryKey:['id']},'x-merge':{from:['old','new']}}]});
const out=(/** @type {any} */ m)=>m.resources.find((/** @type {any} */ r)=>r.name==='out')['x-merge'];
let r=merge(base());
// boolean fields: default spellings, Table Schema trueValues/falseValues, and the bool column flag
{const bp={resources:[{name:'s',data:[{k:1,a:'Yes',b:'Ja'},{k:2,a:'n',b:'Nein'},{k:3,a:'maybe',b:'yes'}],'x-retrieved':'2026-01-01','x-map':{key:'/k',fields:{a:{from:'/a'},b:{from:'/b'}}}},
  {name:'out',path:'out.json',schema:{fields:[{name:'id',type:'integer'},{name:'a',type:'boolean'},{name:'b',type:'boolean',trueValues:['Ja'],falseValues:['Nein']}],primaryKey:['id']},'x-merge':{from:['s']}}]};
 const br=merge(bp),by=Object.fromEntries(br.rows.map((/** @type {any} */ x)=>[x.id,x]));
 ok('boolean: yes/no spellings read as true/false; others are a value problem',by[1].a===true&&by[2].a===false&&by[3].a!==true&&by[3].a!==false);
 ok('boolean: trueValues/falseValues replace the default spellings',by[1].b===true&&by[2].b===false&&by[3].b!==true);
 ok('boolean fields become bool columns',br.spec.cols.find((/** @type {any} */ c)=>c.k==='a').bool===1)}
ok('numbers in text parse; lookup resources and @key join',r.rows.length===1&&r.rows[0].w===1000&&!!r.rows[0].dis.w);
ok('unmatched keys and unmapped values are reported',r.report.sources.old.unmatchedCount===1&&r.report.sources.new.issues['c: value not in map'].count===1);
let m=base();out(m).survivorship={rules:['recency']};r=merge(m);
ok('recency rule picks the latest fetch',near(r.rows[0].w,1000.17,0.01)&&r.rows[0].disShown.w==='New');
m=base();m.resources[0]['x-priority']=20;m.resources[1]['x-priority']=10;r=merge(m);
ok('source priority: lower number wins',r.rows[0].disShown.w==='New');
m=base();m.resources[1]['x-priority']=10;out(m).survivorship={fields:{w:{priority:{old:1}}}};r=merge(m);
ok('per-field priority overrides the source priority',r.rows[0].disShown.w==='Old');
m=base();m.resources[0]['x-staleDays']=30;r=merge(m);
ok('per-source staleness: a stale value loses to a fresh one, and its reference says stale',r.rows[0].disShown.w==='New'&&r.rows[0].claims.w[0].why==='fresh'&&r.rows[0].claims.w[1].refs[0].stale===true);
m=base();out(m).from=['new','old','third'];out(m).survivorship={rules:['majority','priority']};r=merge(m);
ok('majority rule: the value two sources agree on wins',r.rows[0].w===1000&&r.rows[0].claims.w[0].refs.length===2);
m=base();out(m).from=['third','old'];out(m).survivorship={rules:['completeness']};m.resources[2].data[0].w=999;r=merge(m);
ok('completeness rule: the source with more values for the row wins',r.rows[0].disShown.w==='Old');
m=base();m.resources[1]['x-priority']=10;m.resources[1].data.A.c='R';out(m).survivorship={classes:{field:'c',values:{Red:{priority:{old:1}}}}};r=merge(m);
ok('per-class rules: the row\'s class (resolved first) picks its own priorities',r.rows[0].c==='Red'&&r.rows[0].disShown.w==='Old');
m=base();m.resources[1]['x-priority']=10;m.resources[1].data.A.c='R';out(m).survivorship={fields:{w:{priority:{new:1}}},classes:{field:'c',values:{Red:{priority:{old:1}}}}};r=merge(m);
ok('per-class rules: a field rule is more specific than a class rule',r.rows[0].disShown.w==='New');
m=base();m.resources[1]['x-priority']=10;m.resources[1].data.A.c='R';out(m).survivorship={fields:{w:{priority:{new:1}}},classes:{field:'c',values:{Red:{fields:{w:{priority:{old:1}}}},Blue:{priority:{new:1}}}}};r=merge(m);
ok('per-class rules: a field rule within the class wins over everything; other classes don\'t apply',r.rows[0].disShown.w==='Old');
ok('per-class rules are checked',throws(()=>{const m=base();out(m).survivorship={classes:{field:'nope',values:{Red:{rules:['vote'],fields:{zz:{}}}}}};merge(m)},/classes: needs field.*\n.*classes\.values\.Red: unknown rule "vote".*\n.*classes\.values\.Red\.fields\.zz: not a field/s));
ok('per-class rules: the class field can\'t be a formula field',throws(()=>{const m=base();const o=m.resources.find((/** @type {any} */ r)=>r.name==='out');o.schema.fields.push({name:'k2',type:'number','x-formula':'{w} * 2'});out(m).survivorship={classes:{field:'k2',values:{}}};merge(m)},/class field can't be a formula field/));
m=base();m.resources[0]['x-trust']=0.9;m.resources[1]['x-trust']=0.6;out(m).survivorship={rules:['trust']};r=merge(m);
ok('trust rule without decay: the most trusted source wins',r.rows[0].disShown.w==='Old');
m=base();m.resources[0]['x-trust']=0.9;m.resources[1]['x-trust']=0.6;out(m).survivorship={rules:['trust'],decay:{halfLifeDays:365}};r=merge(m);
ok('trust decay: an old, trusted value loses to a newer, less trusted one once its trust has decayed',r.rows[0].disShown.w==='New');
m=base();m.resources[0]['x-trust']=0.9;m.resources[1]['x-trust']=0.6;out(m).survivorship={rules:['trust'],decay:{halfLifeDays:365,min:0.8}};r=merge(m);
ok('trust decay: min keeps a floor under the decayed trust',r.rows[0].disShown.w==='Old');
m=base();out(m).survivorship={rules:['trust'],decay:{halfLifeDays:3650},fields:{w:{trust:{old:0.9,new:0.6}}}};r=merge(m);
ok('trust decay: a field trust map overrides x-trust; a slow half-life keeps the trusted source',r.rows[0].disShown.w==='Old');
ok('trust settings are checked',throws(()=>{const m=base();m.resources[0]['x-trust']=2;out(m).survivorship={decay:{},trust:{zz:0.5}};merge(m)},/x-trust must be a number from 0 to 1.*\n.*trust: "zz" is not a source.*\n.*decay needs halfLifeDays/s));
ok('package errors are listed',throws(()=>{const m=base();m.resources[0]['x-retrieved']='today';out(m).survivorship={rules:['vote']};merge(m)},/x-retrieved must be.*\n.*unknown rule "vote"/s));
ok('every source needs a unique name (its id)',throws(()=>{const m=base();m.resources[1].name='old';merge(m)},/duplicate name/)&&throws(()=>{const m=base();m.resources[1].name='New Source';merge(m)},/name is required/));
ok('mapping errors are listed',throws(()=>{const m=base();m.resources[0]['x-map'].fields.w={from:'w',unit:'kg'};m.resources[0]['x-map'].fields.z='/z';out(m).deprecated=[{source:'old',field:'w'}];merge(m)},/not a JSON Pointer.*\n.*"z", which is not a field.*\n.*give a reason/s));

// validate.js
const v=validate({title:'t',config:{idCols:['a','zz']},cols:[{k:'a',l:'A',n:1},{k:'a',l:'B'}]},[{a:'5'},{a:null,claims:{a:[{value:1,rank:'best',refs:[]}]}}]);
ok('validation names each problem',v.errors.some(e=>/duplicate k/.test(e))&&v.errors.some(e=>/"zz" is not a column/.test(e))&&v.errors.some(e=>/row 0.*a must be a number/.test(e))&&v.errors.some(e=>/row 1.*claims/.test(e)),v.errors.join('; '));

const vt=validate({title:'t',config:{idCols:['a'],toggles:[{label:'ok',filter:{col:'a',present:true},columns:['a']},{label:'x',filter:{col:'a'}},{label:'y',columns:['zz']},{label:'z',filter:{match:'1'}}]},cols:[{k:'a',l:'A',sel:1}]},[{a:'5'}]);
ok('validation checks toggle filters and columns',vt.errors.some(e=>/toggles\[1\].filter: give a match/.test(e))&&vt.errors.some(e=>/toggles\[3\].filter: needs a col/.test(e))&&vt.warnings.some(e=>/toggles\[2\].columns: "zz"/.test(e))&&!vt.errors.some(e=>/toggles\[0\]/.test(e)),vt.errors.concat(vt.warnings).join('; '));

// in the page: statements in the details panel, per-column shown source in the tooltip
(async()=>{
 const pw=require('playwright');
 const file=path.join(fs.mkdtempSync(path.join(os.tmpdir(),'hdt-merge-')),'stations.html');fs.writeFileSync(file,build(spec,rows));
 const browser=await pw[/** @type {'chromium'|'firefox'|'webkit'} */ (process.env.HDT_BROWSER||'chromium')].launch(),page=await browser.newPage(),errors=/** @type {string[]} */ ([]);
 page.on('pageerror',(/** @type {any} */ e)=>errors.push(e.message));page.on('console',(/** @type {any} */ m)=>{if(m.type()==='error')errors.push(m.text())});
 await page.goto(url.pathToFileURL(file).href);
 ok('page loads without errors',!errors.length,errors.join('; '));
 ok('disagreement tooltip names the shown source',await page.evaluate(()=>/Shown: Network A 1,?200/.test(document.querySelector('#t td.dis').title)));
 ok('header shows the unit once, with Unit in its tooltip',await page.evaluate(()=>{const th=[...document.querySelectorAll('#t thead tr.h th')].find((/** @type {any} */ x)=>/^Elevation/.test(x.textContent));return /^Elevation \(m\)/.test(th.textContent)&&/Unit: m/.test(th.title)}));
 await page.evaluate(()=>openDetail('ST-001'));
 let t=await page.locator('#detail').innerText();
 ok('details show each statement with its references, and the unit',/Elevation \(m\)\s+≠?1,200 m/.test(t)&&/✓ 1,200\s+Network A #ST-001 elev_m = 1200 \(2026-12-01\)/.test(t)&&/· 1,219\s+Network B #st-001 elevation_ft = 4000 \(2026-12-03\)/.test(t),t.slice(0,300));
 ok('details show how a formula field is computed',/Wind Chill \(°C\)\s+2\.7 °C\s+✓ 2\.7 \(computed: round\(13\.12 \+ 0\.6215 \* Mean Temperature/.test(t),t.slice(t.indexOf('Wind Chill'),t.indexOf('Wind Chill')+120));
 await page.evaluate(()=>openDetail('ST-004'));t=await page.locator('#detail').innerText();
 ok('deprecated values show struck through with the reason',/✗ 16\.4 \(deprecated: Sensor sat in direct sun/.test(t)&&await page.evaluate(()=>!!document.querySelector('#detail .cl.deprecated s')),t.slice(0,300));
 await page.evaluate(()=>{closeDetail();toggleCmp('ST-001',true);toggleCmp('ST-002',true);document.getElementById('cmpgo').click()});
 t=await page.locator('#cmpm .cbox').innerText();
 ok('compare shows statements under each value',/✓ 1,200\s+Network A #ST-001 elev_m = 1200/.test(t)&&await page.locator('#cmpst').isChecked(),t.slice(0,200));
 await page.locator('#cmpst').uncheck();t=await page.locator('#cmpm .cbox').innerText();
 ok('compare statements can be turned off',!/elev_m = 1200/.test(t)&&/1,200/.test(t));
 await page.evaluate(()=>document.getElementById('cmpm').classList.remove('open'));
 {const[dl]=await Promise.all([page.waitForEvent('download'),page.evaluate(()=>document.getElementById('json').click())]);
  const j=JSON.parse(fs.readFileSync(await dl.path(),'utf8')),r1=j.find((/** @type {any} */ r)=>r.Station==='ST-001'),st=r1&&r1.Statements&&r1.Statements['Elevation (m)'];
  ok('JSON export includes statements with source titles',!!st&&st[0].rank==='preferred'&&st[0].refs[0].sourceTitle==='Network A'&&st[1].refs[0].field==='/elevation_ft',JSON.stringify(r1).slice(0,300))}
  await page.evaluate(()=>{document.getElementById('cmpm').classList.remove('open');openDetail('ST-001')});
 await page.click('#detail [data-a="srcv"]');
 t=await page.locator('#cmpm .cbox').innerText();
 {const elev=t.split('\n').find((/** @type {any} */ l)=>/^Elevation/.test(l))||'';
  ok('source values: fields × sources, the shown value, original text and why',/Network A\s+2026-12-01/.test(t)&&/Network B\s+2026-12-03/.test(t)&&/✓ 1,200/.test(elev)&&/1,219 \(4000\)/.test(elev)&&/Source priority → Network A/.test(elev)&&/All sources agree/.test(t),elev)}
 await page.locator('#srcvdiff').check();t=await page.locator('#cmpm tbody').innerText();
 ok('source values: only fields where sources differ',/^Elevation/.test(t)&&!/^Name/m.test(t)&&t.trim().split('\n').length===1,t);
 await page.evaluate(()=>openSrcView('ST-004'));t=await page.locator('#cmpm tbody').innerText();
 ok('source values: a deprecated value is struck through with its reason, even when the rest agree',/Mean Temperature[^\n]*✗ 16\.4/.test(t.replace(/\n(?!Mean|Elev|Wind|Name|Kind|Station)/g,' '))&&/direct sun/.test(t)&&/Other values deprecated/.test(t),t);
 // data management page
 {const {manage}=require('./manage.js'),mf=path.join(path.dirname(file),'manage.html');fs.writeFileSync(mf,manage(pkg,res,{tableHref:'stations.html'}));
  await page.goto(url.pathToFileURL(mf).href);
  const txt=(/** @type {any} */ sel)=>page.locator(sel).innerText();
  const src=await txt('#t-sources'),map=await txt('#t-mapping'),un=await txt('#t-unmapped'),con=await txt('#conflicts'),dep=await txt('#t-deprecated');
  ok('manage: sources with priority, fetch info, records and matches',/network-a\s+Network A\s+10\b/.test(src)&&/station-export 1\.4\.0 · GET \/v1\/stations/.test(src)&&/network-b[\s\S]*not recorded/.test(src),src.slice(0,300));
  ok('manage: field mapping (fields × sources) with rows filled, and formulas',/\/elevation_ft · from \[ft_i\]\s+4 of 5 rows/.test(map)&&/Mean Wind[\s\S]*not mapped[\s\S]*3 of 5 rows/.test(map)&&/= round\(13\.12/.test(map),map.slice(0,400));
  ok('manage: field mapping shows column tags',/Mean Wind\s+wind\s+Flow · Its rules · Values\s+number · km\/h · 1 decimal\s+Weather/.test(map)&&/Kind\s+kind\s+Flow · Table rules · Values\s+string\s+Site/.test(map),map.slice(0,400));
  ok('manage: unmapped fields, conflicts with why, deprecated values with reason',/network-a\s+\/owner\s+4\s+Parks/.test(un)&&/1 value where sources disagree, in 1 row/.test(con)&&/Elevation\s+1\s+20%/.test(con)&&!await page.locator('#t-conflicts').count()&&/ST-004[\s\S]*Mean Temperature\s+Network B\s+16\.4\s+61\.5\s+Sensor sat in direct sun/.test(dep),con+' | '+dep);
  {const pv=(/** @type {string} */ q)=>'stations.html#provenance='+encodeURIComponent(q);
   ok('manage: a conflict count links to those values in the table',await page.locator('#t-byfield a').getAttribute('href')===pv('{"col":"elev","kind":"differ"}')&&await page.locator('#conflicts p a').getAttribute('href')===pv('{"kind":"differ"}'));
   const alone=manage(pkg,res);ok('manage: with no table page it keeps the list of conflicting values',/id="t-conflicts"[\s\S]*1,219/.test(alone)&&!/#provenance=/.test(alone));
   const inside=manage(pkg,res,{tableHref:'#table'});ok('manage: a copy inside the table page links as #table/provenance=',inside.includes('href="#table/provenance='))}
  ok('manage: links back to the table; no script errors',await page.evaluate(()=>document.querySelector('header a').getAttribute('href'))==='stations.html'&&!errors.length,errors.join('; '));
  // column flow: a lane per source with an example row's value after each step, the rules, the result; formulas; links
  {const flow=async()=>(await page.innerText('#flowbox .flow')).replace(/\s+/g,' ');
   await page.click('#field-elev a[href="#flow-elev"]');await page.waitForFunction(()=>/** @type {any} */ (document.getElementById('flowcol')).value==='elev');let t=await flow();
   ok('flow: a mapping row opens its column; each source\'s steps with the example value after each',await page.inputValue('#flowcol')==='elev'&&await page.inputValue('#flowrow')==='ST-001'&&/Network A fills 4 of 5 rows ✓ shown Source field \/elev_m 1200 Round to a whole number 1200/.test(t)&&/Network B fills 4 of 5 rows not shown Source field \/elevation_ft 4000 Convert unit ft → m 1219\.2 Round to a whole number 1219/.test(t),t);
   ok('flow: the rules, why the example\'s value won, and the shown value',/Source order: Network A, then Network B/.test(t)&&/Values within 1% count as the same/.test(t)&&/source priority Column Elevation integer · m 1,200 m$/.test(t),t);
   await page.selectOption('#flowcol','wind');t=await flow();ok('flow: a field\'s own priority; sources that do not give it',/One source, so nothing to choose/.test(t)&&/Not given by Network A/.test(await page.innerText('#flowbox')),t);
   await page.selectOption('#flowcol','temp');t=await flow();ok('flow: a deprecated value and its reason; the columns computed from this one',/✗ deprecated/.test(t)&&/Never Network B’s value for ST-004: Sensor sat/.test(t)&&/Used to compute Wind Chill/.test(await page.innerText('#flowbox')),t);
   await page.click('#flowbox a[href="#flow-chill"]');await page.waitForFunction(()=>/** @type {any} */ (document.getElementById('flowcol')).value==='chill');t=await flow();ok('flow: a formula with its input columns',/Input column Mean Temperature/.test(t)&&/Input column Mean Wind/.test(t)&&/Formula round\(13\.12 \+ 0\.6215 \* Mean Temperature/.test(t)&&/Column Wind Chill/.test(t)&&await page.isDisabled('#flownext'),t);
   await page.focus('#flowprev');await page.keyboard.press('Enter');ok('flow: Previous and Next step through the columns and keep the focus',await page.inputValue('#flowcol')==='wind'&&await page.evaluate(()=>document.activeElement&&document.activeElement.id==='flowprev'));
   await page.selectOption('#flowcol','id');t=await flow();ok('flow: the key column joins the records',/Change case to UPPER case/.test(t)&&/Records with the same key become one row/.test(t),t);
   // every kind of step, on one source; without a sample the steps are drawn without values
   const many={name:'s',resources:[{name:'one',data:[{id:'a',w:'1,500 lb',d:'2026-01-02T03:04',c:'code-7',tags:'x; y',ok:'y',r:'2',ph:'q'}],'x-retrieved':'2026-12-01',
      'x-map':{key:'/id',fields:{w:{from:['/w0','/w'],unit:'[lb_av]',round:1},r:{from:'/r',scale:2,offset:-1},d:'/d',c:{from:'/c',match:'code-(\\d+)',lookup:'codes'},tags:{from:'/tags',split:';'},ok:'/ok',full:{template:'{/id}-{/c}'},fix:{const:'k'},bad:{from:'/ph',map:{a:'A',b:null,'*':'other'}}}}},
     {name:'codes',title:'Code list',data:{7:'Seven'},'x-lookup':{}},
     {name:'s',path:'s.json','x-merge':{from:['one']},schema:{primaryKey:'id',fields:[{name:'id'},{name:'w',type:'number',unit:'kg'},{name:'r',type:'number'},{name:'d',type:'date'},{name:'c'},{name:'tags',type:'array'},{name:'ok',type:'boolean'},{name:'full'},{name:'fix'},{name:'bad'},{name:'none'}]}}]};
   const mres=require('./merge.js').merge(many),of=path.join(path.dirname(file),'flow.html'),want=/** @type {Record<string,RegExp>} */ ({w:/First with a value \/w0 or \/w 1,500 lb Read as a number 1500 Convert unit lb → kg 680\.3886 Round to 1 decimal 680\.4/,r:/\/r 2 Calculate × 2 − 1 3/,d:/03:04 Read as a date 2026-01-02/,c:/code-7 Extract the part matching code-\(\\d\+\) 7 Look up in Code list Seven/,
     tags:/x; y Split into items at ; x; y/,ok:/ y Read as yes or no true/,full:/Combine fields \{\/id\}-\{\/c\} a-code-7/,fix:/Fixed value "k" k/,bad:/Translate a → A b → blank anything else → other other/});
   for(const preview of [50,0]){fs.writeFileSync(of,manage(many,mres,{preview}));await page.goto(url.pathToFileURL(of).href);const got=/** @type {string[]} */ ([]);
    for(const[c,re]of Object.entries(want)){await page.selectOption('#flowcol',c);const x=await flow();if(preview?!re.test(x):!/one fills 1 of 1 rows/.test(x)||/✓ shown/.test(x))got.push(c+': '+x)}
    await page.selectOption('#flowcol','none');if(!/No source gives none a value/.test(await page.innerText('#flowbox')))got.push('none');
    ok(preview?'flow: every kind of step shows its value':'flow: drawn without values when the page has no sample',!got.length,got.join(' | '))}
   // embedded in another page as a srcdoc frame, where a hash link would leave the frame
   await page.setContent('<iframe id="e" style="width:1200px;height:800px"></iframe>');await page.evaluate(h=>{/** @type {any} */ (document.getElementById('e')).srcdoc=h},fs.readFileSync(mf,'utf8'));
   const fr=page.frameLocator('#e'),fv=()=>fr.locator('#flowcol').inputValue();await fr.locator('#field-temp a[href="#flow-temp"]').click();const f1=await fv();
   await page.evaluate(()=>/** @type {any} */ (document.getElementById('e')).contentWindow.hdtFlowOpen('flow-elev'));const f2=await fv();
   ok('flow: links work in an embedded copy, and the embedding page can open a column',f1==='temp'&&f2==='elev',f1+' '+f2);
   fs.rmSync(of);await page.goto(url.pathToFileURL(mf).href);ok('flow: no script errors',!errors.length,errors.join('; '))}
  await page.click('#t-sources th:nth-child(3)');await page.click('#t-sources th:nth-child(3)');
  ok('manage: click a header to sort',(await txt('#t-sources tbody tr:first-child')).startsWith('network-b'));
  await page.focus('#t-sources th:nth-child(1)');await page.keyboard.press('Enter');
  ok('manage: headers sort by keyboard and say how',await page.evaluate(()=>/** @type {any} */ (document.querySelector('#t-sources th')).getAttribute('aria-sort'))==='ascending');
  // fits the window (wide tables scroll in their own box) and passes axe-core (WCAG 2 A/AA, 2.2 AA) in light and dark
  let axeSrc=null;try{axeSrc=fs.readFileSync(require.resolve('axe-core/axe.min.js',{paths:[process.cwd(),__dirname]}),'utf8')}catch(e){}
  for(const [w,scheme] of /** @type {[number,'light'|'dark'][]} */ ([[1300,'light'],[1300,'dark'],[390,'light']])){
   await page.setViewportSize({width:w,height:850});await page.emulateMedia({colorScheme:scheme});
   ok(`manage: no sideways page scroll at ${w} px`,await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   if(axeSrc){await page.addScriptTag({content:axeSrc});const v=await page.evaluate(async()=>(await /** @type {any} */ (window).axe.run(document,{runOnly:['wcag2a','wcag2aa','wcag22aa']})).violations.map((/** @type {any} */ x)=>`${x.id} (${x.nodes.length}): ${x.nodes[0].target.join(' ')}`));
    ok(`manage: accessibility ${scheme} at ${w} px`,!v.length,v.join('; '))}}
  if(!axeSrc)console.log('SKIP manage accessibility audit (npm i -D axe-core)');
  await page.setViewportSize({width:1280,height:720});await page.emulateMedia({colorScheme:null});
  await page.fill('#q','owner');
  ok('manage: the filter box filters every table',await page.evaluate(()=>[...document.querySelectorAll('tbody tr')].filter(tr=>!tr.hidden).length)===1);
  // #183: Edit settings: change a mapping, a source priority and the rules, check what is wrong as you type, keep the edits over a reload, download the package; the next merge applies it
  await page.fill('#q','');await page.evaluate(()=>localStorage.clear());await page.reload();await page.click('#editbtn');
  await page.click('.mc[data-src="network-b"][data-f="wind"] .ed');await page.fill('#medit input[name=from]','wind_mph');await page.fill('#medit input[name=unit]','furlongs');
  const bad=await page.textContent('#merr');await page.fill('#medit input[name=from]','/wind_mph');await page.fill('#medit input[name=unit]','[mi_i]/h');await page.fill('#medit input[name=round]','0');await page.click('#msave');
  const pr='.ev[data-src="network-a"][data-p="x-priority"] input';await page.fill(pr,'30');await page.dispatchEvent(pr,'change');
  const rr='.rl[data-rf=""] input[data-a=rules]';await page.fill(rr,'priority, nonsense');await page.dispatchEvent(rr,'change');const rbad=await page.textContent('.rl[data-rf=""] .err');
  await page.fill(rr,'priority, recency');await page.dispatchEvent(rr,'change');
  const ums=await page.$('td:has(.um[data-src="network-a"]) select');if(ums)await ums.selectOption('name');
  await page.selectOption('#flowcol','elev');const fl=(await page.innerText('#flowbox .flow')).replace(/\s+/g,' ');
  ok('flow: follows the edits',/Network A fills 4 of 5 rows not shown/.test(fl)&&/Source order: Network B, then Network A/.test(fl)&&/1,219 m$/.test(fl),fl);
  const ch=await page.evaluate(()=>/** @type {any} */ (window).hdtEdit.changes().map((/** @type {any} */ c)=>c.what+': '+c.from+' -> '+c.to));
  ok('manage edit: checks pointers, units and rules as you type',/pointer starts with \//.test(bad||'')&&/Unknown unit "furlongs"/.test(bad||'')&&/Unknown rule: nonsense/.test(rbad||''),bad+' | '+rbad);
  ok('manage edit: changes listed (mapping, priority, rules, an unmapped field mapped)',ch.length===4&&ch.some((/** @type {string} */ c)=>/Network B · Mean Wind: \/wind_mph · from \[mi_i\]\/h -> \/wind_mph · from \[mi_i\]\/h · round 0/.test(c))&&ch.some((/** @type {string} */ c)=>/Network A · priority: 10 -> 30/.test(c))&&ch.some((/** @type {string} */ c)=>/Rules · Whole table/.test(c))&&ch.some((/** @type {string} */ c)=>/Network A · Name: \/name -> \/owner/.test(c)),JSON.stringify(ch));
  await page.reload();const kept=await page.evaluate(()=>/** @type {any} */ (window).hdtEdit.changes().length);
  await page.click('#editbtn');
  if(axeSrc){await page.click('.mc[data-src="network-b"][data-f="wind"] .ed');for(const scheme of /** @type {('light'|'dark')[]} */ (['light','dark'])){await page.emulateMedia({colorScheme:scheme});await page.addScriptTag({content:axeSrc});
    const v=await page.evaluate(async()=>(await /** @type {any} */ (window).axe.run(document,{runOnly:['wcag2a','wcag2aa','wcag22aa']})).violations.map((/** @type {any} */ x)=>`${x.id} (${x.nodes.length}): ${x.nodes[0].target}`));
    ok(`manage edit: accessibility ${scheme}, editing and in the dialog`,!v.length,v.join('; '))}await page.keyboard.press('Escape');await page.emulateMedia({colorScheme:null})}
  const [dl]=await Promise.all([page.waitForEvent('download'),page.click('#mdl')]);const edited=JSON.parse(fs.readFileSync(/** @type {string} */ (await dl.path()),'utf8'));
  const ep=path.join(dir,'edited.json');fs.writeFileSync(ep,JSON.stringify(edited));const dp=path.join(dir,'edited-data.json');
  cp.execFileSync(process.execPath,[path.join(__dirname,'..','..','merge.js'),ep,'--data',dp]);const er=JSON.parse(fs.readFileSync(dp,'utf8')).find((/** @type {any} */ r)=>r.id==='ST-001');fs.rmSync(ep);fs.rmSync(dp);
  ok('manage edit: kept over a reload; the downloaded package merges with the edits applied',kept===4&&dl.suggestedFilename()==='datapackage.json'&&edited.resources[0]['x-priority']===30&&er&&er.elev===1219,JSON.stringify({kept,f:dl.suggestedFilename(),elev:er&&er.elev}));
  await page.click('#mdiscard');ok('manage edit: Discard brings back the package as built',await page.evaluate(()=>/** @type {any} */ (window).hdtEdit.changes().length===0&&!localStorage.length));
  // #212: the Map form lists the source's fields; a pointer the source does not have is warned about
  {const E=()=>page.evaluate(()=>/** @type {any} */ (window).hdtEdit.changes().map((/** @type {any} */ c)=>c.what+': '+c.from+' -> '+c.to)),list=()=>page.locator('#medit .pf').evaluateAll(L=>L.map(x=>x.getAttribute('data-p')));
   const open=()=>page.click('.mc[data-src="network-a"][data-f="name"] .ed'),from='#medit input[name=from]';
   await open();const n=await list(),first=await page.innerText('#medit .pf >> nth=0'),own=await page.innerText('#medit .pf[data-p="/owner"]');
   ok('manage fields: every field of the source, the one named like the column first, with sample, type, count and use',n[0]==='/name'&&n.includes('/owner')&&/string · \d+ of \d+ records · used by Name/.test(first.replace(/\s+/g,' '))&&/Parks/.test(own)&&!/used by/.test(own)&&await page.getAttribute('#medit .pf[data-p="/name"]','aria-pressed')==='true',JSON.stringify({n,first,own}));
   await page.fill(from,'own');const fl=await list();await page.fill(from,'/ownr');const warn=await page.innerText('#mwarn'),close=await list();
   ok('manage fields: typing filters; an unknown pointer warns and shows the closest',fl.join()==='/owner'&&/has no field \/ownr\. Did you mean \/owner\? You can still save it/.test(warn)&&close[0]==='/owner',JSON.stringify({fl,warn,close}));
   await page.click('#msave');const cell=await page.innerText('.mc[data-src="network-a"][data-f="name"]');
   ok('manage fields: it can be saved, and the mapping row says so',/has no such field/.test(cell)&&(await E()).some((/** @type {string} */ c)=>/\/name -> \/ownr/.test(c)),cell);
   await open();await page.fill(from,'/name | ');await page.press(from,'ArrowDown');await page.keyboard.press('End');await page.keyboard.press('Home');await page.click('#medit .pf[data-p="/owner"]');
   ok('manage fields: picking fills in the pointer being typed, after a |, and clears the warning',await page.inputValue(from)==='/name | /owner'&&await page.innerText('#mwarn')===''&&await page.evaluate(()=>/** @type {any} */ (document.activeElement).name)==='from',await page.inputValue(from));
   await page.fill(from,'');await page.press(from,'ArrowDown');await page.keyboard.press('ArrowDown');const second=(await list())[1];await page.keyboard.press('Enter');
   ok('manage fields: arrow keys and Enter pick a field',await page.inputValue(from)===second,await page.inputValue(from)+' '+second);
   await page.keyboard.press('Escape');await page.click('#mdiscard');
   const miss=await page.evaluate(()=>{const W=/** @type {any} */ (window),G=W.HDT_EDIT.fields;G.t={n:2,list:[{field:'/a/b',count:2,type:'string'},{field:'/tags',count:1,type:'array'},{field:'/empty',count:0},{field:'/s',count:2,type:'string'}]};
    const r=W.hdtFields.missing('t',['/a/b','/a','/a/*','/*/b','/tags/0','/tags/*/x','/empty','@key','/a/c','/s/x','/none',...W.hdtFields.pointers({template:'{/s} {/gone}'})]);
    G.t.more=true;const cut=W.hdtFields.missing('t',['/none']);delete G.t;return[r.join(),cut.length,W.hdtFields.missing('unknown',['/x']).length]});
   ok('manage fields: objects, *, lists and empty fields are not warned about; nor is a cut or unknown list',JSON.stringify(miss)==='["/a/c,/s/x,/none,/gone",0,0]',JSON.stringify(miss))}
  // a field's type and display: the key as an ID, decimals, currency; what does not fit the type is not offered
  {await page.click('.fy[data-f="elev"] button');const seen=async()=>(await Promise.all(['#mnum','#mcur','#mdec','#mfig'].map(async s=>await page.isVisible('#medit '+s)?s:''))).filter(Boolean).join();
   const a=await seen();await page.selectOption('#medit [name=as]','id');const b=await seen();await page.selectOption('#medit [name=type]','string');const c=await seen();await page.selectOption('#medit [name=type]','integer');await page.click('#msave');
   ok('manage edit: display choices follow the type and how numbers are shown',a==='#mnum,#mfig'&&b==='#mnum'&&c==='',[a,b,c].join(' | '));
   ok('manage edit: the mapping row shows the new display, and keeps the focus',/integer · m · ID\s*edited/.test(await page.innerText('.fy[data-f="elev"]'))&&await page.evaluate(()=>new Promise(r=>setTimeout(()=>r(!!document.activeElement&&!!document.activeElement.closest('.fy[data-f="elev"]')),50))),await page.innerText('.fy[data-f="elev"]'));
   await page.selectOption('#flowcol','elev');ok('flow: an ID has no thousands separator',/1200 m$/.test((await page.innerText('#flowbox .flow')).trim()));
   await page.click('.fy[data-f="wind"] button');await page.selectOption('#medit [name=type]','number');await page.selectOption('#medit [name=as]','');await page.fill('#medit [name=dec]','2.5');await page.click('#msave');const e=await page.textContent('#merr');
   await page.fill('#medit [name=dec]','2');await page.selectOption('#medit [name=better]','low');await page.check('#medit [name=dh]');await page.click('#msave');
   await page.click('.fy[data-f="temp"] button');await page.selectOption('#medit [name=as]','money');await page.fill('#medit [name=money]','EUR');await page.click('#msave');
   const g=await page.evaluate(()=>{const E=/** @type {any} */ (window).hdtEdit;return{ch:E.changes().map((/** @type {any} */ c)=>c.what+': '+c.to),x:Object.fromEntries(E.pkg.resources.find((/** @type {any} */ r)=>r['x-merge']).schema.fields.map((/** @type {any} */ f)=>[f.name,f['x-table']]))}});
   ok('manage edit: display flags written to x-table, and listed as changes',/Decimals is a whole number/.test(e||'')&&g.x.elev.id===true&&g.x.wind.dec===2&&g.x.wind.better==='low'&&g.x.wind.dh===true&&g.x.temp.money==='EUR'&&g.ch.length===3&&g.ch.includes('Display · Elevation: ID')&&g.ch.some((/** @type {string} */ x)=>/^Display · Mean Wind: 2 decimals, lower is better, hidden by default$/.test(x)),JSON.stringify(g));
   await page.click('.fy[data-f="elev"] button');await page.selectOption('#medit [name=as]','');await page.click('#msave');
   ok('manage edit: setting it back leaves no change',await page.evaluate(()=>/** @type {any} */ (window).hdtEdit.changes().length)===2);
   await page.click('.fy[data-f="id"] button');const kt=await page.locator('#medit [name=type] option').allInnerTexts();await page.click('#msave');
   ok('manage edit: the key field\'s type can change to another text or number type; saving without a change adds none',kt.join()==='string,number,integer'&&await page.evaluate(()=>/** @type {any} */ (window).hdtEdit.changes().length)===2);
   // value rules: shown, checked, previewed, listed as a change
   {const vis=async()=>(await Promise.all(['#mlim','#msize','#mpat','#menum'].map(async s=>await page.isVisible('#medit '+s)?s:''))).filter(Boolean).join(),before=await page.evaluate(()=>/** @type {any} */ (window).hdtEdit.changes().length);
    await page.click('.fy[data-f="elev"] button');const lim=await vis(),was=await page.inputValue('#medit [name=c-maximum]');
    await page.selectOption('#medit [name=type]','array');const li=await vis();await page.selectOption('#medit [name=type]','string');const st=await vis();await page.selectOption('#medit [name=type]','integer');
    await page.fill('#medit [name=c-maximum]','high');await page.click('#msave');const err=await page.textContent('#merr');
    await page.fill('#medit [name=c-maximum]','1200');await page.fill('#medit [name=c-exclusiveMinimum]','95');await page.fill('#medit [name=c-minimum]','');await page.click('#msave');
    await page.click('.fy[data-f="kind"] button');await page.fill('#medit [name=c-enum]','Automatic\nSemi, manual');await page.check('#medit [name=c-required]');await page.click('#msave');
    const g=await page.evaluate(()=>{const E=/** @type {any} */ (window).hdtEdit,F=E.pkg.resources.find((/** @type {any} */ r)=>r['x-merge']).schema.fields;return{ch:E.changes().map((/** @type {any} */ c)=>c.what+': '+c.from+' -> '+c.to),elev:F.find((/** @type {any} */ f)=>f.name==='elev').constraints,kind:F.find((/** @type {any} */ f)=>f.name==='kind').constraints,r:/** @type {any} */ (window).hdtPreviewResult()}});
    ok('manage edit: the value rules that fit the type are offered, and checked',lim==='#mlim,#menum'&&was==='8850'&&li==='#msize'&&st==='#msize,#mpat,#menum'&&/At most must be a number/.test(err||''),[lim,was,li,st,err].join(' | '));
    ok('manage edit: value rules are saved, listed and shown',JSON.stringify(g.elev)==='{"maximum":1200,"exclusiveMinimum":95}'&&JSON.stringify(g.kind)==='{"required":true,"enum":["Automatic","Semi, manual"]}'&&g.ch.includes('Value rules · Elevation: at least -430, at most 8850 -> more than 95, at most 1200')&&g.ch.length===before+2&&/more than 95, at most 1200/.test(await page.innerText('.fy[data-f="elev"]')),JSON.stringify(g));
    ok('manage preview: what breaks a new rule is counted',g.r.was.problems===0&&g.r.now.problems===5&&g.r.issues.includes('Network B: elev: above the maximum 1200 (1×)'),JSON.stringify([g.r.was,g.r.now,g.r.issues]));
    await page.click('.fy[data-f="elev"] button');await page.fill('#medit [name=c-maximum]','8850');await page.fill('#medit [name=c-exclusiveMinimum]','');await page.fill('#medit [name=c-minimum]','-430');await page.click('#msave');
    await page.click('.fy[data-f="kind"] button');await page.fill('#medit [name=c-enum]','');await page.uncheck('#medit [name=c-required]');await page.click('#msave');}
   if(axeSrc){await page.click('.fy[data-f="elev"] button');await page.addScriptTag({content:axeSrc});const v=await page.evaluate(async()=>(await /** @type {any} */ (window).axe.run(document,{runOnly:['wcag2a','wcag2aa','wcag22aa']})).violations.map((/** @type {any} */ x)=>`${x.id} (${x.nodes.length}): ${x.nodes[0].target}`));ok('manage edit: accessibility of the field form',!v.length,v.join('; '));await page.keyboard.press('Escape')}
   await page.click('#mdiscard')}
  // #204: the preview, and adding fields, deprecated values and sources
  {const pr2='.ev[data-src="network-a"][data-p="x-priority"] input',result=()=>page.evaluate(()=>/** @type {any} */ (window).hdtPreviewResult()),J=JSON.stringify;
   ok('manage preview: shown while editing',await page.locator('#preview').isVisible());
   await page.fill(pr2,'30');await page.dispatchEvent(pr2,'change');let r=await result();
   ok('manage preview: a priority change lists the values it changes, rounded as the table shows them',r.cells.some((/** @type {string[]} */ c)=>c[0]==='ST-001'&&c[2]==='1200'&&c[3]==='1219')&&r.cells.every((/** @type {string[]} */ c)=>[c[2],c[3]].every(v=>!/\.\d{3}/.test(v))),J(r.cells));
   await page.click('#editor [data-e="field"]');await page.fill('#medit [name=name]','twice');await page.selectOption('#medit [name=type]','number');await page.fill('#medit [name=formula]','{nope} * 2');await page.click('#msave');
   const fbad=await page.textContent('#merr');await page.fill('#medit [name=formula]','{elev} * 2');await page.click('#msave');r=await result();
   ok('manage edit: a formula field is checked, added and previewed',/\{nope\} is not a field/.test(fbad||'')&&r.cells.some((/** @type {string[]} */ c)=>c[0]==='ST-001'&&c[1]==='twice'&&c[3]==='2438'),fbad+' '+J(r.cells));
   // column tags: add (a known tag keeps its spelling), remove, put back; and in the field form
   {const T='#field-temp .tg',tags=(/** @type {string} */ n)=>page.evaluate(n=>{const f=/** @type {any} */ (window).hdtEdit.pkg.resources.find((/** @type {any} */ r)=>r['x-merge']).schema.fields.find((/** @type {any} */ f)=>f.name===n);return JSON.stringify(f['x-table'])},n),
     ch=()=>page.evaluate(()=>/** @type {any} */ (window).hdtEdit.changes().filter((/** @type {any} */ c)=>/Mean Temp/.test(c.what)).map((/** @type {any} */ c)=>c.what+': '+c.from+' -> '+c.to).join('; '));
    await page.fill(T+' input','site, Outdoor');await page.press(T+' input','Enter');const a=await tags('temp'),c1=await ch(),foc=await page.evaluate(()=>/** @type {any} */ (document.activeElement).closest('.tg')?.dataset.f);
    await page.click(T+' [data-t="Weather"]');const b=await tags('temp');await page.click(T+' [data-t="Site"]');await page.click(T+' [data-t="Outdoor"]');const none=await ch();
    await page.fill(T+' input','weather');await page.press(T+' input','Enter');const back=await ch();
    ok('manage edit: column tags are added, removed and listed as changes; the built tags leave no change',a==='{"dec":1,"tags":["Weather","Site","Outdoor"]}'&&c1==='Tags · Mean Temperature: Weather -> Weather, Site, Outdoor'&&foc==='temp'&&b==='{"dec":1,"tags":["Site","Outdoor"]}'&&none==='Tags · Mean Temperature: Weather -> none'&&back===''&&await tags('temp')==='{"dec":1,"tags":["Weather"]}',J({a,c1,foc,b,none,back}));
    await page.selectOption('#editor [data-e="edit"]','twice');await page.fill('#medit [name=tags]','Site, extra');await page.click('#msave');
    ok('manage edit: the field form sets tags',await tags('twice')==='{"tags":["Site","extra"]}',await tags('twice'))}
   await page.click('#editor [data-e="dep"]');await page.selectOption('#medit [name=source]','network-a');await page.selectOption('#medit [name=field]','name');await page.click('#msave');
   const need=await page.textContent('#merr');await page.fill('#medit [name=reason]','typo');await page.click('#msave');
   ok('manage edit: deprecating a value needs a reason and is listed',/Give a reason/.test(need||'')&&/Deprecated · Network A · Name/.test(await page.innerText('#changes')),need||'');
   const csv=path.join(dir,'network-c.csv');fs.writeFileSync(csv,'station,elevation,temp\nST-001,1300,7\nST-009,50,9\n');
   await page.click('#editor [data-e="source"]');await page.setInputFiles('#medit [name=file]',csv);await page.waitForFunction(()=>/** @type {any} */ (document.querySelector('#medit [name=name]')).value==='network-c');
   await page.fill('#medit [name=priority]','1');await page.click('#msave');r=await result();
   await page.click('#editor .mc[data-src="network-c"][data-f="wind"] button');const cf=await page.locator('#medit .pf').evaluateAll(L=>L.map(x=>x.getAttribute('data-p')).sort().join());await page.fill('#medit input[name=from]','/elevatoin');const cw=await page.innerText('#mwarn');await page.keyboard.press('Escape');
   ok('manage fields: an added source lists the fields of its file',cf==='/elevation,/station,/temp'&&/no field \/elevatoin in the records kept here\. Did you mean \/elevation\?/.test(cw),cf+' '+cw);
   ok('manage edit: a source added from a file is mapped by name and previewed',J(r.added)==='["ST-009"]'&&r.cells.some((/** @type {string[]} */ c)=>c[0]==='ST-001'&&c[2]==='1200'&&c[3]==='1300'),J(r));
   if(axeSrc){await page.addScriptTag({content:axeSrc});const v=await page.evaluate(async()=>(await /** @type {any} */ (window).axe.run(document,{runOnly:['wcag2a','wcag2aa','wcag22aa']})).violations.map((/** @type {any} */ x)=>`${x.id} (${x.nodes.length}): ${x.nodes[0].target}`));
    ok('manage preview: accessibility with the editor and preview open',!v.length,v.join('; '))}
   await page.reload();r=await result();ok('manage preview: an added source is still previewed after a reload',J(r.added)==='["ST-009"]',J(r));
   const [d2]=await Promise.all([page.waitForEvent('download'),page.click('#mdl')]),ap=path.join(dir,'added.json'),ad=path.join(dir,'added-data.json');
   fs.copyFileSync(/** @type {string} */ (await d2.path()),ap);cp.execFileSync(process.execPath,[path.join(__dirname,'..','..','merge.js'),ap,'--data',ad]);
   const tg=String(require('./merge.js').merge(JSON.parse(fs.readFileSync(ap,'utf8')),{baseDir:dir}).spec.cols.find((/** @type {any} */ c)=>c.k==='twice').tags);
   const rows=JSON.parse(fs.readFileSync(ad,'utf8'));for(const f of [ap,ad,csv])fs.rmSync(f);
   ok('manage edit: the downloaded package merges to what the preview showed',rows.length===6&&rows.find((/** @type {any} */ x)=>x.id==='ST-001').twice===2600&&tg==='Site,extra',J(rows).slice(0,300));
   await page.click('#editbtn');await page.click('#editor [data-e="drop"]');r=await result();
   ok('manage edit: an added source can be removed',!r.added.length&&!/network-c/.test(await page.innerText('#changes')),J(r.added));
   await page.selectOption('#editor [data-e="edit"]','wind');await page.click('#mremove');
   ok('manage edit: removing a field another formula uses says so in the preview',/chill|wind/i.test(await page.innerText('#preview [role=alert]')),await page.innerText('#preview'));
   await page.click('#mdiscard');ok('manage edit: Discard hides nothing but the changes',await page.evaluate(()=>/** @type {any} */ (window).hdtEdit.changes().length===0&&!localStorage.length));
   ok('manage: preview 0 leaves the merge code and Add source out',!/hdtMerge|HDT_PREVIEW=/.test(manage(pkg,res,{preview:0})));
   ok('manage: preview 0 keeps the sample values out of the field list',/"field":"\/owner","count":4,"type":"string"\}/.test(manage(pkg,res,{preview:0}))&&/"field":"\/owner","count":4,"type":"string","sample":/.test(manage(pkg,res)));
   ok('manage preview: no script errors',!errors.length,errors.join('; '))}
  // the package as written (not merge()'s copy of it) with a feed source that takes its date, key and units from the feed, and a
  // table whose first identifying column is not the join key
  {const{merge}=require('./merge.js'),{writeFeed}=require('../feed/feed.js'),fd=path.join(dir,'pf');
   fs.mkdirSync(path.join(fd,'feed'),{recursive:true});
   for(const[f,t]of Object.entries(writeFeed([{set:'S',key:'id',fields:[{name:'id',type:'string'},{name:'name',type:'string'},{name:'elev',type:'number',unit:'[ft_i]'}],
     rows:[{id:'a',name:'A',elev:1000},{id:'b',name:'B',elev:2000}],fetch:{startedAt:'2026-12-01T00:00:00Z'}}])))fs.writeFileSync(path.join(fd,'feed',f),t);
   const raw={name:'t',resources:[{name:'one',format:'odata',path:'feed/S.json'},{name:'t',path:'t.json','x-merge':{from:['one']},
     schema:{primaryKey:'id',fields:[{name:'id'},{name:'name','x-table':{id:true}},{name:'elev',type:'number',unit:'m'}]}}]};
   const fp=path.join(path.dirname(file),'feed-manage.html');fs.writeFileSync(fp,manage(raw,merge(raw,{baseDir:fd})));
   await page.goto(url.pathToFileURL(fp).href);await page.evaluate(()=>localStorage.clear());await page.reload();await page.click('#editbtn');
   await page.click('#editor [data-e="field"]');await page.fill('#medit [name=name]','twice');await page.selectOption('#medit [name=type]','number');await page.fill('#medit [name=formula]','{elev} * 2');await page.click('#msave');
   const r=await page.evaluate(()=>/** @type {any} */ (window).hdtPreviewResult()),rows=await page.evaluate(()=>/** @type {any} */ (window).HDT_PREVIEW.rows);
   ok('manage preview: feed sources and a label column before the key',rows===2&&r&&r.cells.some((/** @type {string[]} */ c)=>c[0]==='a'&&c[1]==='twice'&&c[3]==='609.6'),JSON.stringify({rows,r})+' '+await page.innerText('#preview'));
   await page.evaluate(()=>localStorage.clear());fs.rmSync(fd,{recursive:true})}
  fs.mkdirSync(path.join(path.dirname(file),'m'),{recursive:true});
  const cli=cp.execFileSync(process.execPath,[path.join(__dirname,'..','..','merge.js'),path.join(dir,'datapackage.json'),path.join(path.dirname(file),'cli.html'),'--manage',path.join(path.dirname(file),'m','cli-manage.html')]).toString();
  ok('merge.js --manage writes the page and links the table to it',/wrote .*cli-manage\.html/.test(cli)&&/<nav class="hlinks"[^>]*><a href="m\/cli-manage\.html" title="[^"]+">Data<\/a>/.test(fs.readFileSync(path.join(path.dirname(file),'cli.html'),'utf8'))&&/href="\.\.\/cli\.html"/.test(fs.readFileSync(path.join(path.dirname(file),'m','cli-manage.html'),'utf8')))
  // there and back: a count opens the table's Data window on those values; its settings and flow links open this page in the window
  const at=url.pathToFileURL(path.join(path.dirname(file),'cli.html')).href;
  await page.goto(url.pathToFileURL(path.join(path.dirname(file),'m','cli-manage.html')).href);
  await page.click('#t-byfield a');await page.waitForSelector('#pvd[open]');
  ok('manage → table: the viewer opens on the column\'s differing values, the first traced',await page.inputValue('#pvcol')==='elev'&&await page.inputValue('#pvkind')==='differ'&&await page.locator('.pvi').count()===1&&/1,219/.test(await page.locator('#pvtrace').innerText())&&!page.url().includes('#provenance='),page.url());
  const win=page.frameLocator('#pvframe iframe'),mhref=/** @type {string} */ (await page.getAttribute('#pvtrace .pvf a.pvset >> nth=0','href'));
  await page.click('#pvtrace .pvf a.pvset >> nth=0');await win.locator('#field-elev.target').waitFor();
  ok('table → manage: Column settings opens the field\'s mapping row in the window; its address works on its own too',mhref==='m/cli-manage.html#field-elev'&&await win.locator('#field-elev a[href="#rule-elev"]').count()===1&&page.url().startsWith(at),mhref);
  const mpg=url.pathToFileURL(path.join(path.dirname(file),'m','cli-manage.html')).href;
  await page.goto('about:blank');await page.goto(mpg+'#flow-elev');ok('manage page on its own: whole, and #flow-<name> opens the column',await page.inputValue('#flowcol')==='elev'&&await page.isVisible('#sources')&&await page.isVisible('#problems')&&await page.isVisible('h1'));
  // the other links: matched, mapping and deprecated counts from the management page
  for(const[sel,col,src,kind,n]of /** @type {[string,string,string,string,number][]} */ ([['#source-network-b a.pv','','network-b','',0],['#field-elev [data-src="network-b"] a.pv','elev','network-b','',0],['#field-temp a.pv >> nth=0','temp','','',0],['#t-deprecated a.pv','temp','network-b','deprecated',1]])){
   await page.goto('about:blank');await page.goto(mpg);await page.click(sel);await page.waitForSelector('#pvd[open]');
   const got=[await page.inputValue('#pvcol'),await page.inputValue('#pvsrc'),await page.inputValue('#pvkind'),await page.locator('.pvi').count()];
   ok(`management page → viewer: ${sel}`,got[0]===col&&got[1]===src&&got[2]===kind&&(n?got[3]===n:Number(got[3])>0),JSON.stringify(got))}
  await page.goto('about:blank');await page.goto(at);await page.click('#t tbody tr[data-k="ST-001"] td:nth-child(2)');await page.click('#detail [data-a="pv"]');
  ok('row details → Trace values lists that row',(await page.locator('.pvi').allInnerTexts()).every((/** @type {string} */ x)=>x.startsWith('ST-001'))&&await page.locator('.pvi').count()>1);
  await page.click('#pvtrace .pvdn a');await win.locator('#t-rules').waitFor();
  ok('a trace → the merge rules, on Sources',await page.getAttribute('#pvd [data-tab="sources"]','aria-pressed')==='true');
  await page.goto('about:blank');await page.goto(at+'#provenance=%7Bbad');await page.waitForSelector('#t tbody tr');ok('a bad #provenance= address is ignored',!await page.evaluate(()=>/** @type {any} */ (document.getElementById('pvd')).open)&&!errors.length,errors.join('; '));
  await page.goto('about:blank');await page.goto(at);
  const hb=await page.locator('header .hlinks a').boundingBox();
  ok('the Data button sits in the header beside the title',hb&&hb.y<80&&await page.locator('header .hlinks a').innerText()==='Data',JSON.stringify(hb))}
 await browser.close();
 console.log(fails?fails+' FAILED':'ALL PASSED');process.exit(fails?1:0);
})().catch(e=>{console.error(e);process.exit(1)});
