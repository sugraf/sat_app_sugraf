// Control_IA/bot_comun.js — Lo común del bot de las dos apps (SAT: chatbot.js, Comercial: robot.js) y con los
// personajes de la app de escritorio y los colores de cada app (TEMA):
//   - personaje: Cayetano (por defecto) o Cayetana. Se elige tocando su cara en la cabecera y se recuerda en cada aparato.
//   - contexto (botón del libro): notas del equipo para que sepa lo que no está en los datos (servidor: contexto_bots.py).
// main.py lo sirve pegado delante de chatbot.js y de robot.js, así que siempre está cargado antes que ellos.
(function () {
  if (window.SugrafBotComun) return;
  const CLAVE = 'sugraf_bot_personaje';
  const NOMBRES = {cayetano: 'Cayetano', cayetana: 'Cayetana'};
  const avisar = [];

  function clave() { try { return localStorage.getItem(CLAVE) === 'cayetana' ? 'cayetana' : 'cayetano'; } catch (e) { return elegido; } }
  let elegido = 'cayetano';
  const nombre = () => NOMBRES[clave()];
  const segun = (el, ella) => clave() === 'cayetana' ? ella : el;
  // Colores de cada app: el verde del SAT y el azul de Comercial, en el chat y en el fondo de las caras.
  const COMERCIAL = location.pathname.startsWith('/comercial');
  const TEMA = COMERCIAL
    ? {color: '#2f6fb0', claro: '#4f9cd9', luz: '#8fc4ec', rgb: '79,156,217', panel: '#0d1c33', fondo: '#0a1526', caja: '#142a4a', campo: '#152847',
       borde: '#24508a', boton: '#1c3155', boton2: '#2a4675', texto: '#dbe6f3', suave: '#a9bcd6', apagado: '#7388aa'}
    : {color: '#006858', claro: '#00937c', luz: '#2fd9b8', rgb: '47,217,184', panel: '#062f29', fondo: '#04231f', caja: '#0b3f37', campo: '#0a3a33',
       borde: '#17695b', boton: '#0f4d43', boton2: '#156456', texto: '#e0f2ee', suave: '#a3cdc4', apagado: '#6f9a91'};
  const foto = c => `/bot_${COMERCIAL ? '' : 'sat_'}${c}.png?v=3`;
  const cara = () => `<img class="sbot-cara" src="${foto(clave())}" alt="" draggable="false">`;

  function elegir(c) {
    elegido = c;
    try { localStorage.setItem(CLAVE, c); } catch (e) {}
    document.querySelectorAll('.sbot-cara').forEach(i => { i.src = foto(clave()); });
    avisar.forEach(f => f());
  }

  const LIBRO = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>';
  const NUEVA = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/></svg>';
  const VOLVER = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M19 12H5"/><path d="M11 18l-6-6 6-6"/></svg>';

  const css = `
  .sbot-dock, .sbot-panel{ ${Object.entries(TEMA).map(([k, v]) => `--b-${k}:${v};`).join(' ')} }
  .sbot-cara{ width:100%; height:100%; display:block; border-radius:50%; object-fit:cover; }
  .sbot-dock .sbot-fab{ width:68px; height:68px; padding:0; background:none; box-shadow:0 8px 22px rgba(0,0,0,.4); }
  .sbot-dock .sbot-fab:focus-visible{ outline:3px solid var(--b-luz); outline-offset:3px; }
  .sbot-dock .sbot-fab.trabajando::after{ border-top-color:var(--b-luz); border-right-color:var(--b-luz); }
  .sbot-dock .sbot-switch:hover, .sbot-dock .sbot-switch[aria-checked="true"]{ border-color:rgba(var(--b-rgb),.7); }
  .sbot-dock .sbot-switch[aria-checked="true"] .sbot-pista{ background:#2fbf6e; }
  .sbot-panel{ background:var(--b-panel); color:var(--b-texto); border:1px solid rgba(var(--b-rgb),.38); }
  .sbot-panel .sbot-head{ position:relative; background:var(--b-color); border-bottom:none; padding:10px 10px 10px 12px; gap:6px; }
  .sbot-panel .sbot-head .sbot-avatar{ width:44px; height:44px; padding:0; background:none; border:none; border-radius:50%; cursor:pointer; flex-shrink:0; }
  .sbot-panel .sbot-head .sbot-avatar:focus-visible{ outline:2px solid var(--b-luz); outline-offset:2px; }
  .sbot-panel .sbot-head .sbot-titulo{ margin-left:3px; }
  .sbot-panel .sbot-head strong{ color:#f4f8fc; font-size:1rem; }
  .sbot-panel .sbot-head small{ color:rgba(255,255,255,.82); }
  .sbot-panel .sbot-head .sbot-ico, .sbot-panel .sbot-head .sbot-web{ width:36px; height:36px; padding:0; display:flex; align-items:center; justify-content:center;
    flex-shrink:0; color:#fff; background:none; border:1px solid transparent; border-radius:9px; }
  .sbot-panel .sbot-head .sbot-ico svg, .sbot-panel .sbot-head .sbot-web svg{ width:19px; height:19px; }
  .sbot-panel .sbot-head .sbot-ico:hover, .sbot-panel .sbot-head .sbot-web:hover{ background:rgba(255,255,255,.16); color:#fff; }
  .sbot-panel .sbot-head .sbot-ico.activo, .sbot-panel .sbot-head .sbot-web.activo, .sbot-panel .sbot-head .sbot-web.activo:hover{ background:#fff; border-color:#fff; color:var(--b-color); box-shadow:none; }
  .sbot-panel .sbot-head .sbot-web svg [stroke]{ stroke:currentColor; }
  .sbot-panel .sbot-head .sbot-cerrar{ color:#fff; width:32px; height:36px; padding:0; flex-shrink:0; }
  .sbot-elegir{ position:absolute; left:10px; top:calc(100% - 2px); z-index:3; background:var(--b-caja); border:1px solid var(--b-borde); border-radius:12px; padding:6px;
    box-shadow:0 14px 34px rgba(0,0,0,.5); display:none; }
  .sbot-elegir.visible{ display:block; }
  .sbot-panel .sbot-head .sbot-elegir button{ display:flex; align-items:center; gap:11px; width:100%; min-width:180px; padding:7px 14px 7px 7px; color:#f4f8fc;
    font-size:.9rem; font-weight:600; border-radius:9px; text-align:left; }
  .sbot-panel .sbot-head .sbot-elegir button:hover, .sbot-panel .sbot-head .sbot-elegir button[aria-checked="true"]{ background:rgba(var(--b-rgb),.24); }
  .sbot-elegir img{ width:42px; height:42px; border-radius:50%; }
  .sbot-panel .sbot-msgs{ background:var(--b-fondo); }
  .sbot-panel .sbot-msg.assistant{ background:var(--b-caja); color:var(--b-texto); border-color:var(--b-borde); }
  .sbot-panel .sbot-msg.user{ background:var(--b-color); color:#fff; }
  .sbot-panel .sbot-msg.error{ background:#2a1626; color:#ffb4b4; border-color:#7d2f3d; }
  .sbot-panel .sbot-msg strong{ color:#fff; }
  .sbot-panel .sbot-msg a{ color:var(--b-luz); }
  .sbot-panel .sbot-msg p{ margin-bottom:10px; } .sbot-panel .sbot-msg p:last-child{ margin-bottom:0; }
  .sbot-panel .sbot-fuentes{ border-top-color:var(--b-borde); }
  .sbot-panel .sbot-fuente, .sbot-panel .sbot-fuentes b, .sbot-panel .sbot-pagina{ color:var(--b-suave); }
  .sbot-panel .sbot-paso{ color:var(--b-texto); background:var(--b-campo); border-color:var(--b-borde); }
  .sbot-panel .sbot-paso.fallo{ color:#ffd48a; background:#33270f; border-color:#6b5220; }
  .sbot-panel .sbot-sugerencias button{ background:var(--b-campo); border-color:var(--b-borde); color:var(--b-texto); padding:9px 13px; }
  .sbot-panel .sbot-sugerencias button:hover{ background:var(--b-boton); }
  .sbot-panel .sbot-input{ background:var(--b-panel); border-top-color:rgba(var(--b-rgb),.18); }
  .sbot-panel .sbot-input textarea{ background:var(--b-campo) !important; color:#f4f8fc !important; border:1px solid rgba(var(--b-rgb),.3) !important; }
  .sbot-panel .sbot-input textarea::placeholder{ color:var(--b-suave); }
  .sbot-panel .sbot-input textarea:focus{ border-color:var(--b-claro) !important; box-shadow:0 0 0 3px rgba(var(--b-rgb),.2); }
  .sbot-panel .sbot-enviar{ background:var(--b-color); } .sbot-panel .sbot-enviar:hover{ background:var(--b-claro); }
  .sbot-panel .sbot-mic{ background:var(--b-boton); } .sbot-panel .sbot-mic:hover{ background:var(--b-boton2); } .sbot-panel .sbot-mic.grabando{ background:#ef4444; }
  .sbot-panel .sbot-mic:not(.grabando) svg [stroke]{ stroke:var(--b-texto); }
  .sbot-panel .sbot-estado{ background:var(--b-panel); }
  .sbot-ctx{ display:none; flex:1; min-height:0; flex-direction:column; gap:10px; padding:12px; background:var(--b-panel); }
  .sbot-panel.en-contexto .sbot-ctx{ display:flex; }
  .sbot-panel.en-contexto .sbot-msgs, .sbot-panel.en-contexto .sbot-input, .sbot-panel.en-contexto .sbot-estado{ display:none !important; }
  .sbot-ctx .cx-cab{ display:flex; align-items:center; gap:6px; } .sbot-ctx .cx-cab b{ color:#f4f8fc; font-size:.98rem; }
  .sbot-ctx .cx-volver{ width:36px; height:36px; padding:8px; background:none; border:none; color:var(--b-suave); cursor:pointer; border-radius:9px; }
  .sbot-ctx .cx-volver:hover{ background:rgba(255,255,255,.08); }
  .sbot-ctx .cx-ayuda{ margin:0; font-size:.76rem; line-height:1.45; color:var(--b-suave); }
  .sbot-ctx .cx-error{ margin:0; font-size:.8rem; line-height:1.4; color:#ffb4b4; } .sbot-ctx .cx-error:empty{ display:none; }
  .sbot-ctx .cx-lista{ flex:1; min-height:0; overflow-y:auto; display:flex; flex-direction:column; gap:8px; padding:8px; background:var(--b-fondo); border-radius:12px; }
  .sbot-ctx .cx-doc{ display:flex; gap:4px; background:var(--b-caja); border:1px solid var(--b-borde); border-radius:11px; }
  .sbot-ctx .cx-doc label{ display:flex; align-items:flex-start; padding:13px 6px 13px 13px; cursor:pointer; }
  .sbot-ctx .cx-doc input{ width:20px !important; height:20px; margin:0; accent-color:var(--b-claro); cursor:pointer; }
  .sbot-ctx .cx-doc button{ flex:1; min-width:0; background:none; border:none; padding:12px 12px 12px 6px; text-align:left; cursor:pointer; font-family:inherit; color:var(--b-suave); font-size:.77rem; line-height:1.4; }
  .sbot-ctx .cx-doc strong{ display:block; color:#f4f8fc; font-size:.88rem; }
  .sbot-ctx .cx-doc span{ display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; }
  .sbot-ctx .cx-doc small{ color:var(--b-suave); }
  .sbot-ctx .cx-doc.apagado strong, .sbot-ctx .cx-doc.apagado span{ color:var(--b-apagado); }
  .sbot-ctx .cx-uso{ height:5px; border-radius:3px; background:var(--b-campo); overflow:hidden; } .sbot-ctx .cx-uso i{ display:block; height:100%; background:var(--b-luz); }
  .sbot-ctx .cx-bot{ display:flex; gap:8px; }
  .sbot-ctx .cx-b{ flex:1; min-height:44px; border:none; border-radius:11px; background:var(--b-boton); color:var(--b-texto); font-family:inherit; font-size:.84rem; font-weight:700; cursor:pointer; }
  .sbot-ctx .cx-b:hover{ background:var(--b-boton2); } .sbot-ctx .cx-b.pral{ background:var(--b-color); color:#fff; } .sbot-ctx .cx-b.pral:hover{ background:var(--b-claro); }
  .sbot-ctx .cx-b.borrar{ flex:0 0 auto; padding:0 16px; background:none; color:#ff9d9d; } .sbot-ctx .cx-b:disabled{ opacity:.5; }
  .sbot-ctx .cx-campo{ box-sizing:border-box; width:100% !important; background:var(--b-campo) !important; color:#f4f8fc !important; border:1px solid rgba(var(--b-rgb),.3) !important; border-radius:11px;
    padding:11px 12px; font-family:inherit; font-size:16px; line-height:1.45; outline:none; margin:0; }
  .sbot-ctx .cx-campo:focus{ border-color:var(--b-claro) !important; } .sbot-ctx .cx-campo::placeholder{ color:var(--b-suave); }
  .sbot-ctx textarea.cx-campo{ flex:1; min-height:120px; resize:none; }
  .sbot-ctx [hidden]{ display:none !important; }
  @media (max-width:560px){
    .sbot-dock .sbot-fab{ width:64px; height:64px; }
    .sbot-panel{ border:none; }
    .sbot-panel .sbot-head{ padding-top:calc(10px + env(safe-area-inset-top)); }
    .sbot-ctx{ padding-bottom:calc(12px + env(safe-area-inset-bottom)); }
  }`;

  const crear = (etiqueta, clase, texto) => {
    const e = document.createElement(etiqueta);
    if (clase) e.className = clase;
    if (texto !== undefined) e.textContent = texto;
    return e;
  };
  const boton = (clase, texto, alPulsar) => {
    const b = crear('button', clase, texto);
    b.type = 'button';
    b.addEventListener('click', alPulsar);
    return b;
  };
  const confirmar = texto => typeof window.appConfirm === 'function' ? window.appConfirm(texto) : Promise.resolve(window.confirm(texto));

  // o = {panel, api: ruta base, cabeceras: () => ({...}), autor: () => nombre (si el servidor no lo sabe), aviso, alCambiar}
  function montar(o) {
    const estilo = document.createElement('style');
    estilo.textContent = css;
    document.head.appendChild(estilo);
    if (o.alCambiar) avisar.push(o.alCambiar);

    const panel = o.panel, cab = panel.querySelector('.sbot-head'), avatar = panel.querySelector('.sbot-avatar');

    // ---- Cayetano / Cayetana
    const menu = crear('div', 'sbot-elegir');
    menu.setAttribute('role', 'menu');
    Object.keys(NOMBRES).forEach(c => {
      const b = boton('', '', () => { menu.classList.remove('visible'); elegir(c); });
      b.setAttribute('role', 'menuitemradio');
      b.dataset.c = c;
      const i = crear('img');
      i.src = foto(c);
      i.alt = '';
      b.append(i, crear('span', '', NOMBRES[c]));
      menu.appendChild(b);
    });
    cab.appendChild(menu);
    avatar.addEventListener('click', e => {
      e.stopPropagation();
      menu.querySelectorAll('button').forEach(b => b.setAttribute('aria-checked', b.dataset.c === clave() ? 'true' : 'false'));
      menu.classList.toggle('visible');
    });
    panel.addEventListener('click', e => { if (!menu.contains(e.target)) menu.classList.remove('visible'); });

    // ---- Botones de la cabecera
    const nueva = panel.querySelector('.sbot-nueva');
    nueva.classList.add('sbot-ico');
    nueva.innerHTML = NUEVA;
    nueva.setAttribute('aria-label', 'Empezar una conversación nueva');
    nueva.addEventListener('click', () => ver(false));
    const libro = boton('sbot-ico sbot-libro', '', () => ver(!panel.classList.contains('en-contexto')));
    libro.innerHTML = LIBRO;
    libro.title = 'Contexto: lo que debe saber y no está en los datos';
    libro.setAttribute('aria-label', 'Contexto');
    cab.insertBefore(libro, panel.querySelector('.sbot-web'));

    // ---- Contexto
    const caja = crear('div', 'sbot-ctx');
    panel.insertBefore(caja, panel.querySelector('.sbot-msgs'));
    let abierto = null;          // nota en el editor: {id, version, titulo, texto, fijo} o null si se ve la lista
    let campos = null;

    async function pedir(metodo, ruta = '', cuerpo) {
      const r = await fetch(o.api + ruta, {method: metodo, cache: 'no-store',
        headers: {'Content-Type': 'application/json', ...o.cabeceras()}, body: cuerpo ? JSON.stringify(cuerpo) : undefined});
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        throw new Error(typeof d.detail === 'string' ? d.detail : `Error HTTP ${r.status}`);
      }
      return d;
    }

    function cabecera(titulo, volver, etiqueta) {
      const c = crear('div', 'cx-cab'), b = boton('cx-volver', '', volver);
      b.innerHTML = VOLVER;
      b.setAttribute('aria-label', etiqueta);
      c.append(b, crear('b', '', titulo));
      return c;
    }

    function ver(si) {
      panel.classList.toggle('en-contexto', si);
      libro.classList.toggle('activo', si);
      if (si && !abierto) lista();           // con una nota a medias se vuelve a ella
    }

    async function lista(error) {
      abierto = campos = null;
      const cajaLista = crear('div', 'cx-lista'), err = crear('p', 'cx-error', error || '');
      cajaLista.appendChild(crear('p', 'cx-ayuda', 'Cargando…'));
      caja.replaceChildren(cabecera('Contexto', () => ver(false), 'Volver al chat'),
        crear('p', 'cx-ayuda', `Lo que ${nombre()} debe saber y no está en los datos: clientes que son el mismo, acuerdos, casos especiales… ${o.aviso}`),
        err, cajaLista);
      let d;
      try { d = await pedir('GET'); }
      catch (e) {
        err.textContent = e.message;
        cajaLista.replaceChildren();
        return;
      }
      if (abierto) return;
      cajaLista.replaceChildren();
      if (!d.documentos.length) cajaLista.appendChild(crear('p', 'cx-ayuda', 'Todavía no hay nada. Escribe la primera nota.'));
      d.documentos.forEach(doc => {
        const f = crear('div', 'cx-doc' + (doc.activo ? '' : ' apagado')), l = crear('label'), casilla = crear('input');
        casilla.type = 'checkbox';
        casilla.checked = !!doc.activo;
        casilla.setAttribute('aria-label', `Usar «${doc.titulo}»`);
        l.title = 'Encendida: la tiene en cuenta. Vale para todos.';
        casilla.addEventListener('change', async () => {
          casilla.disabled = true;
          try { await pedir('POST', `/${encodeURIComponent(doc.id)}/activo`, {activo: casilla.checked}); lista(); }
          catch (e) { lista(e.message); }
        });
        l.appendChild(casilla);
        const b = boton('', '', () => editar(doc));
        b.append(crear('strong', '', doc.titulo), crear('span', '', doc.texto.replace(/[#*]+/g, '').replace(/\s+/g, ' ').slice(0, 160)),
                 crear('small', '', [doc.fecha && doc.fecha.split('-').reverse().join('/'), doc.autor].filter(Boolean).join(' · ')));
        f.append(l, b);
        cajaLista.appendChild(f);
      });
      const uso = crear('div', 'cx-uso'), i = crear('i');
      i.style.width = Math.min(100, d.uso) + '%';
      uso.appendChild(i);
      const archivo = crear('input');
      archivo.type = 'file';
      archivo.accept = '.md,.txt,text/plain,text/markdown';
      archivo.hidden = true;
      archivo.addEventListener('change', async () => {
        const a = archivo.files[0];
        if (!a) return;
        if (!/\.(md|txt)$/i.test(a.name) || a.size > 200000) { err.textContent = 'Solo archivos .md o .txt de texto, y que no sean muy largos.'; return; }
        editar({titulo: a.name.replace(/\.[^.]+$/, ''), texto: await a.text()}, true);
      });
      const bot = crear('div', 'cx-bot');
      bot.append(boton('cx-b pral', 'Escribir nota', () => editar(null)), boton('cx-b', 'Subir archivo', () => archivo.click()), archivo);
      caja.append(uso, crear('p', 'cx-ayuda', `${d.uso} % del espacio usado`), bot);
    }

    function editar(doc, sinGuardar = false) {
      abierto = doc || {};
      const fijo = !!abierto.fijo;
      const t = crear('input', 'cx-campo'), x = crear('textarea', 'cx-campo'), err = crear('p', 'cx-error');
      t.type = 'text'; t.maxLength = 80; t.placeholder = 'Título'; t.value = abierto.titulo || ''; t.readOnly = fijo;
      x.placeholder = 'Escríbelo como se lo explicarías a alguien nuevo.'; x.value = abierto.texto || ''; x.readOnly = fijo;
      const original = sinGuardar ? null : t.value + '\n' + x.value;
      campos = () => t.value + '\n' + x.value !== original;
      caja.replaceChildren(cabecera(fijo ? 'Ver' : abierto.id ? 'Editar nota' : 'Nueva nota', async () => {
        if (!campos() || await confirmar('¿Salir sin guardar los cambios?')) lista();
      }, 'Volver a la lista'), t, x, err);
      if (fijo) { caja.appendChild(crear('p', 'cx-ayuda', 'La mantiene Lucía en el Drive: aquí solo se lee. Para añadir algo, escribe una nota.')); return; }
      caja.appendChild(crear('p', 'cx-ayuda', 'Vale desde la siguiente pregunta (como mucho, en un minuto). No pongas contraseñas ni datos personales.'));
      const bot = crear('div', 'cx-bot');
      const hacer = async (b, f) => {
        bot.querySelectorAll('button').forEach(y => { y.disabled = true; });
        try { await f(); lista(); }
        catch (e) {
          err.textContent = e.message;
          bot.querySelectorAll('button').forEach(y => { y.disabled = false; });
        }
      };
      if (abierto.id) bot.appendChild(boton('cx-b borrar', 'Borrar', async e => {
        if (await confirmar(`¿Borrar «${abierto.titulo}»? Dejará de usarla todo el equipo.`)) hacer(e.target, () => pedir('DELETE', `/${encodeURIComponent(abierto.id)}`));
      }));
      bot.appendChild(boton('cx-b pral', 'Guardar', e => hacer(e.target, () => pedir('POST', '',
        {id: abierto.id || '', version: abierto.version || '', titulo: t.value, texto: x.value, autor: o.autor ? o.autor() : ''}))));
      caja.appendChild(bot);
      if (!doc) t.focus();
    }
    return {verChat: () => ver(false)};
  }

  window.SugrafBotComun = {clave, nombre, segun, cara, elegir, montar};
})();
