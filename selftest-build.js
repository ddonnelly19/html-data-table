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
 await browser.close();
 console.log(fails?fails+' FAILED':'ALL PASSED');process.exit(fails?1:0);
})().catch(e=>{console.error(e);process.exit(1)});
