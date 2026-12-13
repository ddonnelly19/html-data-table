#!/usr/bin/env node
// Self-test for merge.js (mapping, units, merge rules, report) and validate.js, then the merged example page in a browser.
// Usage: node selftest-merge.js   (needs Playwright, like selftest.js)
const path=require('path'),fs=require('fs'),os=require('os'),url=require('url');
const {merge,convert,parseCSV}=require('./merge.js');
const {validate}=require('./validate.js');
const {build}=require('./build.js');
let fails=0;const ok=(name,cond,info='')=>{console.log((cond?'PASS ':'FAIL ')+name+(info?'  ('+info+')':''));if(!cond)fails++};
const near=(a,b,e=1e-6)=>Math.abs(a-b)<=e;
const throws=(f,re)=>{try{f();return false}catch(e){return re.test(e.message)}};

// units
ok('kg to lb',near(convert(997,'kg','lb'),2198.0088,1e-3));
ok('°F to °C',near(convert(212,'°F','°C'),100)&&near(convert(-40,'C','F'),-40));
ok('torque aliases (ft·lb, Nm)',near(convert(100,'ft·lb','Nm'),135.5818,1e-3));
ok('mph to km/h',near(convert(60,'mph','km/h'),96.56064));
ok('CSV with quotes, commas and newlines',JSON.stringify(parseCSV('a,b\n"x, ""y""",2\r\n"multi\nline",\n'))===JSON.stringify([{a:'x, "y"',b:'2'},{a:'multi\nline',b:''}]));

// the example: two sources, different names and units
const dir=path.join(__dirname,'examples','multisource'),model=JSON.parse(fs.readFileSync(path.join(dir,'model.json'),'utf8'));
const {spec,rows,report}=merge(model,{baseDir:dir});
const by=Object.fromEntries(rows.map(r=>[r.id,r]));
ok('one row per station across both sources',rows.length===5&&by['ST-005']&&by['ST-003']);
ok('renamed, value-mapped and converted fields',by['ST-002'].kind==='Automatic'&&by['ST-003'].kind==='Manual'&&near(by['ST-001'].wind,22.85,0.01)&&by['ST-005'].elev===466);
ok('priority source wins, other value kept as a disagreement',by['ST-001'].elev===1200&&by['ST-001'].dis.elev.map(x=>x.v).join()==='1200,1219'&&by['ST-001'].disShown.elev==='Network A');
ok('values within tolerance agree',!by['ST-002'].dis&&by['ST-002'].status==='Verified (2 sources)');
ok('single source and disagreement status',by['ST-003'].status==='Single source'&&by['ST-001'].status==='Sources disagree'&&/Elevation/.test(by['ST-001'].note));
const p=by['ST-001'].prov.elev;
ok('per-value provenance: source, original field and value, fetch date',p[0].s==='Network A'&&p[0].id==='network-a'&&p[0].r==='ST-001'&&p[1].r==='st-001'&&p[0].f==='/elev_m'&&p[0].v===1200&&p[1].f==='/elevation_ft'&&p[1].v==='4000'&&p[1].at==='2026-12-03');
ok('blank values: null for numbers, no provenance',by['ST-003'].wind===null&&!by['ST-003'].prov.wind);
ok('row sources and Last Checked',by['ST-001'].src.length===2&&by['ST-001'].chk==='2026-12-03'&&by['ST-003'].chk==='2026-12-01');
ok('unmapped source fields are reported, ignored ones are not',report.sources['network-a'].unmapped.map(u=>u.field).join()==='/owner'&&!report.sources['network-b'].unmapped.length);
ok('spec: columns from the fields, status and sources added',spec.cols.map(c=>c.k).join()==='id,name,status,kind,elev,temp,wind,src'&&spec.cols[4].int===1&&spec.meta.sources['Network B']==='2026-12-03');
ok('merged output passes validation',validate(spec,rows).errors.length===0,validate(spec,rows).errors.join('; '));

// rules and mapping options on inline sources
const base=()=>({key:'id',fields:[{name:'id',type:'integer'},{name:'w',type:'number',unit:'kg'},{name:'c',type:'string'}],
  sources:[{id:'old',name:'Old',fetched:'2025-01-01',inline:[{k:'1',w:'1,000 kg',c:'R'},{k:'x'}],key:'/k',fields:{w:{from:'/w',unit:'kg'},c:{from:'/c',map:{R:'Red'}}}},
           {id:'new',name:'New',fetched:'2026-06-01',inline:{'A':{w:2205,c:'B'}},key:{from:'@key',lookup:'ids'},fields:{w:{from:'/w',unit:'lb'},c:{from:'/c',map:{R:'Red'}}}}],
  lookups:{ids:{A:1}}});
