#!/usr/bin/env node
// Self-test for parent rows (config.parentCol): nesting, sort, filter context, collapse, views, cards, virtual rows, export and validation.
// Usage: node selftest-tree.js   (needs Playwright, like selftest.js)
const path=require('path'),fs=require('fs'),os=require('os'),url=require('url');
const pw=require('playwright');
const {build}=require('./build.js'),{validate}=require('../model/validate.js');
let fails=0;
/** @param {string} name @param {any} cond @param {string} [info] */
const ok=(name,cond,info='')=>{console.log((cond?'PASS ':'FAIL ')+name+(info?'  ('+info+')':''));if(!cond)fails++};
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'hdt-tree-'));
const cols=[{k:'name',l:'Name'},{k:'kind',l:'Kind',sel:1},{k:'n',l:'Price',n:1,int:1}];
const rows=[
 {id:'v',name:'Vitello',kind:'Base',n:50,parent:null},
 {id:'v3',name:'Vitello GT',kind:'Variant',n:90,parent:'v'},
 {id:'v1',name:'Vitello Classic',kind:'Variant',n:70,parent:'v'},
 {id:'v4',name:'Vitello GT Mk2',kind:'Special',n:120,parent:'v3'},
 {id:'b',name:'Banshee',kind:'Base',n:80,parent:''},
 {id:'o',name:'Orphan',kind:'Variant',n:10,parent:'ghost'},
 {id:'c',name:'Comet',kind:'Base',n:60}];
/** @param {Record<string, any>} [extra] */
/** @param {Record<string, any>} [extra] */
const spec=extra=>({title:'Tree',notes:'',config:Object.assign({key:'tree',idCols:['name'],keyCol:'id',parentCol:'parent',fileName:'tree',freeze:1},extra),cols,meta:{asOf:'2026-12-14',sources:{}}});
const copy=()=>JSON.parse(JSON.stringify(rows));
const file=path.join(dir,'tree.html'),cfile=path.join(dir,'tree-closed.html'),vfile=path.join(dir,'tree-virtual.html');
fs.writeFileSync(file,build(spec(),copy()));
fs.writeFileSync(cfile,build(spec({childrenOpen:false}),copy()));
fs.writeFileSync(vfile,build(spec({virtual:true}),copy()));
// validation
ok('validate: a valid tree has no errors',!validate(spec(),copy()).errors.length,validate(spec(),copy()).errors.join('; '));
ok('validate: a parent that is not a row is a warning',validate(spec(),copy()).warnings.some(w=>/ghost/.test(w)));
ok('validate: parentCol needs keyCol',validate(Object.assign(spec(),{config:{key:'t',idCols:['name'],parentCol:'parent'}}),copy()).errors.some(e=>/keyCol/.test(e)));
{const loop=copy();loop[0].parent='v4';ok('validate: a loop in parent links is an error',validate(spec(),loop).errors.some(e=>/own ancestor/.test(e)))}
{const d=copy();d[1].id=d[0].id;ok('validate: a repeated keyCol value is an error (#174)',validate(spec(),d).errors.some(e=>/repeat a id value/.test(e)),validate(spec(),d).errors.join('; '))}
{const d=copy();delete d[1].id;ok('validate: a row without a keyCol value is an error (#174)',validate(spec(),d).errors.some(e=>/have no id value/.test(e)))}
{const sp=/** @type {any} */ (spec());sp.config.idCols=['name','kind'];delete sp.config.keyCol;delete sp.config.parentCol;const d=copy().slice(0,2);d[0].name='a|b';d[0].kind='c';d[1].name='a';d[1].kind='b|c';
 const r=require('child_process').spawnSync(process.execPath,['-e',`require(${JSON.stringify(path.join(__dirname,'build.js'))}).build(${JSON.stringify(sp)},${JSON.stringify(d)})`],{encoding:'utf8'});
 ok('build: idCols that collide once joined with "|" stop the build (#174)',r.status!==0&&/joined with/.test(r.stderr),r.stderr.slice(0,200))}
