/**
 * Código del chat que se pega en la web (se sirve en /webchat/widget.js).
 * JavaScript sin dependencias, aislado en un shadow DOM para no chocar con los estilos de la página.
 */
export function widgetScript(base: string): string {
  return `(function(){
  if (window.__factuignChat) return; window.__factuignChat = true;
  var BASE = ${JSON.stringify(base)};
  var KEY = 'factuign_chat_v1';
  var store = {}; try { store = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) {}
  function save(){ try { localStorage.setItem(KEY, JSON.stringify(store)); } catch (e) {} }
  function form(o){ return Object.keys(o).map(function(k){ return encodeURIComponent(k) + '=' + encodeURIComponent(o[k] == null ? '' : o[k]); }).join('&'); }
  function post(path, data){ return fetch(BASE + path, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form(data) }).then(function(r){ return r.json().then(function(j){ if (!r.ok) throw new Error(j && j.message ? (Array.isArray(j.message) ? j.message.join(' ') : j.message) : 'Error'); return j; }); }); }
  function get(path){ return fetch(BASE + path).then(function(r){ if (!r.ok) throw new Error('Error'); return r.json(); }); }

  get('/webchat/config').then(function(cfg){ if (cfg && cfg.enabled) start(cfg); }).catch(function(){});

  function start(cfg){
    var color = cfg.color || '#62378e';
    var side = cfg.position === 'left' ? 'left' : 'right';
    var glass = cfg.style === 'glass';
    // Color con transparencia y variantes clara/oscura para los degradados del modo cristal.
    var n = parseInt(String(color).replace('#', ''), 16), R = (n >> 16) & 255, G = (n >> 8) & 255, Bl = n & 255;
    function rgba(a){ return 'rgba(' + R + ',' + G + ',' + Bl + ',' + a + ')'; }
    function mix(t){ var f = function(c){ return Math.round(t >= 0 ? c + (255 - c) * t : c * (1 + t)); }; return 'rgb(' + f(R) + ',' + f(G) + ',' + f(Bl) + ')'; }
    var grad = 'linear-gradient(135deg,' + mix(0.28) + ' 0%,' + color + ' 55%,' + mix(-0.18) + ' 100%)';
    var glassCss = !glass ? '' : ''
      + '.panel{background:rgba(255,255,255,.62);-webkit-backdrop-filter:blur(22px) saturate(170%);backdrop-filter:blur(22px) saturate(170%);border:1px solid rgba(255,255,255,.7);border-radius:24px;box-shadow:0 20px 50px ' + rgba(.28) + ',inset 0 1px 0 rgba(255,255,255,.8)}'
      + '.head{background:linear-gradient(135deg,' + rgba(.92) + ',' + rgba(.72) + ');border-bottom:1px solid rgba(255,255,255,.35)}'
      + '.head img{border:2px solid rgba(255,255,255,.75)}.on{border-color:#fff}'
      + '.x{background:rgba(255,255,255,.22);border-radius:50%;width:32px;height:32px;padding:0}'
      + '.msgs{background:transparent}'
      + '.m{border-radius:18px;box-shadow:0 4px 14px ' + rgba(.12) + '}'
      + '.m.agent{background:rgba(255,255,255,.86);border:1px solid rgba(255,255,255,.9)}'
      + '.m.me{background:' + grad + ';border:1px solid rgba(255,255,255,.35)}'
      + '.chip{background:rgba(255,255,255,.8);border:1px solid rgba(255,255,255,.95);box-shadow:0 3px 10px ' + rgba(.15) + '}'
      + '.foot{background:rgba(255,255,255,.5);border-top:1px solid rgba(255,255,255,.7)}.err{background:rgba(255,255,255,.5)}'
      + '.foot textarea{background:rgba(255,255,255,.85);border:1px solid rgba(255,255,255,.95);border-radius:999px;padding-left:16px}'
      + '.send{background:' + grad + ';border-radius:999px;box-shadow:0 6px 16px ' + rgba(.35) + ',inset 0 1px 0 rgba(255,255,255,.45)}'
      + '.bubble{background:' + grad + ';border:1px solid rgba(255,255,255,.55);box-shadow:0 10px 26px ' + rgba(.45) + ',inset 0 2px 0 rgba(255,255,255,.45)}'
      + '.typing{color:#374151}'
      // Sin soporte de desenfoque el panel sería ilegible: se vuelve casi opaco.
      + '@supports not ((backdrop-filter:blur(1px)) or (-webkit-backdrop-filter:blur(1px))){.panel{background:rgba(255,255,255,.96)}}';
    var host = document.createElement('div'); host.id = 'factuign-chat'; document.body.appendChild(host);
    var root = host.attachShadow({ mode: 'open' });
    root.innerHTML = '<style>'
      + ':host{all:initial}*{box-sizing:border-box;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif}'
      + '.bubble{position:fixed;' + side + ':20px;bottom:20px;width:60px;height:60px;border-radius:50%;border:0;background:' + color + ';color:#fff;cursor:pointer;box-shadow:0 6px 20px rgba(0,0,0,.25);z-index:2147483000;display:flex;align-items:center;justify-content:center}'
      + '.bubble:focus-visible,.send:focus-visible,.x:focus-visible,.chip:focus-visible{outline:3px solid #111;outline-offset:2px}'
      + '.dot{position:absolute;top:2px;right:2px;width:14px;height:14px;border-radius:50%;background:#ef4444;border:2px solid #fff;display:none}'
      + '.panel{position:fixed;' + side + ':20px;bottom:92px;width:370px;max-width:calc(100vw - 24px);height:540px;max-height:calc(100vh - 110px);background:#fff;border-radius:16px;box-shadow:0 12px 40px rgba(0,0,0,.28);z-index:2147483000;display:none;flex-direction:column;overflow:hidden}'
      + '.panel.open{display:flex}'
      + '.head{background:' + color + ';color:#fff;padding:14px 16px;display:flex;align-items:center;gap:12px}'
      + '.head img{width:42px;height:42px;border-radius:50%;object-fit:cover;background:rgba(255,255,255,.3);display:block}'
      + '.av{position:relative;flex:none}.on{position:absolute;right:-1px;bottom:-1px;width:13px;height:13px;border-radius:50%;background:#22c55e;border:2px solid ' + color + '}'
      + '.st{font-size:12px;font-weight:700;color:#86efac}'
      + '.bon{position:absolute;right:3px;bottom:3px;width:14px;height:14px;border-radius:50%;background:#22c55e;border:2px solid #fff}'
      + '.head b{display:block;font-size:15px;line-height:1.2}.sub{display:block;font-size:12px;opacity:.9}'
      + '.x{margin-left:auto;background:transparent;border:0;color:#fff;font-size:22px;line-height:1;cursor:pointer;padding:6px;border-radius:8px}'
      + '.msgs{flex:1;overflow-y:auto;padding:14px;background:#f6f6f8;display:flex;flex-direction:column;gap:8px}'
      + '.m{max-width:84%;padding:9px 12px;border-radius:14px;font-size:14px;line-height:1.4;color:#111827;white-space:pre-wrap;word-wrap:break-word;overflow-wrap:anywhere}'
      + '.m.agent{background:#fff;border:1px solid #e5e7eb;align-self:flex-start;border-bottom-left-radius:4px}'
      + '.m.me{background:' + color + ';color:#fff;align-self:flex-end;border-bottom-right-radius:4px}'
      + '.m a{color:inherit;text-decoration:underline}'
      + '.typing{font-size:12px;color:#6b7280;padding:0 4px;display:none}'
      + '.chips{display:flex;flex-wrap:wrap;gap:6px;align-self:flex-start}'
      + '.chip{background:#fff;border:1px solid ' + color + ';color:' + color + ';border-radius:999px;padding:7px 12px;font-size:13px;cursor:pointer}'
      + '.foot{display:flex;gap:8px;padding:10px;border-top:1px solid #e5e7eb;background:#fff}'
      + '.foot textarea{flex:1;resize:none;border:1px solid #d1d5db;border-radius:12px;padding:10px 12px;font-size:14px;line-height:1.3;height:42px;max-height:110px;color:#111827;background:#fff}'
      + '.foot textarea:focus{outline:2px solid ' + color + ';outline-offset:0;border-color:transparent}'
      + '.send{background:' + color + ';color:#fff;border:0;border-radius:12px;padding:0 16px;font-size:14px;font-weight:600;cursor:pointer}'
      + '.send:disabled{opacity:.5;cursor:default}'
      + '.err{font-size:12px;color:#b91c1c;padding:0 12px 8px;background:#fff;display:none}'
      + glassCss
      // Movimiento: el botón se levanta y crece al pasar el ratón, la ventana entra con un pequeño salto
      // y el punto verde late. Quien tiene desactivadas las animaciones en su sistema no ve ninguna.
      + '.bubble{transition:transform .22s cubic-bezier(.34,1.56,.64,1),box-shadow .22s ease}'
      + '.bubble svg{transition:transform .3s ease}'
      + '.bubble:hover{transform:translateY(-4px) scale(1.09);box-shadow:0 14px 30px ' + rgba(.5) + '}'
      + '.bubble:hover svg{transform:rotate(-10deg) scale(1.06)}'
      + '.bubble:active{transform:scale(.95)}'
      + '.bon,.on{animation:fcpulse 2.2s ease-out infinite}'
      + '@keyframes fcpulse{0%{box-shadow:0 0 0 0 rgba(34,197,94,.55)}70%{box-shadow:0 0 0 8px rgba(34,197,94,0)}100%{box-shadow:0 0 0 0 rgba(34,197,94,0)}}'
      + '.panel.open{animation:fcin .26s cubic-bezier(.2,.9,.3,1.2)}'
      + '@keyframes fcin{from{opacity:0;transform:translateY(14px) scale(.96)}to{opacity:1;transform:none}}'
      + '.m{animation:fcmsg .2s ease-out}@keyframes fcmsg{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}'
      + '.send,.chip,.x{transition:transform .15s ease,box-shadow .15s ease,filter .15s ease}'
      + '.send:hover:not(:disabled){transform:translateY(-2px);filter:brightness(1.08)}'
      + '.chip:hover{transform:translateY(-2px);box-shadow:0 5px 14px ' + rgba(.25) + '}'
      + '.x:hover{transform:rotate(90deg)}'
      // En pantallas táctiles no hay «pasar el ratón»: sin esto el botón se quedaba agrandado tras tocarlo.
      + '@media (hover:none){.bubble:hover,.bubble:hover svg,.send:hover:not(:disabled),.chip:hover,.x:hover{transform:none}}'
      + '@media (prefers-reduced-motion:reduce){.bubble,.bubble svg,.send,.chip,.x{transition:none}.bon,.on,.panel.open,.m{animation:none}.bubble:hover,.bubble:hover svg,.send:hover:not(:disabled),.chip:hover,.x:hover{transform:none}}'
      // Móvil: ventana compacta (como mucho dos tercios de la pantalla, medida con la barra del navegador
      // incluida gracias a dvh), botón más pequeño y texto que no provoca zoom al escribir en iPhone (16px).
      + '@media (max-width:480px){'
      + '.bubble{width:52px;height:52px;' + side + ':14px;bottom:14px}.bubble svg{width:24px;height:24px}'
      + '.panel{' + side + ':10px;' + (side === 'left' ? 'right' : 'left') + ':10px;width:auto;max-width:none;bottom:76px;height:66vh;height:min(66dvh,460px);max-height:none;border-radius:18px}'
      + '.head{padding:10px 12px;gap:10px}.head img{width:36px;height:36px}.head b{font-size:14px}'
      + '.msgs{padding:10px;gap:6px}.m{font-size:14px;padding:8px 11px;max-width:88%}'
      + '.foot{padding:8px;gap:6px}.foot textarea{font-size:16px;height:40px;padding:8px 12px}.send{padding:0 13px}'
      + '}'
      // Móvil en horizontal o pantallas muy bajas: que nunca se salga por arriba.
      + '@media (max-height:520px){.panel{height:calc(100vh - 90px);height:calc(100dvh - 90px)}}'
      + '</style>'
      + '<button class="bubble" type="button" aria-label="Abrir el chat" aria-expanded="false">'
      + '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg>'
      + '<span class="bon" style="display:none"></span><span class="dot"></span></button>'
      + '<div class="panel" role="dialog" aria-label="Chat">'
      + '<div class="head"><div class="av"><img alt="" src="' + BASE + '/webchat/foto.jpg"><span class="on" style="display:none"></span></div><div><b></b><div class="st" style="display:none">Activo ahora</div><span class="sub"></span></div><button class="x" type="button" aria-label="Cerrar el chat">&times;</button></div>'
      + '<div class="msgs" aria-live="polite"></div><div class="typing">Escribiendo…</div><div class="err" role="alert"></div>'
      + '<div class="foot"><textarea rows="1" aria-label="Tu mensaje"></textarea><button class="send" type="button">Enviar</button></div></div>';
    var $ = function(s){ return root.querySelector(s); };
    var bubble = $('.bubble'), panel = $('.panel'), msgs = $('.msgs'), input = $('textarea'), sendBtn = $('.send'), typing = $('.typing'), err = $('.err'), dot = $('.dot');
    $('.head b').textContent = cfg.title || 'Chat'; $('.sub').textContent = cfg.subtitle || ''; if (!cfg.subtitle) $('.sub').style.display = 'none';
    if (cfg.show_active !== false) { $('.on').style.display = 'block'; $('.st').style.display = 'block'; $('.bon').style.display = 'block'; }
    input.placeholder = cfg.placeholder || 'Escribe tu mensaje…';
    $('.head img').onerror = function(){ this.parentNode.style.display = 'none'; };

    var seen = {}, last = '', waiting = 0, open = false, timer = null, chips = null;
    function esc(t){ return String(t).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
    function rich(t){ return esc(t).replace(/(https?:\\/\\/[^\\s<]+)/g, '<a href="$1" target="_blank" rel="noopener noreferrer">$1</a>'); }
    function clearChips(){ if (chips) { chips.remove(); chips = null; } }
    function add(from, text, id){
      if (id) { if (seen[id]) return; seen[id] = 1; }
      clearChips();
      var lines = String(text).split('\\n'), opts = [];
      if (from === 'agent') { while (lines.length && /^•\\s+/.test(lines[lines.length - 1])) opts.unshift(lines.pop().replace(/^•\\s+/, '')); }
      var d = document.createElement('div'); d.className = 'm ' + from; d.innerHTML = rich(lines.join('\\n')); msgs.appendChild(d);
      if (opts.length) {
        chips = document.createElement('div'); chips.className = 'chips';
        opts.forEach(function(o){ var b = document.createElement('button'); b.type = 'button'; b.className = 'chip'; b.textContent = o; b.onclick = function(){ send(o); }; chips.appendChild(b); });
        msgs.appendChild(chips);
      }
      msgs.scrollTop = msgs.scrollHeight;
    }
    function showErr(t){ err.textContent = t || ''; err.style.display = t ? 'block' : 'none'; }
    function session(){
      if (store.visitor && store.token) return Promise.resolve();
      return post('/webchat/session', {}).then(function(s){ store.visitor = s.visitor; store.token = s.token; save(); });
    }
    function poll(){
      if (!store.visitor) return Promise.resolve();
      return get('/webchat/messages?' + form({ visitor: store.visitor, token: store.token, after: last })).then(function(r){
        (r.messages || []).forEach(function(m){
          last = m.at;
          if (m.from === 'me' && seen['local:' + m.text]) { delete seen['local:' + m.text]; seen[m.id] = 1; return; }
          if (!seen[m.id] && m.from === 'agent') { waiting = 0; typing.style.display = 'none'; if (!open && cfg.show_active === false) dot.style.display = 'block'; }
          add(m.from, m.text, m.id);
        });
        if (waiting && Date.now() - waiting > 45000) { waiting = 0; typing.style.display = 'none'; }
      }).catch(function(){});
    }
    function loop(){ clearTimeout(timer); timer = setTimeout(function(){ poll().then(loop); }, open ? (waiting ? 1500 : 4000) : 20000); }
    function send(text){
      text = String(text || '').trim(); if (!text) return;
      showErr(''); sendBtn.disabled = true;
      session().then(function(){
        add('me', text); seen['local:' + text] = 1; input.value = ''; input.style.height = '42px';
        return post('/webchat/message', { visitor: store.visitor, token: store.token, text: text, page: location.href });
      }).then(function(){ waiting = Date.now(); typing.style.display = 'block'; loop(); })
        .catch(function(e){ showErr(e && e.message && e.message !== 'Error' ? e.message : 'No se ha podido enviar. Inténtalo de nuevo.'); })
        .then(function(){ sendBtn.disabled = false; input.focus(); });
    }
    function toggle(v){
      open = v; panel.classList.toggle('open', v); bubble.setAttribute('aria-expanded', v ? 'true' : 'false');
      bubble.setAttribute('aria-label', v ? 'Cerrar el chat' : 'Abrir el chat');
      if (v) { dot.style.display = 'none'; if (!msgs.children.length && cfg.welcome) add('agent', cfg.welcome); poll().then(function(){ msgs.scrollTop = msgs.scrollHeight; }); input.focus(); }
      loop();
    }
    bubble.onclick = function(){ toggle(!open); };
    $('.x').onclick = function(){ toggle(false); bubble.focus(); };
    sendBtn.onclick = function(){ send(input.value); };
    input.addEventListener('keydown', function(e){ if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(input.value); } if (e.key === 'Escape') toggle(false); });
    input.addEventListener('input', function(){ input.style.height = '42px'; input.style.height = Math.min(110, input.scrollHeight) + 'px'; });
    if (store.visitor) { if (cfg.welcome) add('agent', cfg.welcome); poll().then(loop); }
  }
})();`;
}
