#!/usr/bin/env node
// Self-test for build.js: values holding script tags, placeholder names or "$" patterns reach the page unchanged and do not break it.
// Usage: node selftest-build.js   (needs Playwright, like selftest.js)
const path=require('path'),fs=require('fs'),os=require('os'),url=require('url'),cp=require('child_process');
const pw=require('playwright');
const {build}=require('./build.js');
const v='</script><!--<script> __TITLE__ __NOTES__ $& $1';
const html=build({title:'Hostile values',notes:'',config:{key:'hostile',idCols:['id'],x:v},cols:[{k:'id',l:v}],meta:{asOf:v,sources:{}}},[{id:v}]);
let fails=0;
/** @param {string} name @param {any} cond @param {string} [info] */
const ok=(name,cond,info='')=>{console.log((cond?'PASS ':'FAIL ')+name+(info?'  ('+info+')':''));if(!cond)fails++};
/** @param {string} n */
/** @param {string} n */
const get=n=>JSON.parse(/** @type {RegExpMatchArray} */ (html.match(new RegExp('^const '+n+'=(.*);$','m')))[1]);
ok('only the template closes the script',html.split('</script>').length===2);
{const m=html.match(/<div class="built" id="built">Built with html-data-table (\d+\.\d+\.\d+) · generated <time datetime="([^"]+)">([^<]+)<\/time><\/div>/);
 ok('footer names the builder version and the build time',!!m&&m[1]===require('./package.json').version&&Math.abs(Date.parse(m[2])-Date.now())<120000&&/^\d{4}-\d\d-\d\d \d\d:\d\d \S+$/.test(m[3]),m?m[3]:'no footer');
 process.env.SOURCE_DATE_EPOCH='1766000000';const fixed=build({title:'T',notes:'',config:{key:'t',idCols:['id']},cols:[{k:'id',l:'Id'}],meta:{asOf:'',sources:{}}},[{id:'1'}]);delete process.env.SOURCE_DATE_EPOCH;
 ok('SOURCE_DATE_EPOCH fixes the build time',fixed.includes('datetime="2025-12-17T19:33:20.000Z"'))}