ok('validate: childrenOpen must be true or false',validate(spec({childrenOpen:'no'}),copy()).errors.some(e=>/childrenOpen/.test(e)));
(async()=>{
 const b=await pw[/** @type {'chromium'} */ (process.env.HDT_BROWSER||'chromium')].launch(),ctx=await b.newContext({viewport:{width:1300,height:800},acceptDownloads:true}),p=await ctx.newPage(),/** @type {string[]} */ errs=[];
 p.on('pageerror',e=>errs.push(e.message));p.on('console',m=>{if(m.type()==='error')errs.push(m.text())});
 /** @param {string} f */
 /** @param {string} f */
 const open=async f=>{await p.goto(url.pathToFileURL(f).href);await p.evaluate(()=>localStorage.clear());await p.reload()};
 const shown=()=>p.evaluate(()=>/** @type {any} */ (window)._shown.map((/** @type {any} */ d)=>d.id).join());
 /** @param {string} k @param {string} v */
 /** @param {string} k @param {string} v */
 const setF=(k,v)=>p.evaluate((/** @type {[string,string]} */ [k,v])=>applyState({f:{[k]:[v]}}),/** @type {[string,string]} */ ([k,v]));
 await open(file);
 ok('children sit under their parent, in sort order (identity column), grandchild under its parent',await shown()==='b,c,o,v,v1,v3,v4',await shown());
 const dom=()=>p.evaluate(()=>[.../** @type {any} */ (document.querySelectorAll('#t tbody tr[data-k]'))].map(tr=>({k:tr.dataset.k,ch:tr.classList.contains('ch'),ml:parseInt((tr.querySelector('.tw')||{style:{}}).style.marginLeft||'0'),tgl:!!tr.querySelector('.tgl'),cnt:(tr.querySelector('.tgl .kc')||{}).textContent})));
 let d=await dom(),V=/** @type {any} */ (d.find(x=>x.k==='v')),V3=/** @type {any} */ (d.find(x=>x.k==='v3'));
 ok('parent has an arrow and a child count; children are indented',V.tgl&&V.cnt==='2'&&V3.ch&&V3.ml===18&&/** @type {any} */ (/** @type {any} */ (d.find(x=>x.k==='v4'))).ml===36&&V3.cnt==='1',JSON.stringify([V,V3]));
 ok('a row whose parent is missing is a normal top-level row',!/** @type {any} */ (/** @type {any} */ (d.find(x=>x.k==='o'))).ch&&!/** @type {any} */ (/** @type {any} */ (d.find(x=>x.k==='o'))).tgl);
 // sort: children stay with the parent, sorted the same way
 await p.click('#t thead tr.h th:nth-child(3)');await p.waitForTimeout(100);
 ok('sort by price (first click is descending): parents ordered, each family together, children ordered',await shown()==='b,c,v,v3,v4,v1,o',await shown());
 await p.click('#t thead tr.h th:nth-child(3)');await p.waitForTimeout(100);
 ok('sort ascending: families reversed, children reversed',await shown()==='o,v,v1,v3,v4,c,b',await shown());
 await p.click('#reset');await p.waitForTimeout(100);
 // collapse
 await p.click('#t tbody tr[data-k="v"] .tgl');await p.waitForTimeout(100);
 ok('clicking the arrow hides the whole family; details stay closed',await shown()==='b,c,o,v'&&!await p.evaluate(()=>/** @type {any} */ (document.getElementById('detail')).classList.contains('open')),await shown());
 ok('the arrow keeps focus and says it is closed',await p.evaluate(()=>/** @type {any} */ (document.activeElement).classList.contains('tgl')&&/** @type {any} */ (document.activeElement).getAttribute('aria-expanded')==='false'));
 ok('count line says rows are in closed groups',/Showing 7 of 7 \(3 more in closed groups\)/.test(/** @type {string} */ (/** @type {string} */ (await p.textContent('#count')))),/** @type {string} */ (/** @type {string} */ (await p.textContent('#count'))));
 // view link carries the state
 const hash=await p.evaluate(()=>location.hash);ok('view link holds the closed parent',/xf/.test(decodeURIComponent(hash)),decodeURIComponent(hash));
 await p.reload();ok('state survives a reload from the link',await shown()==='b,c,o,v',await shown());
 // keyboard
 await p.focus('#t tbody tr[data-k="v"]');await p.keyboard.press('ArrowRight');await p.waitForTimeout(100);
 ok('ArrowRight opens the focused parent',await shown()==='b,c,o,v,v1,v3,v4'&&await p.evaluate(()=>/** @type {any} */ (document.activeElement).dataset.k==='v'));
 await p.keyboard.press('ArrowLeft');await p.waitForTimeout(100);ok('ArrowLeft closes it',await shown()==='b,c,o,v');
 // the box: default for all
 ok('the Show children box is on screen and follows the default (ticked)',await p.evaluate(()=>!/** @type {any} */ (document.getElementById('treelbl')).hidden&&/** @type {any} */ (document.getElementById('treeon')).checked));
 await p.uncheck('#treeon');await p.waitForTimeout(100);
 ok('unticking Show children closes every parent',await shown()==='b,c,o,v');
 await p.evaluate(()=>{/** @type {any} */ (document.querySelector('#t tbody tr[data-k="v"] .tgl')).click()});await p.waitForTimeout(100);
 ok('one parent can be opened on its own after that',await shown()==='b,c,o,v,v1,v3');
 await p.check('#treeon');await p.waitForTimeout(100);ok('ticking it again opens every parent',await shown()==='b,c,o,v,v1,v3,v4');
 // filtering: a matching child keeps its parent (context)
 await setF('kind','Special');
 ok('a matching grandchild keeps its parents, marked as context',await shown()==='v,v3,v4'&&await p.evaluate(()=>[.../** @type {any} */ (document.querySelectorAll('#t tbody tr.ctx'))].map(t=>t.dataset.k).join())==='v,v3');
 ok('count counts only the rows that match',/Showing 1 of 7/.test(/** @type {string} */ (/** @type {string} */ (await p.textContent('#count')))),/** @type {string} */ (/** @type {string} */ (await p.textContent('#count'))));
 await p.uncheck('#treeon');await p.waitForTimeout(100);ok('closed default: context parents still open to show the match',await shown()==='v,v3,v4',await shown());
 await p.click('#reset');await p.check('#treeon');await p.waitForTimeout(100);
 // search
 await p.fill('#q','mk2');await p.waitForTimeout(100);ok('search also keeps the parents',await shown()==='v,v3,v4',await shown());await p.fill('#q','');
 // export holds rows under closed parents and a Parent column
 await p.click('#t tbody tr[data-k="v"] .tgl');await p.waitForTimeout(100);
 const csv=async()=>{await p.evaluate(()=>{/** @type {any} */ (document.getElementById('exp')).open=true});const [dl]=await Promise.all([p.waitForEvent('download'),p.click('#csv')]);return fs.readFileSync(await dl.path(),'utf8').replace(/^﻿/,'').split(/\r\n/)};
 let L=await csv();
 ok('CSV holds every matching row (also those under a closed parent), in tree order, with a Parent column',L[0]==='Name,Kind,Price,Parent'&&L.length===8&&L[4]==='Vitello,Base,50,'&&L[5]==='Vitello Classic,Variant,70,v'&&L[6]==='Vitello GT,Variant,90,v'&&L[7]==='Vitello GT Mk2,Special,120,v3',L.join(' | '));
 await setF('kind','Special');L=await csv();ok('CSV leaves out context parents that do not match',L.length===2&&/Vitello GT Mk2/.test(L[1]),L.join(' | '));
 await p.click('#reset');
 // views
 await p.click('#t tbody tr[data-k="v"] .tgl');await p.waitForTimeout(100);
 const st=await p.evaluate(()=>getState());ok('getState holds the closed parent',Array.isArray(st.xf)&&st.xf[0]==='v',JSON.stringify(st));
 await p.evaluate(()=>applyState({}));ok('a view without it opens every parent again',await shown()==='b,c,o,v,v1,v3,v4');
 await p.evaluate(()=>applyState({xo:0,xf:['b']}));ok('a view can close all and open one (Banshee has no children, so nothing changes)',await shown()==='b,c,o,v');
 // cards
 await p.evaluate(()=>applyState({}));await p.evaluate(()=>{/** @type {any} */ (document.getElementById('disp')).open=true});await p.selectOption('#layoutsel','cards');await p.waitForTimeout(300);
 ok('cards: children are cards with an arrow on the parent',await p.evaluate(()=>/** @type {any} */ (document.querySelectorAll('#t tbody tr.ch')).length===3&&!!/** @type {any} */ (document.querySelector('#t tbody tr[data-k="v"] .tgl'))));
 ok('cards: a child card shows the accent bar, a top-level card does not',await p.evaluate(()=>getComputedStyle(/** @type {any} */ (document.querySelector('#t tbody tr.ch'))).boxShadow!=='none'&&getComputedStyle(/** @type {any} */ (document.querySelector('#t tbody tr[data-k="b"]'))).boxShadow==='none'));
 await p.click('#t tbody tr[data-k="v"] .tgl');await p.waitForTimeout(100);ok('cards: the arrow closes the family',await shown()==='b,c,o,v');
 await p.selectOption('#layoutsel','table');await p.waitForTimeout(200);
 // details on a child
 await p.evaluate(()=>applyState({}));await p.click('#t tbody tr[data-k="v3"] td:nth-child(2)');await p.waitForTimeout(250);
 ok('details open on a child row',await p.evaluate(()=>detKey==='v3'&&/** @type {any} */ (document.getElementById('detail')).classList.contains('open')));
 // changing theme or density redraws the decorations without redrawing rows: the arrow must not be added twice
 await p.evaluate(()=>{/** @type {any} */ (document.getElementById('disp')).open=true});
 for(const [sel,v] of [['themesel','dark'],['themesel','auto'],['densesel','compact'],['densesel','comfortable']])await p.selectOption('#'+sel,v);
 ok('changing theme or density does not repeat the parent arrow',await p.evaluate(()=>document.querySelectorAll('#t tbody tr[data-k="v"] .tw').length===1&&document.querySelectorAll('#t tbody tr[data-k="v"] .cmpb').length===1));
 await p.keyboard.press('Escape');
 // default closed
 await open(cfile);ok('childrenOpen:false starts with every parent closed',await shown()==='b,c,o,v',await shown());
 ok('the box starts unticked',await p.evaluate(()=>!/** @type {any} */ (document.getElementById('treeon')).checked));
 // virtual rows
 await open(vfile);
 ok('virtual rows: tree order and arrows work',await shown()==='b,c,o,v,v1,v3,v4'&&await p.evaluate(()=>virtNow&&!!/** @type {any} */ (document.querySelector('#t tbody tr[data-k="v"] .tgl'))));
 await p.click('#t tbody tr[data-k="v"] .tgl');await p.waitForTimeout(150);ok('virtual rows: closing hides the family',await shown()==='b,c,o,v');
 ok('no console errors',errs.length===0,errs.slice(0,2).join(' | '));
 await b.close();fs.rmSync(dir,{recursive:true,force:true});
 console.log(fails?`${fails} FAILED`:'ALL PASSED');process.exit(fails?1:0)})().catch(e=>{console.error(e);process.exit(1)});
