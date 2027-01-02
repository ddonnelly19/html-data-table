// Checks a spec and its rows before build.js fills the template. Returns {errors, warnings} (lists of strings).
// The shapes are documented in reference/columns.md, reference/config.md and docs/data-model.md.
/** @param {any} v @returns {boolean} */
const isObj=v=>v!=null&&typeof v==='object'&&!Array.isArray(v);
/** @param {any} v @returns {v is string} */
const isStr=v=>typeof v==='string';
const DATE=/^\d{4}-\d{2}-\d{2}/,ISO_D=/^\d{4}(-\d{2}(-\d{2}([T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?)?)?$/,RANKS=['preferred','normal','deprecated'];

/** @param {any} spec @param {any} rows @returns {{errors:string[], warnings:string[]}} */
function validate(spec,rows){
  const E=/** @type {string[]} */ ([]),W=/** @type {string[]} */ ([]);
  if(!isObj(spec))return{errors:['spec: must be a JSON object'],warnings:W};
  if(!isStr(spec.title))E.push('spec.title: a string is required');
  for(const k of['subtitle','notes'])if(spec[k]!=null&&!isStr(spec[k]))E.push(`spec.${k}: must be a string`);
  /** @type {any} */ const cfg=spec.config;
  if(!isObj(cfg))E.push('spec.config: an object is required');
  const cols=spec.cols,keys=/** @type {Set<string>} */ (new Set());
  if(!Array.isArray(cols)||!cols.length)E.push('spec.cols: a non-empty list of columns is required');
  else cols.forEach((c,i)=>{
    const at=`cols[${i}]`+(isObj(c)&&isStr(c.k)?` (${c.k})`:'');
    if(!isObj(c)){E.push(at+': must be an object');return}
    if(!isStr(c.k)||!c.k)E.push(at+': k (the data field) is required');
    else if(keys.has(c.k))E.push(at+': duplicate k');else keys.add(c.k);
    if(!isStr(c.l))E.push(at+': l (the label) is required');
    if(c.heat!=null&&!(typeof c.heat==='number'&&c.heat>0))E.push(at+': heat must be a positive number (the scale max)');
    if(c.id!=null&&c.id!==0&&c.id!==1&&typeof c.id!=='boolean')E.push(at+': id must be true or false (true: a number that names something, without separators or averages)');
    if(c.better!=null&&!['high','low','none'].includes(c.better))E.push(at+': better must be "high", "low" or "none"');
    if(c.bool&&(c.n||c.money||c.heat))E.push(at+': bool (a yes/no column) cannot also be a number column');
    if(c.group!=null&&typeof c.group!=='boolean')E.push(at+': group must be true or false (false: whole numbers without a thousands separator)');
    if(c.dec!=null&&!Number.isInteger(c.dec))E.push(at+': dec must be a whole number');
    if(c.money!=null&&!(c.money===1||c.money===true||isStr(c.money)))E.push(at+': money must be 1 or a unit string');
    if(c.tags!=null&&!(Array.isArray(c.tags)&&c.tags.every(isStr)))E.push(at+': tags must be a list of names');
    for(const k of['link','tip','unit'])if(c[k]!=null&&!isStr(c[k]))E.push(`${at}: ${k} must be a string`);
    if(c.badge!=null&&!(isObj(c.badge)&&isStr(c.badge.t)))E.push(at+': badge must be {t, tip}');
    if(c.date&&(c.n||c.money||c.heat||c.bool||c.list||c.src||c.img))E.push(at+': date cannot also be a number, yes/no, list, image or source-links column');
    if(c.n&&c.sel)W.push(at+': n and sel together; numbers get range filters, not a choice list');
    if(c.list&&(c.n||c.money||c.heat||c.bool||c.src))E.push(at+': list (several values per cell) cannot also be a number, yes/no or source-links column');
    if(c.img&&(c.n||c.sel||c.list||c.src||c.money||c.bool||c.heat))E.push(at+': img (a thumbnail of an image address) cannot also be a number, choice, list, yes/no or source-links column');
    if(c.alt!=null&&!isStr(c.alt))E.push(at+': alt must be the name of a data field holding the alt text');
    for(const k of['imgW','imgH'])if(c[k]!=null&&!(Number.isInteger(c[k])&&c[k]>0))E.push(at+': '+k+' must be a whole number of pixels above 0');
    if(c.crop!=null){const x=c.crop,B=isObj(x)&&x.bounds;
      if(!c.img||!isObj(x)||!isStr(x.src)||!x.src||!isStr(x.from)||!(Array.isArray(B)&&B.length===4&&B.every(v=>typeof v==='number'&&isFinite(v))&&B[0]!==B[2]&&B[1]!==B[3])||(x.span!=null&&!(x.span>0)))E.push(at+': crop (with img) must be {src: image address, bounds: [left, bottom, right, top], from: column with the positions, span: width shown}');
      else if(!cols.some((/** @type {any} */ q)=>isObj(q)&&q.k===x.from))E.push(`${at}: crop.from "${x.from}" is not a column`)}
    if(c.valueLinks!=null){if(!isObj(c.valueLinks)||!Object.values(c.valueLinks).every((/** @type {any} */ l)=>Array.isArray(l)&&l.every((/** @type {any} */ x)=>isObj(x)&&isStr(x.t)&&/^https?:\/\//i.test(x.url))))E.push(at+': valueLinks must be {value: [{t, url}]} with http(s) addresses');
      if(c.n||c.list||c.src||c.img||c.money||c.bool||c.heat||c.date||c.wide)E.push(at+': valueLinks is for plain text columns')}
    if(c.listMax!=null&&!(Number.isInteger(c.listMax)&&c.listMax>0))E.push(at+': listMax must be a whole number above 0 (items shown in the table)');
  });
  if(isObj(cfg)){
    if(!Array.isArray(cfg.idCols)||!cfg.idCols.length)E.push('config.idCols: a non-empty list of column keys is required');
    else for(const k of cfg.idCols)if(keys.size&&!keys.has(k))E.push(`config.idCols: "${k}" is not a column`);
    if(cfg.keyCol!=null&&!isStr(cfg.keyCol))E.push('config.keyCol: must be a data field name');
    if(cfg.parentCol!=null){if(!isStr(cfg.parentCol))E.push('config.parentCol: must be a data field name');else if(!isStr(cfg.keyCol))E.push('config.parentCol: needs config.keyCol, the unique data field its values refer to')}
    if(cfg.childrenOpen!=null&&typeof cfg.childrenOpen!=='boolean')E.push('config.childrenOpen: must be true or false');
    if(cfg.childLabel!=null&&!isStr(cfg.childLabel))E.push('config.childLabel: must be text');
    if(cfg.presets!=null){if(!isObj(cfg.presets))E.push('config.presets: must be {name: [column keys]}');
      else for(const[n,l]of Object.entries(cfg.presets)){if(!Array.isArray(l))E.push(`config.presets.${n}: must be a list of column keys`);
        else for(const k of l)if(keys.size&&!keys.has(k))W.push(`config.presets.${n}: "${k}" is not a column`)}}
    if(cfg.status!=null&&!(isObj(cfg.status)&&isStr(cfg.status.col)&&Array.isArray(cfg.status.colors)))E.push('config.status: must be {col, colors: [[regex, color]]}');
    else if(cfg.status)for(const[i,p]of cfg.status.colors.entries()){try{new RegExp(p[0])}catch(e){E.push(`config.status.colors[${i}]: bad regex ${p[0]}`)}}
    if(cfg.toggles!=null&&!Array.isArray(cfg.toggles))E.push('config.toggles: must be a list');
    else if(cfg.toggles){const known=new Set([...Object.keys(isObj(cfg.tags)?cfg.tags:{}),...Object.keys(isObj(cfg.presets)?cfg.presets:{}),...(Array.isArray(spec.cols)?spec.cols:[]).flatMap((/** @type {any} */ c)=>c&&Array.isArray(c.tags)?c.tags:[])]);
      cfg.toggles.forEach((/** @type {any} */ t,/** @type {number} */ i)=>{const n=t&&(t.tag??t.preset);if(n!=null&&!known.has(n))W.push(`config.toggles[${i}]: "${n}" is not a tag (or preset)`);
        if(t&&t.group!=null&&(!isStr(t.group)||!t.filter))E.push(`config.toggles[${i}].group: must be a name, on a filter toggle`);
        if(t&&t.filter){if(!isObj(t.filter)||!isStr(t.filter.col))E.push(`config.toggles[${i}].filter: needs a col`);else if(t.filter.match==null&&t.filter.present!==true)E.push(`config.toggles[${i}].filter: give a match regex or present: true`)}
        if(t&&t.columns!=null){if(!Array.isArray(t.columns)||!t.columns.every(isStr))E.push(`config.toggles[${i}].columns: must be a list of column keys`);else if(keys.size)for(const k of t.columns)if(!keys.has(k))W.push(`config.toggles[${i}].columns: "${k}" is not a column`);if(t.group!=null)W.push(`config.toggles[${i}]: a grouped toggle only filters; columns is ignored`)}})}
    if(cfg.source!=null){const s=cfg.source;
      if(!isObj(s))E.push('config.source: must be {url, format, records, fields}');
      else{const web=(/** @type {string} */ k,/** @type {any} */ v)=>{if(!isStr(v)||!v)E.push(`config.source.${k}: a URL or relative path is required`);
          else if(/^[a-z][a-z0-9+.-]*:/i.test(v)&&!/^https?:/i.test(v))E.push(`config.source.${k}: only http(s) or a relative path`)};
        if(s.url!=null&&s.manifest!=null)E.push('config.source: give url or manifest, not both');
        else if(s.manifest!=null){web('manifest',s.manifest);if(s.format==='odata')E.push('config.source.format: odata does not apply to a manifest')}
        else web('url',s.url);
        if(s.manifest==null){for(const k of['base','transform','concurrency','onError'])if(s[k]!=null)E.push(`config.source.${k}: only with a manifest`)}
        else{if(s.base!=null&&!isStr(s.base))E.push('config.source.base: must be a URL or path the manifest\'s file names are read against');
          if(s.transform!=null&&!(isStr(s.transform)&&/^[A-Za-z_$][\w$]*$/.test(s.transform)))E.push('config.source.transform: must be the name of a function in window.HDT_TRANSFORM');
          if(s.concurrency!=null&&!(Number.isInteger(s.concurrency)&&s.concurrency>0&&s.concurrency<=64))E.push('config.source.concurrency: must be a whole number from 1 to 64');
          if(s.onError!=null&&!['fail','skip'].includes(s.onError))E.push('config.source.onError: must be fail or skip')}
        if(s.cache!=null&&!['default','no-store','reload','no-cache','force-cache'].includes(s.cache))E.push('config.source.cache: must be default, no-store, reload, no-cache or force-cache (a fetch cache mode)');
        if(s.provenance!=null&&typeof s.provenance!=='boolean')E.push('config.source.provenance: must be true or false');
        if(s.format!=null&&!['json','ndjson','csv','tsv','odata'].includes(s.format))E.push('config.source.format: must be json, ndjson, csv, tsv or odata');
        if(s.maxPages!=null&&!(Number.isInteger(s.maxPages)&&s.maxPages>0))E.push('config.source.maxPages: must be a whole number above 0 (OData pages to follow)');
        if(s.dialect!=null&&!(isObj(s.dialect)&&(s.dialect.delimiter==null||(isStr(s.dialect.delimiter)&&s.dialect.delimiter.length===1))&&(s.dialect.quoteChar==null||(isStr(s.dialect.quoteChar)&&s.dialect.quoteChar.length===1))))E.push('config.source.dialect: must be {delimiter, quoteChar, header} with one-character delimiter and quoteChar');
        if(s.records!=null&&!(isStr(s.records)&&(s.records===''||s.records[0]==='/')))E.push('config.source.records: must be a JSON Pointer such as /items');
        if(s.fields!=null&&!isObj(s.fields))E.push('config.source.fields: must be {column key: mapping}');
        else for(const k of Object.keys(s.fields||{}))if(keys.size&&!keys.has(k))W.push(`config.source.fields.${k}: "${k}" is not a column`);
        if(s.headers!=null)E.push('config.source.headers: not supported (the page is a public file; do not put secrets in it)');
        if(s.credentials!=null&&!['omit','same-origin','include'].includes(s.credentials))E.push('config.source.credentials: must be omit, same-origin or include')}}
    if(cfg.locale!=null){let okL=false;try{okL=isStr(cfg.locale)&&(cfg.locale==='auto'||Intl.getCanonicalLocales(cfg.locale).length===1)}catch(e){}if(!okL)E.push('config.locale: must be a language tag such as "de-DE", or "auto"')}
    if(cfg.linkTo!=null){const t=cfg.linkTo;
      if(!isObj(t)||!Array.isArray(t.match)||!t.match.every(isStr)||!Array.isArray(t.options)||!t.options.length||!t.options.every((/** @type {any} */ o)=>isObj(o)&&isStr(o.name)&&o.name&&/^https?:\/\//i.test(o.url)))E.push('config.linkTo: must be {label, match: [regex], options: [{name, url}]} with http(s) addresses');
      else for(const r of t.match){try{new RegExp(r)}catch(e){E.push('config.linkTo.match: bad regex '+r)}}}
    if(cfg.layout!=null&&!['auto','table','cards'].includes(cfg.layout))E.push('config.layout: must be auto, table or cards');
  }
  const meta=spec.meta;
  if(meta!=null){
    if(!isObj(meta))E.push('spec.meta: must be {asOf, sources: {name: date}}');
    else{if(meta.sources!=null&&!isObj(meta.sources))E.push('meta.sources: must be {name: "YYYY-MM-DD"}');
      else for(const[n,d]of Object.entries(meta.sources||{}))if(!isStr(d)||!DATE.test(d))W.push(`meta.sources["${n}"]: "${d}" is not a YYYY-MM-DD fetch date`)}
  }
  if(!Array.isArray(rows))E.push('data: must be a list of row objects');
  else{
    const num=Array.isArray(cols)?cols.filter(c=>isObj(c)&&c.n&&!c.src&&!c.list):[],dates=Array.isArray(cols)?cols.filter(c=>isObj(c)&&c.date):[],lists=Array.isArray(cols)?cols.filter(c=>isObj(c)&&c.list):[],src=Array.isArray(cols)?cols.filter(c=>isObj(c)&&c.src):[];
    const ids=isObj(cfg)&&Array.isArray(cfg.idCols)?cfg.idCols:[];
    const imgs=Array.isArray(cols)?cols.filter(c=>isObj(c)&&c.img):[];
    let shown=0;const err=(/** @type {string} */ m)=>{if(shown++<20)E.push(m)};
    rows.forEach((r,i)=>{
      const at=`row ${i}`+(isObj(r)&&ids.length?' ('+ids.map((/** @type {string} */ k)=>r[k]).join(', ')+')':'');
      if(!isObj(r)){err(at+': must be an object');return}
      for(const c of num){const v=r[c.k];if(!(v==null||v==='—'||(typeof v==='number'&&isFinite(v))))err(`${at}: ${c.k} must be a number or null, got ${JSON.stringify(v)}`)}
      for(const c of dates){const v=r[c.k];if(!(v==null||v===''||v==='—'||(isStr(v)&&ISO_D.test(v.trim()))))err(`${at}: ${c.k} must be an ISO date (YYYY-MM-DD, YYYY-MM, YYYY or a date-time) or null, got ${JSON.stringify(v)}`)}
      const item=(/** @type {any} */ x)=>isStr(x)||typeof x==='number'||(isObj(x)&&(isStr(x.v)||typeof x.v==='number')&&(x.url==null||isStr(x.url))&&(x.note==null||isStr(x.note)));
      for(const c of lists){const v=r[c.k];if(Array.isArray(v))for(const x of v)if(isObj(x)&&isStr(x.url)&&!/^https?:\/\//i.test(x.url))W.push(`${c.k}: item "${x.v}" has a url that is not an http(s) address; it shows as plain text`);if(!(v==null||isStr(v)||typeof v==='number'||(Array.isArray(v)&&v.every(item))))err(`${at}: ${c.k} must be a list of strings or {v, url, note}, got ${JSON.stringify(v)}`)}
      for(const c of imgs){const v=r[c.k];if(!(v==null||isStr(v)))err(`${at}: ${c.k} must be an image address (text) or null, got ${JSON.stringify(v)}`);else if(isStr(v)&&v&&v!=='—'&&/^[a-z][a-z0-9+.-]*:/i.test(v)&&!/^(https?:|data:image\/)/i.test(v))W.push(`${at}: ${c.k} is not an http(s) or data:image address; it shows as "No image"`)}
      for(const c of src){const v=r[c.k];if(v!=null&&!(Array.isArray(v)&&v.every(s=>isObj(s)&&isStr(s.n))))err(`${at}: ${c.k} must be a list of {n, u}`)}
      if(r.dis!=null){if(!isObj(r.dis)||!Object.values(r.dis).every(l=>Array.isArray(l)&&l.every(x=>isObj(x)&&'s' in x)))err(at+': dis must be {column: [{s, v}]}');
        else for(const k in r.dis)if(keys.size&&!keys.has(k))W.push(`${at}: dis.${k} is not a column`)}
      if(r.disShown!=null&&!isStr(r.disShown)&&!isObj(r.disShown))err(at+': disShown must be a source name or {column: source}');
      if(r.claims!=null&&!(isObj(r.claims)&&Object.values(r.claims).every(l=>Array.isArray(l)&&l.every(x=>isObj(x)&&RANKS.includes(x.rank)&&Array.isArray(x.refs)&&x.refs.every((/** @type {any} */ f)=>isObj(f)&&isStr(f.source))))))
        err(at+': claims must be {column: [{value, rank: preferred|normal|deprecated, refs: [{source, record, field, original, retrieved}]}]}');
    });
    if(isObj(cfg)&&isStr(cfg.keyCol)){  // keyCol is the row key in the page (stars, compare, details, links, parents): one value per row, never repeated
      const seen=new Map(),dup=/** @type {any[][]} */ ([]);let blank=0;
      rows.forEach((r,i)=>{if(!isObj(r))return;const v=r[cfg.keyCol];if(v==null||v===''||v==='—'){blank++;return}const k=String(v);if(seen.has(k))dup.push([k,seen.get(k),i]);else seen.set(k,i)});
      if(blank)err(`config.keyCol: ${blank} row(s) have no ${cfg.keyCol} value; every row needs its own key`);
      if(dup.length)err(`config.keyCol: ${dup.length} row(s) repeat a ${cfg.keyCol} value, e.g. ${JSON.stringify(dup[0][0])} in rows ${dup[0][1]} and ${dup[0][2]}; keyCol values must be unique`)}
    if(isObj(cfg)&&isStr(cfg.parentCol)&&isStr(cfg.keyCol)){  // parents must be rows, and must not loop
      const by=new Map(rows.filter(isObj).map((/** @type {any} */ r)=>[String(r[cfg.keyCol]),r])),par=(/** @type {any} */ r)=>{const v=r[cfg.parentCol];return v==null||v===''||v==='—'?null:by.get(String(v))||null};
      const lost=rows.filter(r=>isObj(r)&&r[cfg.parentCol]!=null&&r[cfg.parentCol]!==''&&r[cfg.parentCol]!=='—'&&!par(r));
      if(lost.length)W.push(`config.parentCol: ${lost.length} row(s) name a parent that is not a row (shown as top-level rows), e.g. ${JSON.stringify(lost[0][cfg.parentCol])}`);
      if(rows.some(r=>{if(!isObj(r))return false;let p=par(r),n=0;while(p&&p!==r&&n++<1000)p=par(p);return p===r}))err('config.parentCol: rows are their own ancestor (a loop in parent links)')}
    if(shown>20)E.push(`… and ${shown-20} more row errors`);
  }
  return{errors:E,warnings:[...new Set(W)].slice(0,20)};
}
module.exports={validate};