(async()=>{
 ok('config, columns and meta are unchanged',get('CONFIG').x===v&&get('COLS')[0].l===v&&get('META').asOf===v);
 const file=path.join(fs.mkdtempSync(path.join(os.tmpdir(),'hdt-build-')),'hostile.html');fs.writeFileSync(file,html);
 const browser=await pw[/** @type {'chromium'} */ (process.env.HDT_BROWSER||'chromium')].launch(),page=await browser.newPage(),/** @type {string[]} */ errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.goto(url.pathToFileURL(file).href);
 ok('page loads without errors',!errors.length,errors.join('; '));
 ok('data is unchanged',await page.evaluate(x=>(0,eval)('DATA')[0].id===x,v));
 // rows are embedded column by column and come back as the same row objects (missing keys stay missing, repeated text is shared)
 {const {columnar}=require('./build.js');const rows=[{a:'x',b:1,n:null},{a:'x',b:2,extra:{q:[1]}},{a:'x',b:3},{a:'x',b:4,n:'—'}];const c=columnar(rows);
  const back=(p=>{const R=Array.from({length:p.n},()=>({}));p.k.forEach((/** @type {string} */ k,/** @type {number} */ j)=>{const e=p.c[j];if(Array.isArray(e))e.forEach((/** @type {any} */ x,/** @type {number} */ i)=>{/** @type {any} */ (R[i])[k]=x});else if(e.s)for(const i in e.s)/** @type {any} */ (R[+i])[k]=e.s[i];else e.i.forEach((/** @type {number} */ x,/** @type {number} */ i)=>{/** @type {any} */ (R[i])[k]=e.d[x]})});return R})(/** @type {any} */ (c));
  ok('columnar rows round-trip',JSON.stringify(back.map(r=>Object.fromEntries(Object.entries(r).sort())))===JSON.stringify(rows.map(r=>Object.fromEntries(Object.entries(r).sort())))&&!!/** @type {any} */ (c.c[0]).d,JSON.stringify(c))}
 ok('the value is shown as text',(await page.locator('tbody').first().innerText()).includes('__NOTES__ $& $1'));
 // build.js --init drafts a spec from the rows: flags guessed from the values, a unique identity column, and the draft builds as is
 {const {draftSpec}=require('./init.js');const {validate:checkSpec}=require('./validate.js');const ex=path.join(__dirname,'..','..','examples');
  const rows=JSON.parse(fs.readFileSync(path.join(ex,'planets','data.json'),'utf8')),{spec}=draftSpec(rows,{name:'planets'}),by=Object.fromEntries(spec.cols.map((/** @type {any} */ c)=>[c.k,c]));
  ok('--init: planets draft guesses columns and validates',spec.config.idCols.join()==='name'&&by.type.sel&&by.dia.n&&by.dia.int&&by.grav.n&&!by.grav.int&&by.src.src&&!checkSpec(spec,rows).errors.length,JSON.stringify(spec.cols.map((/** @type {any} */ c)=>c.k+':'+Object.keys(c).filter(x=>!['k','l'].includes(x)).join('+'))));
  const mixed=[{id:'a',when:'2026-01-02',ok:'yes',tags:['x','y'],year:1999,note_text:'x'.repeat(200),price:12.5},{id:'b',when:'2026-02-03',ok:'no',tags:[],year:2005,note_text:'—',price:null}];
  const m=draftSpec(mixed,{name:'mixed'}).spec,mb=Object.fromEntries(m.cols.map((/** @type {any} */ c)=>[c.k,c]));
  ok('--init: dates, yes/no, lists, years, long text and money',mb.when.date&&mb.ok.bool&&mb.tags.list&&mb.year.group===false&&mb.note_text.wide&&mb.price.money&&!mb.price.int&&m.config.idCols[0]==='id'&&!checkSpec(m,mixed).errors.length,JSON.stringify(m.cols));
  const out=cp.execFileSync(process.execPath,[path.join(__dirname,'build.js'),'--init',path.join(ex,'planets','data.json')],{stdio:['ignore','pipe','pipe']}).toString();
  ok('--init: the command prints the draft as JSON',JSON.parse(out).config.idCols[0]==='name')}
 // date columns: build.js refuses a value that is not an ISO date; merge.js marks date and datetime fields as date columns
 {const {validate}=require('./validate.js');const sp={title:'D',config:{key:'d',idCols:['id']},cols:[{k:'id',l:'Id'},{k:'when',l:'When',date:1}]};
  const bad=validate(sp,[{id:'a',when:'03/04/2026'}]).errors,good=validate(sp,[{id:'a',when:'2026-03-04'},{id:'b',when:'2026-03'},{id:'c',when:'2026-03-04T10:00:00Z'},{id:'d',when:null},{id:'e',when:'—'}]).errors;
  ok('date column: ISO dates pass validation, other text does not',bad.length===1&&/ISO date/.test(bad[0])&&!good.length,JSON.stringify([bad,good]))}
 // locale: de-DE groups with "." and decimals with ",", money as a currency code, and number filters read that locale's separators
 {const f6=path.join(path.dirname(file),'locale.html');
  fs.writeFileSync(f6,build({title:'Locale',notes:'',config:{key:'loc',idCols:['id'],locale:'de-DE'},cols:[{k:'id',l:'Id'},{k:'n',l:'N',n:1,int:1},{k:'x',l:'X',n:1,dec:2},{k:'p',l:'Price',n:1,money:'EUR'},{k:'d',l:'Day',date:1}]},[{id:'a',n:12345,x:3.5,p:1999,d:'2026-03-04'},{id:'b',n:5,x:1234.25,p:20,d:'2026-05-01'}]));
  await page.goto(url.pathToFileURL(f6).href);const lc=await page.locator('#t tbody tr:first-child td').allInnerTexts();
  ok('locale de-DE: grouping, decimals, currency and dates',lc.includes('12.345')&&lc.includes('3,50')&&lc.some(t=>/1\.999\s?€/.test(t))&&lc.some(t=>/4\. ?März 2026|4\. ?Mär\.? 2026/.test(t)),lc.join(' | '));
  await page.evaluate("filt.x='>1.000,5';render()");
  ok('locale de-DE: number filter reads 1.000,5',await page.evaluate(()=>/** @type {any} */ (window)._shown.map((/** @type {any} */ d)=>d.id).join()==='b'))}
 // group:false: whole numbers without a thousands separator (years, ids); other whole numbers keep it
 const f2=path.join(path.dirname(file),'group.html');
 fs.writeFileSync(f2,build({title:'Years',notes:'',config:{key:'grp',idCols:['id']},cols:[{k:'id',l:'Id'},{k:'year',l:'Year',n:1,int:1,group:false},{k:'n',l:'Count',n:1,int:1}]},[{id:'a',year:2016,n:12345},{id:'b',year:1995,n:2000}]));
 await page.goto(url.pathToFileURL(f2).href);
 const cells=await page.locator('#t tbody tr:first-child td').allInnerTexts();
 ok('group:false shows whole numbers without a separator',cells.includes('2016')&&!cells.includes('2,016')&&cells.includes('12,345'),cells.join(' | '));
 await page.click('#t tbody tr:first-child td:first-child');
 // id: a number that names something
 {const f3=path.join(path.dirname(file),'id.html'),p3=await browser.newPage();fs.writeFileSync(f3,build({title:'Ids',notes:'',config:{key:'ids',idCols:['no']},cols:[{k:'no',l:'No',n:1,int:1,id:true},{k:'n',l:'Count',n:1,int:1}]},[{no:2016,n:12345},{no:4354,n:9},{no:4355,n:7}]));
  await p3.goto('file://'+f3);const c3=await p3.evaluate(()=>{return[[...document.querySelectorAll('#t tbody td')].map((/** @type {any} */ x)=>x.innerText.trim()).join('|'),!!document.querySelector('#t tfoot select[data-k="no"]'),!!document.querySelector('#t tfoot select[data-k="n"]')]});
  ok('id: no separator, and no average in the summary',/2016/.test(String(c3[0]))&&!/2,016|4,354/.test(String(c3[0]))&&!c3[1]&&c3[2]===true,JSON.stringify(c3));await p3.close()}
 ok('group:false in the details panel',(await page.locator('#detail').innerText()).includes('2016'));
 // presets (deprecated) are read as tags: a picker tag of the same name, merged with column tags; toggles may name a preset or a tag
 const f3=path.join(path.dirname(file),'presets.html');
 fs.writeFileSync(f3,build({title:'Presets',notes:'',config:{key:'pre',idCols:['id'],presets:{Short:['a'],Both:['b']},toggles:[{label:'Old',preset:'Short'},{label:'New',tag:'Both'}]},cols:[{k:'id',l:'Id'},{k:'a',l:'A'},{k:'b',l:'B'},{k:'c',l:'C',tags:['Both']}]},[{id:'x',a:'1',b:'2',c:'3'}]));
 await page.goto(url.pathToFileURL(f3).href);
 ok('presets show as tags (merged with column tags of the same name)',await page.evaluate(()=>JSON.stringify(SPEC_TAGS.Short)==='["a"]'&&JSON.stringify(SPEC_TAGS.Both)==='["b","c"]'&&!!/** @type {any} */ (document.querySelector('#cols button[data-t="Short"]'))&&!/** @type {any} */ (document.querySelector('#cols [data-p]'))));
 await page.check('#toggles input[data-t="0"]');
 ok('a toggle naming a preset shows that tag plus the identity columns',await page.evaluate(()=>COLS.filter((/** @type {any} */ c)=>!hidden.has(c.k)).map((/** @type {any} */ c)=>c.k).join()==='id,a'));
 await page.check('#toggles input[data-t="1"]');
 ok('a toggle naming a tag shows only that tag',await page.evaluate(()=>COLS.filter((/** @type {any} */ c)=>!hidden.has(c.k)).map((/** @type {any} */ c)=>c.k).join()==='id,b,c'&&!/** @type {any} */ (document.querySelector('#toggles input[data-t="0"]')).checked));
 // bool columns: yes/no spellings and true/false show as Yes / No, filter as a choice, JSON export keeps true / false
 const f4=path.join(path.dirname(file),'bool.html');
 fs.writeFileSync(f4,build({title:'Bool',notes:'',config:{key:'bool',idCols:['id'],toggles:[{label:'Yes only',filter:{col:'ok',match:'^Yes$'}}]},cols:[{k:'id',l:'Id'},{k:'ok',l:'OK',bool:1}]},[{id:'a',ok:true},{id:'b',ok:'no'},{id:'c',ok:'Y'},{id:'d',ok:null}]));
 await page.goto(url.pathToFileURL(f4).href);
 const bc=await page.locator('#t tbody td:nth-child(2)').allInnerTexts();
 ok('bool column shows Yes / No',JSON.stringify(bc.map(x=>x.replace(/[✓✗]\s*/,'').trim()))==='["Yes","No","Yes","—"]',bc.join(' | '));
 await page.check('#toggles input[data-t="0"]');
 ok('bool column filters as Yes / No',await page.evaluate(()=>/** @type {any} */ (window)._shown.map((/** @type {any} */ d)=>d.id).join()==='a,c'&&!!/** @type {any} */ (document.querySelector('#toggles .tcnt'))));
 const [dl]=await Promise.all([page.waitForEvent('download'),page.evaluate(()=>{/** @type {any} */ (document.getElementById('exp')).open=true;/** @type {any} */ (document.getElementById('json')).click()})]);
 const js=JSON.parse(fs.readFileSync(await dl.path(),'utf8'));
 ok('bool column exports true / false in JSON',js.length===2&&js[0].OK===true,JSON.stringify(js));
 // toggles: filter on "has a value" (present), and a filter combined with columns or a tag; unticking restores the earlier columns; view links round-trip
 const f5=path.join(path.dirname(file),'toggle-combo.html');
 const cfg5={key:'tcombo',idCols:['id'],toggles:[{label:'Wish list',filter:{col:'wish',present:true},columns:['cost']},{label:'Has maker',filter:{col:'maker',present:true}},{label:'Yes + tag',filter:{col:'wish',match:'^Yes$'},tag:'Money'},{label:'Bad cols',columns:['nope']}]};
 fs.writeFileSync(f5,build({title:'Combo',notes:'',config:cfg5,cols:[{k:'id',l:'Id'},{k:'wish',l:'Wish',bool:1},{k:'maker',l:'Maker',sel:1},{k:'cost',l:'Cost',n:1},{k:'note',l:'Note'},{k:'price',l:'Price',n:1,tags:['Money']}]},
  [{id:'a',wish:true,maker:'Benny',cost:5,note:'n1',price:9},{id:'b',wish:false,maker:'',cost:6,note:'n2',price:8},{id:'c',wish:'yes',maker:'Dewbauchee',cost:7,note:'n3',price:7},{id:'d',wish:null,maker:'Benny',cost:8,note:'n4',price:6}]));
 await page.goto(url.pathToFileURL(f5).href);
 const shownIds=()=>page.evaluate(()=>/** @type {any} */ (window)._shown.map((/** @type {any} */ d)=>d.id).join());
 const colsNow=()=>page.evaluate(()=>COLS.filter((/** @type {any} */ c)=>!hidden.has(c.k)).map((/** @type {any} */ c)=>c.k).join());
 ok('a toggle naming only unknown columns is dropped',await page.evaluate(()=>TOGGLES.length===3));
 await page.check('#toggles input[data-t="1"]');
 ok('present on a text choice column keeps rows with a value',await shownIds()==='a,c,d');
 await page.uncheck('#toggles input[data-t="1"]');
 await page.check('#toggles input[data-t="0"]');
 ok('present on a yes/no column keeps the Yes rows',await shownIds()==='a,c');
 ok('filter + columns shows only those columns plus the identity columns',await colsNow()==='id,cost');
 ok('the toggle is ticked while filter and columns both match',await page.evaluate(()=>/** @type {any} */ (document.querySelector('#toggles input[data-t="0"]')).checked));
 const st1=await page.evaluate(()=>JSON.parse(JSON.stringify(getState())));
 await page.uncheck('#toggles input[data-t="0"]');
 ok('unticking restores the earlier columns and rows',await colsNow()==='id,wish,maker,cost,note,price'&&await shownIds()==='a,b,c,d');
 await page.evaluate(()=>{hidden.add('note');saveHidden();drawCols();applyCols()});
 await page.check('#toggles input[data-t="0"]');await page.uncheck('#toggles input[data-t="0"]');
 ok('unticking restores a hand-made column choice',await colsNow()==='id,wish,maker,cost,price');
 await page.evaluate(()=>setAll(null));
 await page.evaluate(s=>applyState(s),st1);
 ok('a view link carrying the state restores the filter and the columns',await shownIds()==='a,c'&&await colsNow()==='id,cost'&&await page.evaluate(()=>/** @type {any} */ (document.querySelector('#toggles input[data-t="0"]')).checked));
 await page.uncheck('#toggles input[data-t="0"]');
 ok('unticking after a view link shows every column',await colsNow()==='id,wish,maker,cost,note,price'&&await shownIds()==='a,b,c,d');
 await page.check('#toggles input[data-t="2"]');
 ok('filter + tag shows the tag columns and filters',await colsNow()==='id,price'&&await shownIds()==='a,c');
 await page.uncheck('#toggles input[data-t="2"]');
 ok('an old state with a plain filter still loads',await page.evaluate(()=>{applyState({f:{wish:['Yes']}});return /** @type {any} */ (window)._shown.map((/** @type {any} */ d)=>d.id).join()==='a,c'}));
 await browser.close();
 console.log(fails?fails+' FAILED':'ALL PASSED');process.exit(fails?1:0);
})().catch(e=>{console.error(e);process.exit(1)});
