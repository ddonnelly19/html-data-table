#!/usr/bin/env node
// Self-test for build.js: values holding script tags, placeholder names or "$" patterns reach the page unchanged and do not break it.
// Usage: node selftest-build.js   (needs Playwright, like selftest.js)
const path=require('path'),fs=require('fs'),os=require('os'),url=require('url');
const pw=require('playwright');
const {build}=require('./build.js');
const v='</script><!--<script> __TITLE__ __NOTES__ $& $1';
const html=build({title:'Hostile values',notes:'',config:{key:'hostile',idCols:['id'],x:v},cols:[{k:'id',l:v}],meta:{asOf:v,sources:{}}},[{id:v}]);
let fails=0;const ok=(name,cond,info='')=>{console.log((cond?'PASS ':'FAIL ')+name+(info?'  ('+info+')':''));if(!cond)fails++};
const get=n=>JSON.parse(html.match(new RegExp('^const '+n+'=(.*);$','m'))[1]);
ok('only the template closes the script',html.split('</script>').length===2);
(async()=>{
 ok('data, config, columns and meta are unchanged',get('DATA')[0].id===v&&get('CONFIG').x===v&&get('COLS')[0].l===v&&get('META').asOf===v);
 const file=path.join(fs.mkdtempSync(path.join(os.tmpdir(),'hdt-build-')),'hostile.html');fs.writeFileSync(file,html);
 const browser=await pw[process.env.HDT_BROWSER||'chromium'].launch(),page=await browser.newPage(),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.goto(url.pathToFileURL(file).href);
 ok('page loads without errors',!errors.length,errors.join('; '));
 ok('the value is shown as text',(await page.locator('tbody').first().innerText()).includes('__NOTES__ $& $1'));
 // group:false: whole numbers without a thousands separator (years, ids); other whole numbers keep it
 const f2=path.join(path.dirname(file),'group.html');
 fs.writeFileSync(f2,build({title:'Years',notes:'',config:{key:'grp',idCols:['id']},cols:[{k:'id',l:'Id'},{k:'year',l:'Year',n:1,int:1,group:false},{k:'n',l:'Count',n:1,int:1}]},[{id:'a',year:2016,n:12345},{id:'b',year:1995,n:2000}]));
 await page.goto(url.pathToFileURL(f2).href);
 const cells=await page.locator('#t tbody tr:first-child td').allInnerTexts();
 ok('group:false shows whole numbers without a separator',cells.includes('2016')&&!cells.includes('2,016')&&cells.includes('12,345'),cells.join(' | '));
 await page.click('#t tbody tr:first-child td:first-child');
 ok('group:false in the details panel',(await page.locator('#detail').innerText()).includes('2016'));
 // presets (deprecated) are read as tags: a picker tag of the same name, merged with column tags; toggles may name a preset or a tag
 const f3=path.join(path.dirname(file),'presets.html');
 fs.writeFileSync(f3,build({title:'Presets',notes:'',config:{key:'pre',idCols:['id'],presets:{Short:['a'],Both:['b']},toggles:[{label:'Old',preset:'Short'},{label:'New',tag:'Both'}]},cols:[{k:'id',l:'Id'},{k:'a',l:'A'},{k:'b',l:'B'},{k:'c',l:'C',tags:['Both']}]},[{id:'x',a:'1',b:'2',c:'3'}]));
 await page.goto(url.pathToFileURL(f3).href);
 ok('presets show as tags (merged with column tags of the same name)',await page.evaluate(()=>JSON.stringify(SPEC_TAGS.Short)==='["a"]'&&JSON.stringify(SPEC_TAGS.Both)==='["b","c"]'&&!!document.querySelector('#cols button[data-t="Short"]')&&!document.querySelector('#cols [data-p]')));
 await page.check('#toggles input[data-t="0"]');
 ok('a toggle naming a preset shows that tag plus the identity columns',await page.evaluate(()=>COLS.filter(c=>!hidden.has(c.k)).map(c=>c.k).join()==='id,a'));
 await page.check('#toggles input[data-t="1"]');
 ok('a toggle naming a tag shows only that tag',await page.evaluate(()=>COLS.filter(c=>!hidden.has(c.k)).map(c=>c.k).join()==='id,b,c'&&!document.querySelector('#toggles input[data-t="0"]').checked));
 // bool columns: yes/no spellings and true/false show as Yes / No, filter as a choice, JSON export keeps true / false
 const f4=path.join(path.dirname(file),'bool.html');
 fs.writeFileSync(f4,build({title:'Bool',notes:'',config:{key:'bool',idCols:['id'],toggles:[{label:'Yes only',filter:{col:'ok',match:'^Yes$'}}]},cols:[{k:'id',l:'Id'},{k:'ok',l:'OK',bool:1}]},[{id:'a',ok:true},{id:'b',ok:'no'},{id:'c',ok:'Y'},{id:'d',ok:null}]));
 await page.goto(url.pathToFileURL(f4).href);
 const bc=await page.locator('#t tbody td:nth-child(2)').allInnerTexts();
 ok('bool column shows Yes / No',JSON.stringify(bc.map(x=>x.replace(/[✓✗]\s*/,'').trim()))==='["Yes","No","Yes","—"]',bc.join(' | '));
 await page.check('#toggles input[data-t="0"]');
 ok('bool column filters as Yes / No',await page.evaluate(()=>window._shown.map(d=>d.id).join()==='a,c'&&!!document.querySelector('#toggles .tcnt')));
 const [dl]=await Promise.all([page.waitForEvent('download'),page.evaluate(()=>{document.getElementById('exp').open=true;document.getElementById('json').click()})]);
 const js=JSON.parse(fs.readFileSync(await dl.path(),'utf8'));
 ok('bool column exports true / false in JSON',js.length===2&&js[0].OK===true,JSON.stringify(js));
 await browser.close();
 console.log(fails?fails+' FAILED':'ALL PASSED');process.exit(fails?1:0);
})().catch(e=>{console.error(e);process.exit(1)});
