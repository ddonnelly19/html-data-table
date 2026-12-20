// Run-time loader, added to a page by build.js when the spec has config.source. Runs before the page script, which is held back as text.
// Fetches config.source.url, maps the records to rows with the shared mapping module (window.HDTMapping) and hands them to the page
// in W.__HDT_ROWS, with the fetch date in W.__HDT_META. If anything fails, the page starts with the rows built into it
// and a banner says so. No secrets belong here: the page is a public file, so config.source has no headers.
(function(){
  const W=/** @type {any} */ (window),C=W.__HDT_CFG,S=C.source,M=W.HDTMapping,url=S.url;
  const start=()=>{const h=document.getElementById("hdt-main"),el=document.createElement("script");el.textContent=/** @type {HTMLElement} */ (h).textContent;document.body.appendChild(el)};
  const banner=(/** @type {any} */ text,/** @type {any} */ state)=>{let b=document.getElementById("hdt-load");
    if(!b){b=document.createElement("div");b.id="hdt-load";b.setAttribute("role","status");
      b.style.cssText="margin:8px 12px;padding:8px 12px;border:1px solid var(--line,#ccc);border-radius:6px;background:var(--card,#fff);color:var(--ink,#111)";
      const m=document.querySelector("main")||document.body;m.insertBefore(b,m.firstChild)}
    b.textContent=text;b.dataset.state=state;return b};
  const guess=(/** @type {any} */ res)=>{if(S.format)return S.format;const p=url.split(/[?#]/)[0].toLowerCase(),t=(res.headers.get("content-type")||"").toLowerCase();
    return /\.csv$/.test(p)||t.includes("csv")?"csv":/\.(ndjson|jsonl)$/.test(p)||t.includes("ndjson")?"ndjson":"json"};
  const today=()=>{const d=new Date(),p=(/** @type {any} */ n)=>String(n).padStart(2,"0");return d.getFullYear()+"-"+p(d.getMonth()+1)+"-"+p(d.getDate())};
  const fail=(/** @type {any} */ e)=>{const msg=e&&e.message?e.message:String(e);
    W.__HDT_LOAD={url,ok:false,error:msg};
    banner("Could not load the data from "+url+" ("+msg+"). "+(C.snapshot?"Showing the copy saved in this page.":"This page has no saved copy."),"error");start()};
  banner("Loading the data from "+url+" …","loading");
  const get=(/** @type {string} */ u)=>fetch(u,{credentials:S.credentials||"same-origin",cache:"no-store"}).then(res=>{
    if(!res.ok)throw new Error("HTTP "+res.status);
    return res.text().then(text=>({text,res}))});
  // OData v4 (format "odata", or JSON with @odata.context / @odata.nextLink): read "value" and follow @odata.nextLink up to maxPages
  // A feed merge.js wrote keeps its provenance: hdt annotations on rows and values stay on the records (mapRows reads them), and the
  // set's @hdt.meta, @hdt.fetch and @hdt.provenance (the PROV-O link, resolved against the set's URL) go to the page's META.
  const odata=(/** @type {string} */ text,/** @type {string} */ u)=>{let j=JSON.parse(text),page=1,cut=false;const all=/** @type {any[]} */ ([]);const max=S.maxPages||20;
    const feed=/** @type {any} */ ({});if(j&&j["@hdt.meta"])feed.meta=j["@hdt.meta"];if(j&&j["@hdt.fetch"])feed.fetch=j["@hdt.fetch"];
    if(j&&typeof j["@hdt.provenance"]==="string")try{feed.provenance=new URL(j["@hdt.provenance"],new URL(u,location.href)).href}catch(e){}
    const take=(/** @type {any} */ o)=>{for(const r of Array.isArray(o&&o.value)?o.value:[]){const x=/** @type {any} */ ({});for(const k in r)if(!k.includes("@odata."))x[k]=r[k];all.push(x)}};
    take(j);
    /** @type {(base:string)=>Promise<void>} */ const next=(base)=>{const n=j&&j["@odata.nextLink"];if(!n)return Promise.resolve();if(page>=max){cut=true;return Promise.resolve()}
      const nu=new URL(n,new URL(base,location.href)).href;banner("Loading the data from "+url+" … page "+(page+1),"loading");
      return get(nu).then(({text})=>{j=JSON.parse(text);page++;take(j);return next(nu)})};
    return next(u).then(()=>({data:{value:all},src:Object.assign({},S,{records:"/value"}),note:cut?"stopped after "+max+" pages (maxPages); more rows are on the server":"",pages:page,feed}))};
  get(url).then(({text,res})=>{const format=guess(res);
    if(format==="odata")return odata(text,url);
    if(format==="json"){let j=null;try{j=JSON.parse(text)}catch(e){}if(j&&!Array.isArray(j)&&typeof j==="object"&&("@odata.context" in j||"@odata.nextLink" in j)&&(!S.records||S.records==="/value"))return odata(text,url)}
    return {data:M.parseText(text,format,S.dialect),src:S,note:"",pages:1,feed:/** @type {any} */ ({})};
  }).then(({data,src,note,pages,feed})=>{
    const at=today(),name=S.name||(function(){try{return new URL(url,location.href).host||"source"}catch(e){return"source"}})();
    const out=M.mapRows(src,data,C.cols,{source:name,retrieved:at,idCols:C.idCols,keyCol:C.keyCol}),rows=out.rows;
    const ids=C.idCols,seen=new Set();let dup=0;
    for(const r of rows){const k=JSON.stringify(ids.map((/** @type {any} */ i)=>String(r[i])));if(seen.has(k))dup++;else seen.add(k)}
    if(dup)throw new Error(dup+" of "+rows.length+" rows repeat an id ("+ids.join(", ")+"); refusing to show them");
    W.__HDT_ROWS=rows;W.__HDT_META=feed.meta&&feed.meta.asOf?Object.assign({},feed.meta):{asOf:at,sources:{[name]:at}};
    if(feed.fetch)W.__HDT_META.fetch=feed.fetch;if(feed.provenance)W.__HDT_META.provenance=feed.provenance;
    const bad=Object.entries(out.issues);
    W.__HDT_LOAD={url,ok:true,rows:rows.length,issues:out.issues,pages,note};
    if(note){banner("Loaded "+rows.length+" rows from "+url+"; "+note+".","warn")}
    else if(bad.length){banner("Loaded "+rows.length+" rows from "+url+"; "+bad.reduce((n,[,e])=>n+e.count,0)+" values could not be read ("+bad.slice(0,3).map(([k,e])=>e.count+"× "+k).join(", ")+(bad.length>3?", …":"")+").","warn")}
    else{const b=document.getElementById("hdt-load");if(b)b.remove()}
    start();
  }).catch(fail);
})();
