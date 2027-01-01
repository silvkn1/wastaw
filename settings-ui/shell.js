"use strict";
const invoke=window.__TAURI__.core.invoke;
const select=document.getElementById("accounts"),measure=document.getElementById("account-size"),cards=document.getElementById("cards");
const tabs=document.getElementById("tabs"),addTab=document.getElementById("add-tab");
let busy=false,again=false,activeId=null,known=[];
function fitSelectedName(){const text=select.selectedOptions[0]?.textContent||"Contas";measure.textContent=text;select.title=text;}
function el(tag,cls,text){const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e;}
function plusIcon(){const svg=document.createElementNS("http://www.w3.org/2000/svg","svg"),path=document.createElementNS("http://www.w3.org/2000/svg","path");svg.setAttribute("viewBox","0 0 24 24");svg.setAttribute("aria-hidden","true");path.setAttribute("d","M12 5v14 M5 12h14");svg.appendChild(path);return svg;}
// One tab per account, shown while the window has data-tabs (see sessions.rs).
// Every unread count redraws them: the buttons stay, so a click between press and
// release still counts, and nothing is touched when nothing changed.
let drawn="",marked=null;
const privacy=document.getElementById("privacy"),focus=document.getElementById("focus");
function fillTab(b,a,reachable){
  const face=el("span","face"),parts=[face,el("span","tab-name",a.name)],where=a.detached?t("em outra janela"):a.asleep?t("suspensa, abra para receber mensagens"):"";
  b.setAttribute("aria-selected",String(a.selected));b.tabIndex=reachable?0:-1;
  if(a.color)b.style.setProperty("--own",a.color);else b.style.removeProperty("--own");
  if(a.photo){const img=el("img");img.src=a.photo;img.alt="";face.appendChild(img);}else face.textContent=a.initial;
  face.setAttribute("aria-hidden","true");
  if(a.count){const badge=el("span","tab-count",a.count);badge.setAttribute("aria-hidden","true");parts.push(badge);}
  b.replaceChildren(...parts);
  if(a.detached)b.dataset.detached="";else delete b.dataset.detached;
  if(a.asleep)b.dataset.asleep="";else delete b.dataset.asleep;
  b.title=a.name+(where?" · "+where:"");
  b.setAttribute("aria-label",a.name+(a.count?" · "+a.unread+" "+t("conversas não lidas"):"")+(where?" · "+where:""));
  b.onclick=()=>{if(dragged){dragged=false;return;}choose(a);};
  return b;
}
function newTab(id){
  const b=el("button","tab");b.type="button";b.dataset.id=id;b.setAttribute("role","tab");
  // A name such as "Rosa" is not the colour (see i18n.js).
  b.setAttribute("translate","no");
  return b;
}
function drawTabs(){
  const list=Profiles.tabs(known,activeId),chosen=list.find(a=>a.selected);
  // Without a chat page below there is nothing to blur or to focus on.
  privacy.hidden=focus.hidden=!chosen;
  const now=JSON.stringify([list,t("em outra janela"),t("suspensa, abra para receber mensagens")]);
  if(now!==drawn){
    drawn=now;
    // The last clicked tab stays activeElement while WhatsApp has the keyboard.
    const focused=document.hasFocus()&&tabs.contains(document.activeElement)&&document.activeElement.dataset.id;
    const reachable=list.find(a=>a.id===focused)||chosen||list[0],old=[...tabs.children];
    const next=list.map(a=>fillTab(old.find(b=>b.dataset.id===a.id)||newTab(a.id),a,a===reachable));
    if(next.length!==old.length||next.some((b,i)=>b!==old[i])){
      tabs.replaceChildren(...next);
      const back=focused&&next.find(b=>b.dataset.id===focused);if(back)back.focus({preventScroll:true});
    }
  }
  if(chosen&&chosen.id!==marked)[...tabs.children].find(b=>b.dataset.id===chosen.id).scrollIntoView({block:"nearest",inline:"nearest"});
  marked=chosen?chosen.id:null;
}
window.addEventListener("i18n",()=>{drawTabs();drawCards(known,activeId);});
function choose(a){
  // Marked at once; an account in its own window leaves this one as it is.
  const before=activeId;
  if(!a.detached&&a.id!==activeId){activeId=a.id;drawTabs();}
  invoke("open_account",{id:a.id}).catch(()=>{if(activeId===a.id)activeId=before;drawTabs();refresh();});
}
// The tab menu is a native one (see tabmenu.rs): the bar is too low for one here.
const tabOf=node=>[...tabs.children].find(b=>b===node||b.contains(node));
function tabMenu(b,x,y){invoke("account_tab_menu",{id:b.dataset.id,x,y}).catch(()=>{});}
// The menu keys are handled on keydown (not every system has them); Windows may
// send a contextmenu event for the same press, which must not open a second menu.
let keyed=0;
tabs.addEventListener("contextmenu",e=>{const b=tabOf(e.target);if(!b)return;e.preventDefault();if(Date.now()-keyed>500)tabMenu(b,e.clientX,e.clientY);});
// Drag a tab to reorder. Pointer events: the webview's own drag and drop is taken
// by the file drop handler on Windows.
let drag=null,dragged=false;
function dropDrag(){if(drag)delete drag.b.dataset.dragging;drag=null;}
tabs.addEventListener("pointerdown",e=>{
  dragged=false;dropDrag();
  const b=tabOf(e.target);drag=b&&e.button===0?{b,x:e.clientX,moving:false}:null;
});
tabs.addEventListener("pointermove",e=>{
  if(!drag)return;
  // Released outside the bar before the capture: no pointerup came.
  if(!(e.buttons&1)){dropDrag();return;}
  if(drag.moving||Math.abs(e.clientX-drag.x)<8)return;
  // Captured only now, so that a plain click stays a click.
  drag.moving=true;drag.b.setPointerCapture(e.pointerId);drag.b.dataset.dragging="";
});
tabs.addEventListener("pointercancel",dropDrag);
tabs.addEventListener("lostpointercapture",dropDrag);
tabs.addEventListener("pointerup",e=>{
  const done=drag;drag=null;
  if(!done||!done.moving)return;
  delete done.b.dataset.dragging;
  // The click that may follow this release chooses nothing.
  dragged=true;setTimeout(()=>{dragged=false;},0);
  const all=[...tabs.children],others=all.filter(b=>b!==done.b),rtl=document.documentElement.dir==="rtl";
  const at=others.filter(b=>{const r=b.getBoundingClientRect(),mid=r.left+r.width/2;return rtl?mid>e.clientX:mid<e.clientX;}).length;
  const ids=others.map(b=>b.dataset.id);ids.splice(at,0,done.b.dataset.id);
  if(ids.some((id,i)=>id!==all[i].dataset.id))invoke("reorder_accounts",{ids}).catch(()=>refresh());
});
tabs.onkeydown=e=>{
  const all=[...tabs.children],at=all.indexOf(document.activeElement);if(at<0)return;
  if(e.key==="ContextMenu"||e.key==="F10"&&e.shiftKey){
    e.preventDefault();keyed=Date.now();
    const r=all[at].getBoundingClientRect();tabMenu(all[at],r.left,r.bottom);return;
  }
  const step=document.dir==="rtl"||document.documentElement.dir==="rtl"?-1:1;
  const to={ArrowRight:at+step,ArrowLeft:at-step,Home:0,End:all.length-1}[e.key];if(to===undefined)return;
  e.preventDefault();
  const next=all[(to+all.length)%all.length];all.forEach(b=>{b.tabIndex=b===next?0:-1;});next.focus();
};
// A mouse wheel moves the tabs sideways when they do not all fit.
tabs.addEventListener("wheel",e=>{if(e.deltaY&&!e.deltaX&&tabs.scrollWidth>tabs.clientWidth){e.preventDefault();tabs.scrollLeft+=e.deltaY;}},{passive:false});
addTab.onclick=()=>invoke("open_app_panel",{section:"accounts"});
// One card per account (photo or initial, name, unread badge) plus an "add" card
// that opens Settings, where accounts are created. The grid wraps.
function drawCards(list,current){
  cards.replaceChildren();
  for(const a of Profiles.sorted(list)){
    const li=el("li"),b=el("button","card");b.type="button";b.dataset.id=a.id;
    if(a.id===current)b.setAttribute("aria-current","true");
    const avatar=el("span","avatar");
    if(a.photo){const img=el("img");img.src=a.photo;img.alt="";avatar.appendChild(img);}else avatar.textContent=Profiles.initial(a.name);
    b.setAttribute("translate","no");b.append(avatar,el("span","card-name",a.name));
    if(a.is_default)b.appendChild(el("span","card-sub",t("Conta inicial")));
    if(Profiles.color(a.color)){const dot=el("span","dot");dot.setAttribute("aria-hidden","true");dot.style.background=a.color;b.appendChild(dot);}
    const count=Profiles.badgeText(a.unread);
    if(count){const badge=el("span","count",count);badge.setAttribute("aria-hidden","true");b.appendChild(badge);}
    b.setAttribute("aria-label",a.name+(count?" · "+a.unread+" "+t("conversas não lidas"):""));
    b.onclick=()=>invoke("open_account",{id:a.id}).catch(()=>refresh());
    li.appendChild(b);cards.appendChild(li);
  }
  const li=el("li"),add=el("button","card add");add.type="button";
  const avatar=el("span","avatar");avatar.appendChild(plusIcon());
  add.append(avatar,el("span","card-name","Adicionar conta"));
  add.onclick=()=>invoke("open_app_panel",{section:"accounts"});
  li.appendChild(add);cards.appendChild(li);
}
window.refresh=async(currentId)=>{
  if(currentId!==undefined)activeId=currentId;
  if(busy){again=true;return;}busy=true;
  try{
    const list=await invoke("list_accounts"),previous=select.value;
    select.replaceChildren();
    for(const a of list){const option=document.createElement("option");option.value=a.id;option.textContent=a.name+(a.unread?" · "+a.unread:"");select.appendChild(option);}
    const chosen=activeId||previous||list.find(a=>a.is_default)?.id;
    if(list.some(a=>a.id===chosen))select.value=chosen;
    fitSelectedName();
    known=list;drawTabs();
    drawCards(list,activeId);
  }catch{}finally{busy=false;if(again){again=false;refresh();}}
};
document.getElementById("settings").onclick=()=>invoke("open_app_panel");
privacy.onclick=()=>invoke("open_privacy_panel").catch(()=>{});
focus.onclick=()=>invoke("toggle_focus_mode").catch(()=>{});
// The page below has the same shortcuts (window.rs, bridge.js).
window.addEventListener("keydown",e=>{
  if(e.ctrlKey===e.metaKey||e.altKey||e.repeat)return;
  const accounts=e.shiftKey&&e.code==="KeyA";
  if(!accounts&&(e.shiftKey||e.key!==","))return;
  e.preventDefault();invoke("open_app_panel",accounts?{section:"accounts"}:{}).catch(()=>{});
});
// The logo opens the same account menu as the switcher next to it (issue #128).
document.getElementById("logo").onclick=()=>{select.focus();try{select.showPicker();}catch{}};
select.onchange=()=>{fitSelectedName();invoke("open_account",{id:select.value}).catch(()=>refresh());};
refresh();
