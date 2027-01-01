#!/usr/bin/env node
// Self-test for image thumbnail columns (img:1): thumbnails, empty and broken images, the larger view, details, export and validation.
// Usage: node selftest-img.js   (needs Playwright, like selftest.js)
const path=require('path'),fs=require('fs'),os=require('os'),url=require('url');
const pw=require('playwright');
const {build}=require('./build.js'),{validate}=require('./validate.js');
let fails=0;
/** @param {string} name @param {any} cond @param {string} [info] */
const ok=(name,cond,info='')=>{console.log((cond?'PASS ':'FAIL ')+name+(info?'  ('+info+')':''));if(!cond)fails++};
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'hdt-img-'));
const PNG='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const cols=[{k:'name',l:'Name'},{k:'pic',l:'Photo',img:1,alt:'caption'},{k:'caption',l:'Caption'},{k:'n',l:'Price',n:1,int:1}];
const rows=[
 {name:'Alpha',pic:PNG,caption:'Alpha front view',n:30},
 {name:'Beta',pic:'missing-beta.png',caption:'',n:20},
 {name:'Gamma',pic:null,caption:'',n:10},
 {name:'Delta',pic:'javascript:alert(1)',caption:'',n:40}];
/** @param {Record<string, any>} [extra] */
const spec=extra=>({title:'Img',notes:'',config:Object.assign({key:'img',idCols:['name'],fileName:'img',freeze:1},extra),cols:JSON.parse(JSON.stringify(cols)),meta:{asOf:'2026-12-14',sources:{}}});
const copy=()=>JSON.parse(JSON.stringify(rows));
const file=path.join(dir,'img.html'),vfile=path.join(dir,'img-virtual.html');
fs.writeFileSync(file,build(spec(),copy()));
fs.writeFileSync(vfile,build(spec({virtual:true}),copy()));
// validation
ok('validate: a valid image column has no errors',!validate(spec(),copy()).errors.length,validate(spec(),copy()).errors.join('; '));
ok('validate: a javascript: address is a warning',validate(spec(),copy()).warnings.some(w=>/Delta/.test(w)&&/pic/.test(w)));
{const s=spec();s.cols[1].n=1;ok('validate: img cannot also be a number column',validate(s,copy()).errors.some(e=>/img/.test(e)))}
{const s=spec();s.cols[1].imgW=0;ok('validate: imgW must be a positive whole number',validate(s,copy()).errors.some(e=>/imgW/.test(e)))}
{const s=spec();s.cols[1].alt=5;ok('validate: alt must be a field name',validate(s,copy()).errors.some(e=>/alt/.test(e)))}
{const r=copy();r[0].pic=7;ok('validate: an image value must be text',validate(spec(),r).errors.some(e=>/pic/.test(e)))}
(async()=>{
 const b=await pw[/** @type {'chromium'} */ (process.env.HDT_BROWSER||'chromium')].launch(),ctx=await b.newContext({viewport:{width:1300,height:800},acceptDownloads:true}),p=await ctx.newPage(),/** @type {string[]} */ errs=[];
 p.on('pageerror',e=>errs.push(e.message));p.on('console',m=>{if(m.type()==='error'&&!/Failed to load resource|Not allowed to load local resource/.test(m.text()))errs.push(m.text())});
 /** @param {string} f */
 const open=async f=>{await p.goto(url.pathToFileURL(f).href);await p.evaluate(()=>localStorage.clear());await p.reload();await p.waitForTimeout(300)};
 const box=(/** @type {string} */ sel)=>p.evaluate((/** @type {string} */ s)=>{const r=/** @type {any} */ (document.querySelector(s)).getBoundingClientRect();return [Math.round(r.width),Math.round(r.height)].join('x')},sel);
 await open(file);
 ok('a thumbnail shows for the row with a loadable address',await p.locator('#t tbody button.thumb img').count()===1);
 ok('thumbnails are lazy-loaded, at a fixed size, with alt text',await p.evaluate(()=>{const i=/** @type {any} */ (document.querySelector('#t tbody tr[data-k] button.thumb img'));return i.loading==='lazy'&&i.getAttribute('width')==='64'&&i.getAttribute('height')==='48'&&i.alt==='Alpha front view'}));
 ok('a missing address and an unsafe address show an empty box of the same size',await p.locator('#t tbody span.thumb.none').count()>=2&&await box('#t tbody span.thumb.none')==='64x48');
 ok('an unsafe address is never loaded',await p.evaluate(()=>!document.querySelector('#t tbody [src^="javascript"]')));
 // broken image: swapped for the empty box in place
 await p.waitForFunction(()=>document.querySelectorAll('#t tbody button.thumb').length===1,null,{timeout:4000}).catch(()=>{});
 ok('a broken image becomes the empty value, with the box size kept',await p.locator('#t tbody button.thumb').count()===1&&await p.locator('#t tbody span.thumb.none').count()===3&&await box('#t tbody span.thumb.none')==='64x48');
 ok('the empty box says "No image" to a screen reader',await p.evaluate(()=>/No image/.test(/** @type {any} */ (document.querySelector('#t tbody span.thumb.none')).textContent)));
 // header, search
 ok('the image column has no filter box',await p.evaluate(()=>{const i=[...document.querySelectorAll('#t thead tr.h th')].findIndex(t=>/Photo/.test(/** @type {any} */ (t).textContent));return i>=0&&!document.querySelectorAll('#t thead tr.f th')[i].querySelector('input')}));
 await p.evaluate(()=>{const th=[...document.querySelectorAll('#t thead tr.h th')].find(t=>/Photo/.test(/** @type {any} */ (t).textContent));/** @type {any} */ (th).click()});
 ok('clicking the image header does not sort',await p.evaluate(()=>sortL.length===0));
 await p.fill('#q','missing-beta');await p.waitForTimeout(200);
 ok('search does not match the address text',await p.evaluate(()=>/** @type {any} */ (window)._shown.length===0));
 await p.fill('#q','');await p.waitForTimeout(200);
 // larger view
 await p.click('#t tbody button.thumb');await p.waitForTimeout(200);
 ok('clicking a thumbnail opens a larger view with alt text',await p.evaluate(()=>{const d=/** @type {any} */ (document.getElementById('imgm'));const i=d.querySelector('img');return d.open&&i&&i.alt==='Alpha front view'&&/Alpha front view/.test(d.textContent)}));
 await p.keyboard.press('Escape');await p.waitForTimeout(150);
 ok('Escape closes the larger view',await p.evaluate(()=>!/** @type {any} */ (document.getElementById('imgm')).open));
 await p.focus('#t tbody button.thumb');await p.keyboard.press('Enter');await p.waitForTimeout(200);
 ok('Enter on a focused thumbnail opens the larger view',await p.evaluate(()=>/** @type {any} */ (document.getElementById('imgm')).open));
 await p.click('#imgm button');await p.waitForTimeout(150);
 ok('the Close button closes it',await p.evaluate(()=>!/** @type {any} */ (document.getElementById('imgm')).open));
 ok('opening the larger view does not open the details panel',await p.evaluate(()=>!/** @type {any} */ (document.getElementById('detail')).classList.contains('open')));
 // details
 await p.click('#t tbody tr[data-k] td:nth-child(1)');await p.waitForTimeout(300);
 ok('the details panel shows a larger thumbnail',await p.evaluate(()=>{const t=/** @type {any} */ (document.querySelector('#detail button.thumb'));return !!t&&t.getBoundingClientRect().width>=200}),await p.evaluate(()=>/** @type {any} */ (document.getElementById('detail')).innerHTML.slice(0,200)));
 await p.keyboard.press('Escape');
 // cards
 await p.evaluate(()=>{/** @type {any} */ (document.getElementById('disp')).open=true});await p.selectOption('#layoutsel','cards');await p.waitForTimeout(300);
 ok('cards: thumbnails show too',await p.locator('#t tbody button.thumb img').count()===1&&await p.locator('#t tbody span.thumb.none').count()===3);
 await p.selectOption('#layoutsel','table');await p.waitForTimeout(200);
 // export
 const dl=async(/** @type {string} */ id)=>{await p.evaluate(()=>{/** @type {any} */ (document.getElementById('exp')).open=true});const [d]=await Promise.all([p.waitForEvent('download'),p.click('#'+id)]);return fs.readFileSync(await d.path(),'utf8')};
 const csv=await dl('csv');ok('CSV writes the address',csv.includes(PNG)&&csv.includes('Photo'));
 const js=JSON.parse(await dl('json'));const rowsJ=Array.isArray(js)?js:js.rows||js.data||[];
 const alpha=rowsJ.find((/** @type {any} */ r)=>r.Name==='Alpha'),gamma=rowsJ.find((/** @type {any} */ r)=>r.Name==='Gamma');
 ok('JSON writes {url}, and null for no image',alpha&&alpha.Photo&&alpha.Photo.url===PNG&&gamma&&gamma.Photo===null,JSON.stringify(alpha&&alpha.Photo));
 ok('Markdown writes the address',(await dl('md')).includes('missing-beta.png'));
 // crop: each row's spot on one shared picture
 {const cs=(/** @type {any} */ crop,/** @type {any} */ x)=>({...spec(x),cols:[{k:'name',l:'Name'},{k:'spot',l:'Spot',img:1,imgW:80,imgH:40,crop:{src:PNG,bounds:[-100,-50,100,50],from:'xy',span:40,...crop}},{k:'xy',l:'XY',list:1}]});
  const cr=()=>[{name:'A',xy:[{v:'0, 0'},{v:'10.5, -5'},{v:'10.9, -5.2'}]},{name:'B',xy:['500, 0']},{name:'C',xy:[]},{name:'D',xy:['-100, 50']}];
  ok('validate: crop needs a picture, bounds and an existing column',!validate(cs({}),cr()).errors.length&&[{src:''},{bounds:[1,2,3]},{bounds:[1,2,1,3]},{from:'nope'},{span:0}].every(x=>validate(cs(x),cr()).errors.some(e=>/crop/.test(e))),validate(cs({}),cr()).errors.join('; '));
  for(const virtual of [undefined,true]){const f=path.join(dir,'crop'+(virtual?'-v':'')+'.html'),v=virtual?' (virtual rows)':'';fs.writeFileSync(f,build(cs({},virtual?{virtual}:{}),cr()));await open(f);
   const got=await p.evaluate(()=>['A','B','C','D'].map(k=>{const t=/** @type {any} */ (document.querySelector('#t tbody tr[data-k="'+k+'"] .thumb'));return t.classList.contains('none')?'none':t.style.backgroundSize+' @ '+t.style.backgroundPosition}).join(' | '));
   ok('crop: each thumbnail is centred on its first position; outside or none is empty'+v,got==='400px 200px @ -160px -80px | none | none | 400px 200px @ 40px 20px',got);
   ok('crop: the picture is the background, in the page once'+v,await p.evaluate(u=>getComputedStyle(/** @type {any} */ (document.querySelector('#t .thumb.crop'))).backgroundImage.includes(u)&&[...document.querySelectorAll('style')].map(s=>s.textContent||'').join('').split(u).length===2,PNG))}
  await p.click('#t tbody button.thumb');ok('crop: clicking opens the larger view at that position',await p.evaluate(()=>{const d=/** @type {any} */ (document.getElementById('imgm')),c=d.querySelector('.crop');return d.open&&c.getBoundingClientRect().width>=400&&/A at 0, 0/.test(d.textContent)}));await p.keyboard.press('Escape');
  await p.evaluate(()=>{openDetail('A')});ok('crop: the details panel shows every position, once when two are almost the same',await p.locator('#detail button.thumb.crop').count()===2);
  await p.evaluate(()=>{closeDetail()});  // the panel covers the Export menu
  const j=JSON.parse(await dl('json'));ok('crop: exports leave the column out',!JSON.stringify(j).includes('"Spot"')&&JSON.stringify(j).includes('10.5, -5'))}
 // virtual rows keep a fixed row height
 await open(vfile);
 ok('virtual rows: thumbnails show and rows keep one height',await p.evaluate(()=>{if(!virtNow)return false;const h=[...document.querySelectorAll('#t tbody tr[data-k]')].map(r=>Math.round(r.getBoundingClientRect().height));return h.length>=3&&new Set(h).size===1}));
 ok('no console errors',errs.length===0,errs.slice(0,2).join(' | '));
 await b.close();fs.rmSync(dir,{recursive:true,force:true});
 console.log(fails?`${fails} FAILED`:'ALL PASSED');process.exit(fails?1:0)})().catch(e=>{console.error(e);process.exit(1)});
