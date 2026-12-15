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
  fetch(url,{credentials:S.credentials||"same-origin",cache:"no-store"}).then(res=>{
    if(!res.ok)throw new Error("HTTP "+res.status);
    return res.text().then(text=>({text,format:guess(res)}))
  }).then(({text,format})=>{
    const at=today(),name=S.name||(function(){try{return new URL(url,location.href).host||"source"}catch(e){return"source"}})();
    const out=M.mapRows(S,M.parseText(text,format,S.dialect),C.cols,{source:name,retrieved:at,idCols:C.idCols,keyCol:C.keyCol}),rows=out.rows;
    const ids=C.idCols,seen=new Set();let dup=0;
    for(const r of rows){const k=JSON.stringify(ids.map((/** @type {any} */ i)=>String(r[i])));if(seen.has(k))dup++;else seen.add(k)}
    if(dup)throw new Error(dup+" of "+rows.length+" rows repeat an id ("+ids.join(", ")+"); refusing to show them");
    W.__HDT_ROWS=rows;W.__HDT_META={asOf:at,sources:{[name]:at}};
    const bad=Object.entries(out.issues);
    W.__HDT_LOAD={url,ok:true,rows:rows.length,issues:out.issues};
    if(bad.length){banner("Loaded "+rows.length+" rows from "+url+"; "+bad.reduce((n,[,e])=>n+e.count,0)+" values could not be read ("+bad.slice(0,3).map(([k,e])=>e.count+"× "+k).join(", ")+(bad.length>3?", …":"")+").","warn")}
    else{const b=document.getElementById("hdt-load");if(b)b.remove()}
    start();
  }).catch(fail);
})();
