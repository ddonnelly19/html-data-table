// Data management page inside the table's Data window (packages/table/template.html). The window loads this page in a frame and
// shows one tab of it at a time: sections carry data-tab (sources, columns or problems). Opened on its own, or framed by a page
// that does not send "show", the page stays whole. Messages, checked to come from the other side:
//   from the window  {hdt:'show', tab, id?, edit?, colors?, save?}   show a tab, or the tab that has element id; edit toggles Edit settings;
//                    save: the table page saves files (it runs in the claude.ai artifact viewer, whose downloads this frame can't reach)
//   to the window    {hdt:'ready'}, {hdt:'tab', tab}, {hdt:'edit', on}, {hdt:'values', q} (open the Values tab on q), {hdt:'close'},
//                    {hdt:'save', name, blob} (only after save)
(function(){
'use strict';
const W=/** @type {any} */ (window);if(window.parent===window)return;
const root=document.documentElement,post=(/** @type {Record<string,any>} */ m)=>window.parent.postMessage(m,'*');
const editBtn=()=>/** @type {HTMLElement|null} */ (document.getElementById('editbtn'));
let live=false;
/** Show the tab that has this row or section, and mark the row. */
function go(/** @type {string} */ id){
  const flow=/^flow-/.test(id),t=document.getElementById(flow?'flow':id),s=t&&/** @type {HTMLElement|null} */ (t.closest('[data-tab]'));if(!t||!s)return;
  setTab(s.dataset.tab||'');
  if(flow){if(W.hdtFlowOpen)W.hdtFlowOpen(id);return}
  document.querySelectorAll('.target').forEach(x=>x.classList.remove('target'));if(t!==s)t.classList.add('target');
  const nav=document.querySelector('nav');t.style.scrollMarginTop=(nav?nav.offsetHeight:0)+40+'px';t.scrollIntoView();
  if(!t.hasAttribute('tabindex'))t.tabIndex=-1;t.focus({preventScroll:true})}
function setTab(/** @type {string} */ tab){if(root.dataset.win===tab)return;root.dataset.win=tab;scrollTo(0,0);post({hdt:'tab',tab})}
function start(){live=true;root.classList.add('win');
  const b=editBtn();if(b)b.addEventListener('click',()=>post({hdt:'edit',on:b.getAttribute('aria-pressed')==='true'}));
  // capture: before manage-flow.js follows a flow link. A hash link in a srcdoc frame would load the table into the frame.
  document.addEventListener('click',e=>{const a=/** @type {any} */ (e.target).closest('a[href]');if(!a)return;const h=a.getAttribute('href'),pv=/[#/]provenance=(.*)$/.exec(h);
    if(a.classList.contains('pv')&&pv){e.preventDefault();try{post({hdt:'values',q:JSON.parse(decodeURIComponent(pv[1]))})}catch(x){}}
    else if(h.startsWith('#')){e.preventDefault();go(decodeURIComponent(h.slice(1)))}},true);
  document.addEventListener('keydown',e=>{if(e.key!=='Escape'||e.defaultPrevented||document.querySelector('dialog[open]'))return;const t=/** @type {any} */ (e.target);
    if(t.matches&&t.matches('input,select,textarea'))t.blur();else post({hdt:'close'})})}
window.addEventListener('message',e=>{const m=e.data;if(e.source!==window.parent||!m||m.hdt!=='show')return;
  if(!live)start();
  for(const k in m.colors||{})if(/^(bg|fg|mute|line|acc|head|warn|bad)$/.test(k))root.style.setProperty('--'+k,m.colors[k]);
  if(m.save)W.hdtSave=(/** @type {string} */ name,/** @type {Blob} */ blob)=>post({hdt:'save',name,blob});  // at once: after a promise WebKit names the wrong sender
  if(m.dark!=null)root.style.colorScheme=m.dark?'dark':'light';
  if(m.id&&document.getElementById(/^flow-/.test(m.id)?'flow':m.id))go(m.id);else if(m.tab)setTab(m.tab);
  const b=editBtn();if(m.edit&&b)b.click()});
const css=document.createElement('style');css.textContent=`.win header h1,.win header>.mute,.win #editbtn,.win [data-tab]{display:none}.win:not([data-win=sources]) header{display:none}.win header{padding-top:4px}
${['sources','columns','problems'].map(t=>`.win[data-win=${t}] section[data-tab=${t}]{display:block}.win[data-win=${t}] nav [data-tab=${t}]{display:inline}`).join('')}`;document.head.appendChild(css);
post({hdt:'ready'});
})();