let r=merge(base());
ok('string numbers with commas and units parse; lookups and @key join',r.rows.length===1&&r.rows[0].w===1000&&r.rows[0].dis.w);
ok('unmatched keys and unmapped values are reported',r.report.sources.old.unmatchedCount===1&&r.report.sources.new.issues['c: value not in map'].count===1);
const m2=base();m2.merge={rule:'newest'};r=merge(m2);
ok('newest rule picks the latest fetch',near(r.rows[0].w,1000.17,0.01)&&r.rows[0].disShown.w==='New');
const m3=base();m3.merge={fields:{w:{tolerance:'1%'}}};r=merge(m3);
ok('relative tolerance',!r.rows[0].dis);
const m4=base();m4.merge={maxAgeDays:365};r=merge(m4);
ok('stale values lose to fresh ones',r.rows[0].disShown.w==='New');
let m5=base();m5.sources[0].priority=20;m5.sources[1].priority=10;r=merge(m5);
ok('source priority: lower number wins',r.rows[0].disShown.w==='New');
m5=base();m5.sources[0].priority=20;m5.sources[1].priority=10;m5.merge={fields:{w:{priority:{old:1}}}};r=merge(m5);
ok('per-field priority overrides the source priority',r.rows[0].disShown.w==='Old'&&r.rows[0].c==='Red');
m5=base();m5.sources[0].staleDays=30;r=merge(m5);
ok('per-source staleness: a stale value loses to a fresh one',r.rows[0].disShown.w==='New');
ok('priority errors are listed',throws(()=>{const m=base();m.sources[0].priority='high';m.merge={fields:{w:{priority:{nope:1}}}};merge(m)},/"nope", which is not a source id/)&&throws(()=>{const m=base();m.sources[0].priority='high';merge(m)},/priority must be a number/));
ok('every source needs a unique id',throws(()=>{const m=base();m.sources[1].id='old';merge(m)},/duplicate source id "old"/)&&throws(()=>{const m=base();delete m.sources[0].id;merge(m)},/id is required/));
ok('merge order refers to source ids',throws(()=>{const m=base();m.merge={order:['Old']};merge(m)},/"Old", which is not a source id/));
ok('rows carry source ids in src, prov and dis',(()=>{const x=merge(base()).rows[0];return x.src.map(s=>s.id).join()==='old,new'&&x.prov.w[1].id==='new'&&x.prov.w[1].r==='A'&&x.dis.w[0].id==='old'})());
ok('model errors are listed',throws(()=>merge({key:'id',fields:[{name:'id'},{name:'w',type:'number'}],sources:[{id:'s',name:'S',fetched:'today',inline:[],key:'id',fields:{w:{from:'/w',unit:'kg'},z:'/z'}}]}),/fetched must be.*\n.*not a JSON Pointer.*\n.*field w has no unit.*\n.*"z", which is not a model field/s));

// validate.js
const v=validate({title:'t',config:{idCols:['a','zz']},cols:[{k:'a',l:'A',n:1},{k:'a',l:'B'}]},[{a:'5'},{a:null,prov:{a:'x'}}]);
ok('validation names each problem',v.errors.some(e=>/duplicate k/.test(e))&&v.errors.some(e=>/"zz" is not a column/.test(e))&&v.errors.some(e=>/row 0.*a must be a number/.test(e))&&v.errors.some(e=>/row 1.*prov/.test(e)),v.errors.join('; '));

// in the page: provenance in the details panel, per-column shown source in the tooltip
(async()=>{
 const pw=require('playwright');
 const file=path.join(fs.mkdtempSync(path.join(os.tmpdir(),'hdt-merge-')),'stations.html');fs.writeFileSync(file,build(spec,rows));
 const browser=await pw[process.env.HDT_BROWSER||'chromium'].launch(),page=await browser.newPage(),errors=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
 await page.goto(url.pathToFileURL(file).href);
 ok('page loads without errors',!errors.length,errors.join('; '));
 ok('disagreement tooltip names the shown source',await page.evaluate(()=>/Shown: Network A 1,?200/.test(document.querySelector('#t td.dis').title)));
 await page.evaluate(()=>openDetail('ST-001'));
 const t=await page.locator('#detail').innerText();
 ok('details show each value\'s source field, original value and date',/from Network A #ST-001 elev_m = 1200 \(2026-12-01\)/.test(t)&&/also Network B #st-001 elevation_ft = 4000 \(2026-12-03\)/.test(t),t.slice(0,200));
 await browser.close();
 console.log(fails?fails+' FAILED':'ALL PASSED');process.exit(fails?1:0);
})().catch(e=>{console.error(e);process.exit(1)});
