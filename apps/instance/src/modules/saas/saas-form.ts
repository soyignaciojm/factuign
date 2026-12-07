/** Lo que ve el público: el formulario que se incrusta en la web y las páginas de confirmación. Sin emojis. */

const esc = (v: unknown) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const ICON = {
  check: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>',
  mail: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-10 6L2 7"/></svg>',
  alert: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m21.7 18-8-14a2 2 0 0 0-3.4 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.7-3Z"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg>',
  clock: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/></svg>',
};

/** Página suelta con el aspecto cristal del programa (confirmar correo, lista de espera, errores). */
export function saasPage(opts: { title: string; icon: keyof typeof ICON; paragraphs: string[]; color?: string; form?: { action: string; token: string; label: string }; link?: { href: string; label: string }; tone?: 'normal' | 'warning' }): string {
  const color = /^#[0-9a-f]{6}$/i.test(opts.color ?? '') ? opts.color! : '#6366f1';
  const accent = opts.tone === 'warning' ? '#dc2626' : color;
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>${esc(opts.title)}</title>
<style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:20px;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;color:#0f172a;
background:radial-gradient(60rem 40rem at 10% -10%,${color}33,transparent 60%),radial-gradient(50rem 36rem at 110% 110%,${color}26,transparent 60%),#eef2f7}
main{width:100%;max-width:30rem;padding:2rem;border-radius:1.5rem;background:rgba(255,255,255,.62);border:1px solid rgba(255,255,255,.8);box-shadow:0 20px 60px rgba(15,23,42,.14);backdrop-filter:blur(22px) saturate(160%);-webkit-backdrop-filter:blur(22px) saturate(160%)}
.ic{width:3rem;height:3rem;border-radius:1rem;display:grid;place-items:center;color:#fff;background:${accent};margin-bottom:1rem}
h1{font-size:1.35rem;line-height:1.25;margin:0 0 .75rem}p{margin:0 0 .75rem;line-height:1.6;color:#334155;font-size:.95rem}p strong{color:#0f172a}
button,.btn{display:inline-block;margin-top:.5rem;border:0;cursor:pointer;font:inherit;font-weight:600;color:#fff;background:${accent};padding:.8rem 1.3rem;border-radius:.9rem;text-decoration:none;box-shadow:0 8px 20px ${accent}55}
button:hover,.btn:hover{filter:brightness(1.06)}
</style></head><body><main>
<div class="ic">${ICON[opts.icon]}</div>
<h1>${esc(opts.title)}</h1>
${opts.paragraphs.map(p => `<p>${p}</p>`).join('\n')}
${opts.form ? `<form method="post" action="${esc(opts.form.action)}"><input type="hidden" name="t" value="${esc(opts.form.token)}"><button type="submit">${esc(opts.form.label)}</button></form>` : ''}
${opts.link ? `<a class="btn" href="${esc(opts.link.href)}">${esc(opts.link.label)}</a>` : ''}
</main></body></html>`;
}

/** Importe en español: sin decimales si es redondo. */
function money(n: number, currency: string): string {
  const v = n.toLocaleString('es-ES', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 });
  return currency === 'EUR' ? `${v} €` : `${v} ${currency}`;
}

/** Página para elegir entre pago mensual y anual antes de ir al pago. Mismo aspecto cristal; sin emojis. */
export function plansPage(opts: { color?: string; logo?: string; brand?: string; company: string; monthHref: string; yearHref: string; offer: { currency: string; month: number; year: number; setup_month: number; setup_year: number } }): string {
  const color = /^#[0-9a-f]{6}$/i.test(opts.color ?? '') ? opts.color! : '#6366f1';
  const o = opts.offer, cur = o.currency;
  const saved = +(o.month * 12 - o.year).toFixed(2);
  const pct = o.month > 0 ? Math.round((saved / (o.month * 12)) * 100) : 0;
  const setupLine = (fee: number, other: number) => fee > 0
    ? `<li>Configuración inicial: <strong>${money(fee, cur)}</strong>, una sola vez</li>`
    : (other > 0 ? '<li><strong>Configuración inicial incluida</strong></li>' : '');
  const today = (fee: number, quota: number) => `<p class="today">Hoy pagas <strong>${money(+(quota + fee).toFixed(2), cur)}</strong> más impuestos si corresponden.</p>`;
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>Elige cómo pagar</title>
<style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:20px;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;color:#0f172a;
background:radial-gradient(60rem 40rem at 10% -10%,${color}33,transparent 60%),radial-gradient(50rem 36rem at 110% 110%,${color}26,transparent 60%),#eef2f7}
main{width:100%;max-width:46rem}
.logo{display:block;margin:0 auto 1.4rem;height:2.5rem;width:auto}
h1{font-size:1.5rem;line-height:1.25;margin:0 0 .4rem;text-align:center}.sub{margin:0 0 1.5rem;text-align:center;color:#475569;font-size:.95rem;line-height:1.6}
.grid{display:grid;gap:1rem;grid-template-columns:repeat(auto-fit,minmax(16rem,1fr))}
.card{position:relative;display:flex;flex-direction:column;padding:1.6rem;border-radius:1.5rem;background:rgba(255,255,255,.62);border:1px solid rgba(255,255,255,.8);box-shadow:0 20px 60px rgba(15,23,42,.12);backdrop-filter:blur(22px) saturate(160%);-webkit-backdrop-filter:blur(22px) saturate(160%)}
.card.best{border-color:${color};box-shadow:0 20px 60px ${color}33}
.tag{position:absolute;top:-.7rem;left:1.4rem;font-size:.72rem;font-weight:700;letter-spacing:.02em;color:#fff;background:${color};padding:.25rem .65rem;border-radius:999px}
h2{font-size:1rem;margin:0 0 .6rem;color:#334155;font-weight:600}
.price{font-size:2.1rem;font-weight:700;line-height:1.1;margin:0}.price span{font-size:.95rem;font-weight:500;color:#64748b}
.eq{margin:.35rem 0 0;color:#475569;font-size:.9rem;min-height:1.3rem}
ul{list-style:none;margin:1rem 0 0;padding:0;font-size:.92rem;line-height:1.55;color:#334155}li{padding:.2rem 0}li strong{color:#0f172a}
.today{margin:1rem 0 0;font-size:.85rem;color:#475569;line-height:1.5;flex:1}
.btn{display:block;margin-top:1.1rem;text-align:center;font-weight:600;color:#fff;background:${color};padding:.85rem 1.3rem;border-radius:.9rem;text-decoration:none;box-shadow:0 8px 20px ${color}55}
.btn.alt{color:${color};background:rgba(255,255,255,.75);box-shadow:none;border:1px solid ${color}66}
.btn:hover{filter:brightness(1.06)}.btn:focus-visible{outline:3px solid ${color}88;outline-offset:2px}
.foot{margin:1.3rem 0 0;text-align:center;color:#64748b;font-size:.82rem;line-height:1.6}
</style></head><body><main>
${opts.logo ? `<img class="logo" src="${esc(opts.logo)}" alt="${esc(opts.brand ?? 'OneWay')}" width="180" height="40">` : (opts.brand ? `<p style="margin:0 0 1.2rem;text-align:center;font-weight:800;font-size:1.3rem;letter-spacing:-.01em;color:#0f172a">${esc(opts.brand)}</p>` : '')}
<h1>Elige cómo pagar</h1>
<p class="sub">${opts.company ? `Licencia para <strong>${esc(opts.company)}</strong>. ` : ''}Conservas todo lo que tienes en tu instalación.</p>
<div class="grid">
<section class="card best" aria-label="Pago anual">
${pct > 0 ? `<span class="tag">Ahorras ${pct} %</span>` : ''}
<h2>Pago anual</h2>
<p class="price">${money(o.year, cur)} <span>al año</span></p>
<p class="eq">Equivale a ${money(+(o.year / 12).toFixed(2), cur)} al mes${saved > 0 ? `: ${money(saved, cur)} menos al año` : ''}</p>
<ul>${setupLine(o.setup_year, o.setup_month)}<li>Se renueva cada año. Puedes cancelar cuando quieras.</li></ul>
${today(o.setup_year, o.year)}
<a class="btn" href="${esc(opts.yearHref)}">Pagar al año</a>
</section>
<section class="card" aria-label="Pago mensual">
<h2>Pago mensual</h2>
<p class="price">${money(o.month, cur)} <span>al mes</span></p>
<p class="eq"></p>
<ul>${setupLine(o.setup_month, o.setup_year)}<li>Se renueva cada mes. Puedes cancelar cuando quieras.</li></ul>
${today(o.setup_month, o.month)}
<a class="btn alt" href="${esc(opts.monthHref)}">Pagar al mes</a>
</section>
</div>
<p class="foot">El pago se hace en la página segura de Stripe. Recibirás la factura por correo.</p>
</main></body></html>`;
}

export const page = { esc };

/**
 * Guion que pinta el formulario de alta donde se pegue:
 *   <div id="factuign-prueba"></div>
 *   <script src="https://…/api/saas/formulario.js" async></script>
 * Atributos opcionales del div: data-color="#rrggbb", data-titulo="…", data-boton="…".
 * Todo va dentro de un Shadow DOM: los estilos de la web no lo rompen ni él rompe la web.
 */
export function formScript(base: string, cfg: { days: number; consent: string; termsUrl: string }): string {
  const data = JSON.stringify({ base, days: cfg.days, consent: cfg.consent, terms: cfg.termsUrl });
  return `(function(){
  var C = ${data};
  var hosts = document.querySelectorAll('#factuign-prueba,[data-factuign-prueba]');
  if (!hosts.length) { var me = document.currentScript; if (me && me.parentNode) { var d = document.createElement('div'); me.parentNode.insertBefore(d, me); hosts = [d]; } }
  function h(s){ return String(s == null ? '' : s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
  function enc(o){ return Object.keys(o).map(function(k){ return encodeURIComponent(k) + '=' + encodeURIComponent(o[k]); }).join('&'); }
  Array.prototype.forEach.call(hosts, function(host){
    if (host.__fi) return; host.__fi = true;
    var color = /^#[0-9a-f]{6}$/i.test(host.getAttribute('data-color') || '') ? host.getAttribute('data-color') : '#6366f1';
    var title = host.getAttribute('data-titulo') || ('Pruébalo gratis ' + C.days + ' días');
    var label = host.getAttribute('data-boton') || 'Empezar mi prueba gratuita';
    var root = host.attachShadow ? host.attachShadow({ mode: 'open' }) : host;
    root.innerHTML = '<style>'
      + ':host{all:initial;display:block}*{box-sizing:border-box;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}'
      + '.w{max-width:30rem;margin:0 auto;padding:1.6rem;border-radius:1.4rem;color:#0f172a;background:linear-gradient(135deg,rgba(255,255,255,.78),rgba(255,255,255,.52));border:1px solid rgba(255,255,255,.85);box-shadow:0 18px 50px rgba(15,23,42,.14);backdrop-filter:blur(20px) saturate(160%);-webkit-backdrop-filter:blur(20px) saturate(160%)}'
      + 'h2{margin:0 0 .3rem;font-size:1.3rem;line-height:1.25}.s{margin:0 0 1.1rem;color:#475569;font-size:.92rem;line-height:1.5}'
      + 'label.f{display:block;margin:0 0 .8rem;font-size:.8rem;font-weight:600;color:#334155}'
      + 'input[type=text],input[type=email],input[type=tel]{display:block;width:100%;margin-top:.3rem;padding:.7rem .85rem;font-size:16px;color:#0f172a;border-radius:.8rem;border:1px solid rgba(15,23,42,.14);background:rgba(255,255,255,.85);outline:none;transition:box-shadow .15s,border-color .15s}'
      + 'input:focus{border-color:' + color + ';box-shadow:0 0 0 3px ' + color + '33}'
      + '.c{display:flex;gap:.6rem;align-items:flex-start;margin:.2rem 0 .7rem;font-size:.82rem;line-height:1.45;color:#334155;cursor:pointer}.c input{margin-top:.15rem;width:1rem;height:1rem;accent-color:' + color + ';flex:none}'
      + '.c a{color:' + color + '}.hp{position:absolute;left:-9999px;width:1px;height:1px;opacity:0}'
      + 'button{width:100%;margin-top:.4rem;padding:.85rem 1rem;border:0;border-radius:.9rem;cursor:pointer;font-size:1rem;font-weight:600;color:#fff;background:' + color + ';box-shadow:0 8px 20px ' + color + '55;transition:transform .15s,filter .15s}'
      + 'button:hover{filter:brightness(1.06);transform:translateY(-1px)}button[disabled]{opacity:.6;cursor:wait;transform:none}'
      + '.m{margin:.8rem 0 0;padding:.7rem .85rem;border-radius:.8rem;font-size:.88rem;line-height:1.45}.e{background:#fef2f2;color:#991b1b;border:1px solid #fecaca}'
      + '.ok{text-align:center;padding:.5rem 0}.ok .i{width:3rem;height:3rem;margin:0 auto .8rem;border-radius:1rem;display:grid;place-items:center;color:#fff;background:' + color + '}.ok p{color:#334155;font-size:.95rem;line-height:1.55;margin:.4rem 0 0}'
      + '@media (prefers-reduced-motion:reduce){button{transition:none}button:hover{transform:none}}'
      + '</style><div class="w"><form novalidate>'
      + '<h2>' + h(title) + '</h2><p class="s">Tu propia instalación privada, lista en unos minutos. Sin tarjeta.</p>'
      + '<label class="f">Nombre y apellidos<input type="text" name="name" autocomplete="name" maxlength="120" required></label>'
      + '<label class="f">Empresa<input type="text" name="company" autocomplete="organization" maxlength="160" required></label>'
      + '<label class="f">Correo<input type="email" name="email" autocomplete="email" maxlength="160" required></label>'
      + '<label class="f">Teléfono (opcional)<input type="tel" name="phone" autocomplete="tel" maxlength="30"></label>'
      + '<input class="hp" type="text" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">'
      + '<label class="c"><input type="checkbox" name="consent" required><span>' + h(C.consent) + (C.terms ? ' <a href="' + h(C.terms) + '" target="_blank" rel="noopener">Ver condiciones</a>' : '') + '</span></label>'
      + '<label class="c"><input type="checkbox" name="marketing"><span>Quiero recibir novedades y consejos por correo (opcional).</span></label>'
      + '<button type="submit">' + h(label) + '</button><div class="m e" role="alert" hidden></div>'
      + '</form></div>';
    var form = root.querySelector('form'), err = root.querySelector('.m'), btn = root.querySelector('button');
    function fail(t){ err.textContent = t; err.hidden = false; btn.disabled = false; }
    form.addEventListener('submit', function(ev){
      ev.preventDefault(); err.hidden = true;
      var f = form.elements;
      if (!f.name.value.trim() || !f.company.value.trim()) return fail('Escribe tu nombre y el de tu empresa.');
      if (!/^[^@\\s]+@[^@\\s]+\\.[^@\\s]{2,}$/.test(f.email.value.trim())) return fail('Escribe un correo válido.');
      if (!f.consent.checked) return fail('Para empezar la prueba hay que aceptar las condiciones.');
      btn.disabled = true;
      fetch(C.base + '/api/saas/alta', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: enc({ name: f.name.value, company: f.company.value, email: f.email.value, phone: f.phone.value, website: f.website.value, consent: f.consent.checked ? '1' : '', marketing: f.marketing.checked ? '1' : '' }) })
        .then(function(r){ return r.json().catch(function(){ return {}; }).then(function(j){ return { ok: r.ok, j: j }; }); })
        .then(function(x){
          if (!x.ok) return fail((x.j && (Array.isArray(x.j.message) ? x.j.message.join(' ') : x.j.message)) || 'No se ha podido enviar. Vuelve a intentarlo.');
          root.querySelector('.w').innerHTML = '<div class="ok"><div class="i"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-10 6L2 7"/></svg></div><h2>Revisa tu correo</h2><p>' + h(x.j.message || 'Te hemos enviado un correo para confirmar.') + '</p><p>Si no lo ves en un par de minutos, mira en la carpeta de correo no deseado.</p></div>';
        })
        .catch(function(){ fail('No hay conexión. Vuelve a intentarlo.'); });
    });
  });
})();`;
}
