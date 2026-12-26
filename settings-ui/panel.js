"use strict";
(function(){
  const invoke=window.__TAURI__.core.invoke, isWindows=/Win/.test(navigator.platform||navigator.userAgent);
  const back=document.getElementById("back-to-chat");const single=isWindows||!!window.__WHATRUST_SINGLE__;back.hidden=!single;
  let diagnosticsBusy=false, timer;
  // Forms that are only kept by their own button.
  const forms=["mode_editor","reply_editor","issues_form"].map(id=>document.getElementById(id));
  for(const form of forms)form.addEventListener("input",()=>{form.dataset.edited="1";});
  // A new lock password that was typed but not switched on.
  const passwords=["lock_pw1","lock_pw2"].map(id=>document.getElementById(id));
  const typedPassword=()=>!document.getElementById("lock-disabled").hidden&&passwords.some(field=>field.value);
  const unsaved=()=>proxyIncomplete()||proxyError||typedPassword()||forms.some(form=>!form.hidden&&form.dataset.edited);
  async function close(){
    // Leaving the focused field fires its change, so a half-typed value is saved.
    const field=document.activeElement;if(field&&field.blur)field.blur();
    if(!await settle())return;
    if(unsaved() && !await Dlg.confirm("As alterações ainda não foram salvas.",{title:"Voltar sem salvar?",okLabel:"Voltar"}))return;
    await invoke("close_app_panel");
    forget();
  }
  const forget=()=>{for(const field of passwords)field.value="";};
  // The menu or another account can hide this page too (sessions.rs).
  window.addEventListener("wastaw:panel-hidden",forget);
  back.onclick=close;
  document.addEventListener("keydown",e=>{if(e.key==="Escape" && !document.querySelector('.dlg-backdrop,dialog[open],.account-actions[data-open=true]') && !e.defaultPrevented){e.preventDefault();close();}});
  const names={pending:"Aguardando envio",submitted:"Enviada ao Windows; exibição não confirmada",failed:"Falha no envio",suppressed:"Não enviada",activated:"Aviso aberto",dismissed:"Aviso encerrado"};
  const reasons={locked:"Aplicativo bloqueado",notifications_disabled:"Notificações desativadas",foreground_disabled:"Avisos em primeiro plano desativados",active_chat_disabled:"Conversa ativa",muted:"Conversa silenciada",mute_state_unknown:"Silenciamento não confirmado",windows_rejected:"Windows recusou o envio",mode_muted:"Silenciada pelo ambiente",locked_notice:"Conteúdo oculto (app bloqueado)"};
  function row(title,text){const r=document.createElement("div");r.className="row";const t=document.createElement("span");t.className="row-text";const strong=document.createElement("span");strong.className="row-title";strong.textContent=title;const small=document.createElement("span");small.className="row-subtitle";small.textContent=text;t.append(strong,small);r.appendChild(t);return r;}
  async function diagnostics(){
    if(diagnosticsBusy||document.hidden)return;diagnosticsBusy=true;
    try{
      const d=await invoke("notification_diagnostics"), routes=document.getElementById("route-status"),history=document.getElementById("notification-history");
      routes.replaceChildren();history.replaceChildren();
      for(const a of d.accounts){const adapter=d.adapters["wa-"+a.id];routes.appendChild(row(a.name,t(d.native[a.id]?"Captura nativa ativa":"Captura nativa indisponível; ponte alternativa")+" · "+t(adapter?.mounted?"Controles integrados":"Acesso pelo menu da janela")+" · "+t(adapter?.detector?"Detector adicional disponível quando houver sinais confiáveis":"Aguardando conversa compatível")));}
      for(const n of d.recent.slice(0,20)){const account=d.accounts.find(a=>a.id===n.account_id)?.name||"Wastaw";history.appendChild(row(new Date(n.time*1000).toLocaleTimeString(I18n.locale())+" · "+account,t(names[n.status]||n.status)+(n.reason?" — "+t(reasons[n.reason]||n.reason):"")));}
      if(!d.recent.length)history.appendChild(row("Nenhum aviso registrado","Os próximos eventos aparecerão aqui durante esta execução."));
      const rec=document.getElementById("activity-recording");if(rec&&document.activeElement!==rec)rec.checked=d.recording!==false;
      document.documentElement.dataset.version=d.version;
    }catch(e){document.getElementById("diagnostic-note").textContent=String(e);}finally{diagnosticsBusy=false;}
  }
  document.getElementById("activity-recording").addEventListener("change",async e=>{try{await invoke("set_activity_recording",{enabled:e.target.checked});}catch(err){document.getElementById("diagnostic-note").textContent=String(err);}await diagnostics();});
  document.getElementById("clear-activity").onclick=async()=>{try{await invoke("clear_activity_log");}catch(err){document.getElementById("diagnostic-note").textContent=String(err);}await diagnostics();};
  document.getElementById("test-notification").onclick=async()=>{try{document.getElementById("diagnostic-note").textContent=await invoke("test_notification");await diagnostics();}catch(e){document.getElementById("diagnostic-note").textContent=String(e);}};
  document.getElementById("windows-notifications").onclick=()=>invoke("open_notification_settings").catch(e=>{document.getElementById("diagnostic-note").textContent=String(e);});
  if(!isWindows){document.getElementById("windows-notifications").hidden=true;}
  const paths={geral:'M4 7h10 M18 7h2 M4 17h2 M10 17h10 M16 5v4 M8 15v4',contas:'M16 20v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2 M9.5 10a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7 M21 20v-2a4 4 0 0 0-3-3.9 M16 3.2a3.5 3.5 0 0 1 0 6.6',aparencia:'M12 22a1 1 0 0 1 0-20a10 9 0 0 1 10 9a5 5 0 0 1-5 5h-2.25a1.75 1.75 0 0 0-1.4 2.8l.3.4a1.75 1.75 0 0 1-1.4 2.8z M13.5 5.9a.6.6 0 1 0 0 1.2a.6.6 0 1 0 0-1.2 M17.5 9.9a.6.6 0 1 0 0 1.2a.6.6 0 1 0 0-1.2 M6.5 11.9a.6.6 0 1 0 0 1.2a.6.6 0 1 0 0-1.2 M8.5 6.9a.6.6 0 1 0 0 1.2a.6.6 0 1 0 0-1.2',notificacoes:'M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9 M10 21h4',seguranca:'M6 11h12a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1 M8 11V8a4 4 0 0 1 8 0v3',ambientes:'M12 3v3 M12 18v3 M3 12h3 M18 12h3 M5.6 5.6l2.1 2.1 M16.3 16.3l2.1 2.1 M5.6 18.4l2.1-2.1 M16.3 7.7l2.1-2.1',avancado:'M14.7 6.3a4 4 0 0 0-5.4 5.2L3 17.8 6.2 21l6.3-6.3a4 4 0 0 0 5.2-5.4L15 12l-3-3 2.7-2.7',atualizacoes:'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M12 11v5 M12 8h.01'};
  // A hash may also name a group inside a section, as the old section ids do.
  function showSection(name){const id=document.getElementById(name)?.closest?.('.group')?.id||'sec-contas';for(const group of document.querySelectorAll('.prefs>.group'))group.hidden=group.id!==id;for(const link of document.querySelectorAll('.settings-nav a'))link.setAttribute('aria-current',link.hash==='#'+id?'page':'false');document.querySelector('.prefs').scrollTop=0;}
  for(const link of document.querySelectorAll('.settings-nav a')){const key=link.hash.replace('#sec-',''),svg=document.createElementNS('http://www.w3.org/2000/svg','svg'),path=document.createElementNS('http://www.w3.org/2000/svg','path');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');path.setAttribute('d',paths[key]);svg.appendChild(path);link.prepend(svg);link.onclick=e=>{e.preventDefault();window.SettingsSearch?.clear();history.replaceState(null,'',link.hash);showSection(link.hash.slice(1));};}
  showSection(location.hash.slice(1)||'sec-contas');
  diagnostics();timer=setInterval(diagnostics,3000);window.addEventListener("pagehide",()=>clearInterval(timer));
})();
