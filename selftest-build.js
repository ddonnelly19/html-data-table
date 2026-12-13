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
 await browser.close();
 console.log(fails?fails+' FAILED':'ALL PASSED');process.exit(fails?1:0);
})().catch(e=>{console.error(e);process.exit(1)});
