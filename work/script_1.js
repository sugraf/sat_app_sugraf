
// ===================================================================== utilidades
// Sesión propia de la app de comerciales (no comparte nada con la del SAT).
const TOKEN_KEY = 'sugraf_com_token', NOMBRE_KEY = 'sugraf_com_nombre';
function leer(k){ try { return localStorage.getItem(k); } catch (e) { return null; } }
function escribir(k, v){ try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) {} }
let TOKEN = leer(TOKEN_KEY);

async function entrar() {
  const usuario = document.getElementById('login-user').value, clave = document.getElementById('login-pass').value;
  if (!clave) return;
  showLoading();
  try {
    const r = await fetch('/api/comercial/login', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({usuario, clave})});
    const d = await r.json().catch(() => ({}));
    hideLoading();
    if (!r.ok) { await appAlert(d.detail || 'No se ha podido entrar.', {type: 'error'}); return; }
    escribir(TOKEN_KEY, d.token); escribir(NOMBRE_KEY, d.nombre); escribir('sugraf_com_ultimo', usuario);
    location.reload();
  } catch (e) { hideLoading(); await appAlert('Sin conexión con el servidor.', {type: 'error'}); }
}
function salir() {
  escribir(TOKEN_KEY, null); escribir(NOMBRE_KEY, null);
  try { sessionStorage.removeItem('sugraf_com_bot_conversacion'); } catch (e) {}
  location.hash = ''; location.reload();
}
function mostrarLogin() {
  document.body.classList.add('sin-sesion');
  document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
  document.getElementById('view-login').style.display = '';
  const ultimo = leer('sugraf_com_ultimo'); if (ultimo) document.getElementById('login-user').value = ultimo;
  setTimeout(() => document.getElementById('login-pass').focus(), 100);
}

let YO = null;           // datos del usuario, opciones y colores
let CLIENTES = null;     // listado ligero
let clientesCargando = null;

function esc(v){ return String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function norm(t){ return String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().trim(); }
function hoyISO(){ const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset()*60000).toISOString().slice(0,10); }
function isoDe(d){ return new Date(d.getTime() - d.getTimezoneOffset()*60000).toISOString().slice(0,10); }
function fechaLarga(iso){ if(!iso) return ''; const [y,m,d] = iso.split('-').map(Number); return new Date(y,m-1,d).toLocaleDateString('es-ES',{weekday:'long', day:'numeric', month:'long'}); }
function fechaCorta(iso){ const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || ''); return m ? `${m[3]}/${m[2]}/${m[1].slice(2)}` : ''; }
function eur(n){ return (n == null || n === '' || isNaN(n)) ? '—' : Number(n).toLocaleString('es-ES',{minimumFractionDigits:2, maximumFractionDigits:2}) + ' €'; }
function dur(min){ min = Number(min)||0; if(!min) return ''; const h = Math.floor(min/60), m = min%60; return h ? `${h} h${m ? ' '+m+' min' : ''}` : `${m} min`; }
function minutos(h){ const m = /^(\d{1,2}):(\d{2})/.exec(h||''); return m ? (+m[1])*60 + (+m[2]) : null; }

async function api(ruta, opciones = {}) {
  const r = await fetch('/api/comercial' + ruta, {
    ...opciones,
    headers: {'Content-Type':'application/json', 'Authorization':'Bearer ' + TOKEN, ...(opciones.headers||{})},
  });
  let datos = {};
  try { datos = await r.json(); } catch(e) {}
  if (r.status === 401) {
    escribir(TOKEN_KEY, null);
    await appAlert(datos.detail || 'Tu sesión ha caducado. Vuelve a entrar.', {type:'error'});
    location.reload();
    throw new Error('401');
  }
  if (!r.ok) { const e = new Error(datos.detail || `Error ${r.status}`); e.status = r.status; throw e; }
  return datos;
}

async function conCarga(fn) {
  showLoading();
  try { return await fn(); }
  catch (e) { if (e.message !== '401') await appAlert(e.message, {type:'error'}); return null; }
  finally { hideLoading(); }
}

function badgeTipo(r) {
  if (r.ESTADO === 'SIN TERMINAR') return '<span class="badge warn">Sin terminar</span>';
  if (r.ESTADO === 'PROGRAMADA') return `<span class="badge prog">${esc(r.SUBTIPO || 'Programada')} · programada</span>`;
  const t = r.TIPO.toLowerCase();
  return `<span class="badge ${t}">${t === 'precio' ? 'Precio dado' : t}</span>`;
}

function colorClase(clase){ return (YO && YO.colores[clase]) ? YO.colores[clase].color : '#94a3b8'; }
function chipPrecio(p, tam='') { if(!p) return ''; return `<span class="precio ${tam}"><i style="background:${colorClase(p.clase)}"></i>${eur(p.precio)}</span>`; }

// ===================================================================== navegación
const VISTAS = ['hoy','clientes','ficha','precios','pedidos','agenda','ruta','seguimiento','documentos','calculadora'];
function irA(v) { location.hash = v; }
function mostrarVista() {
  if (!TOKEN) return;
  const h = (location.hash || '#hoy').slice(1);
  const [vista, arg] = h.split('/');
  const v = VISTAS.includes(vista) ? vista : 'hoy';
  document.querySelectorAll('.view').forEach(el => el.classList.toggle('active', el.id === 'view-' + v));
  document.querySelectorAll('.nav button[data-v]').forEach(b => b.classList.toggle('on', b.dataset.v === v || (v === 'ficha' && b.dataset.v === 'clientes') || (v === 'calculadora' && b.dataset.v === 'seguimiento')));
  window.scrollTo(0, 0);
  if (v === 'hoy') cargarHoy();
  if (v === 'clientes') pintarClientes();
  if (v === 'ficha') cargarFicha(decodeURIComponent(arg || ''));
  if (v === 'agenda') cargarAgenda();
  if (v === 'precios') setTimeout(() => document.getElementById('pre-q').focus(), 50);
  if (v === 'ruta') cargarRuta();
  if (v === 'seguimiento') cargarSeguimiento();
  if (v === 'pedidos') abrirPedidos();
  if (v === 'documentos') cargarDocumentos();
  if (v === 'calculadora') abrirCalculadora();
  actualizarPieRuta();
}
window.addEventListener('hashchange', mostrarVista);

// Cada hoja que se abre queda encima de las que ya estaban abiertas (p. ej. el buscador de clientes sobre el formulario).
function abrirHoja(id){ const el = document.getElementById(id); el.style.zIndex = 300 + document.querySelectorAll('.sheet.show').length * 10; el.classList.add('show'); document.body.style.overflow = 'hidden'; document.body.classList.add('hoja-abierta'); }
function cerrarHoja(id){ document.getElementById(id).classList.remove('show'); if(!document.querySelector('.sheet.show')) { document.body.style.overflow = ''; document.body.classList.remove('hoja-abierta'); } }

function menuNuevo() { nuevaActividad('VISITA'); }

// ===================================================================== clientes
function cargarClientes() {
  if (CLIENTES) return Promise.resolve(CLIENTES);
  if (!clientesCargando) {
    clientesCargando = api('/clientes').then(d => (CLIENTES = d.clientes)).catch(async e => {
      clientesCargando = null;
      document.getElementById('cli-lista').innerHTML = `<div class="aviso">${esc(e.message)}</div>`;
      CLIENTES = null; return [];
    });
  }
  return clientesCargando;
}

function filtrarClientes(q, soloMios) {
  const palabras = norm(q).split(/\s+/).filter(Boolean);
  return (CLIENTES || []).filter(c => {
    if (soloMios && !c.mio) return false;
    if (!palabras.length) return true;
    const t = norm(`${c.nombre} ${c.nombre_comercial} ${c.poblacion} ${c.provincia} ${c.codigo}`);
    return palabras.every(p => t.includes(p));
  });
}

// Marcas de alerta de un cliente: incidencias abiertas, avisos del SAT abiertos y «no visitar».
function badgesAlerta(a, noVisitar) {
  a = a || {};
  return (a.incidencias ? `<span class="badge bad">Incidencia${a.incidencias > 1 ? ' ×' + a.incidencias : ''}</span>` : '') +
         (a.sat ? `<span class="badge warn">SAT abierto</span>` : '') +
         (noVisitar ? '<span class="badge">No visitar</span>' : '');
}
function filaCliente(c, accion) {
  const est = c.estado === 'dormido' ? '<span class="badge bad">Dormido</span>' : c.estado === 'en_riesgo' ? '<span class="badge warn">En riesgo</span>' : '';
  return `<div class="card click" onclick="${accion}('${esc(c.codigo)}')">
    <div class="row between" style="align-items:flex-start;"><div class="t-strong">${esc(c.nombre)}</div><span class="row wrap" style="gap:4px; justify-content:flex-end;">${badgesAlerta(c.alertas, c.no_visitar)}${est}${c.mio ? `<span class="badge ok">${esc(YO.nombre)}</span>` : ''}</span></div>
    <div class="t-small">${esc([c.nombre_comercial, c.poblacion, c.provincia].filter(Boolean).join(' · '))}</div>
    <div class="t-small">${c.comercial ? 'Comercial: ' + esc(c.comercial) : 'Sin comercial asignado'}${c.ultima_compra ? ' · Última compra ' + fechaCorta(c.ultima_compra) : ''}</div>
  </div>`;
}

// Filtros de la pantalla Clientes: control de visitas de la cartera, a recuperar y búsqueda en todos.
let filtroClientes = 'cartera', RECUPERAR = null, CONTROL = null;   // al entrar: su cartera (Master: buscar en todos; ver arranque)
const FILTROS_CLIENTES = [['cartera', 'Mi cartera'], ['toca', 'Toca visitar'], ['demasiado', 'Visitados de más'], ['recuperar', 'A recuperar'], ['todos', 'Buscar en todos']];
async function pintarClientes() {
  // Master: «Buscar en todos» delante (es su opción por defecto); comerciales: «Mi cartera» delante.
  const filtrosCli = YO.rol === 'master' ? [...FILTROS_CLIENTES.filter(f => f[0] === 'todos'), ...FILTROS_CLIENTES.filter(f => f[0] !== 'todos')] : FILTROS_CLIENTES;
  document.getElementById('cli-filtros').innerHTML = filtrosCli.map(([k, t]) =>
    `<button class="chip ${filtroClientes === k ? 'on' : ''}" onclick="filtroClientes='${k}'; pintarClientes()">${YO.rol === 'master' && k === 'cartera' ? 'Carteras' : t}</button>`).join('');
  if (filtroClientes === 'recuperar') return pintarRecuperar();
  if (filtroClientes === 'todos') {
    if (!CLIENTES) { document.getElementById('cli-lista').innerHTML = '<div class="empty">Cargando clientes...</div>'; await cargarClientes(); }
    const lista = filtrarClientes(document.getElementById('cli-q').value, false), max = 60;
    document.getElementById('cli-lista').innerHTML = lista.length
      ? lista.slice(0, max).map(c => filaCliente(c, 'abrirFicha')).join('') + (lista.length > max ? `<div class="empty">${lista.length - max} más: afina la búsqueda.</div>` : '')
      : '<div class="empty">No hay clientes con esa búsqueda.</div>';
    return;
  }
  return pintarControl();
}

async function pintarControl() {
  const cont = document.getElementById('cli-lista'), com = filtroComercial('cli-comercial');
  if (!CONTROL || CONTROL.com !== com) {
    cont.innerHTML = '<div class="empty">Calculando...</div>';
    try { CONTROL = {com, ...(await api('/control' + (com ? '?comercial=' + encodeURIComponent(com) : '')))}; }
    catch (e) { cont.innerHTML = `<div class="aviso">${esc(e.message)}</div>`; return; }
  }
  const palabras = norm(document.getElementById('cli-q').value).split(/\s+/).filter(Boolean);
  let lista = CONTROL.clientes.filter(c => palabras.every(p => norm(c.nombre + ' ' + c.poblacion + ' ' + c.codigo).includes(p)));
  if (filtroClientes === 'toca') lista = lista.filter(c => c.estado === 'toca' || c.estado === 'pronto');
  if (filtroClientes === 'demasiado') lista = lista.filter(c => c.estado === 'demasiado');
  const textos = {toca: 'No hay clientes a los que toque visitar.', demasiado: 'Ningún cliente se está visitando de más.', cartera: 'No hay clientes en la cartera.'};
  const etiqueta = {toca: ['bad', 'Toca visitar'], pronto: ['', 'Pronto'], demasiado: ['warn', 'De más'], ok: ['ok', 'Al día'], no_visitar: ['', 'No visitar']};
  cont.innerHTML = `<div class="aviso info">${esc(CONTROL.criterio)}</div>` + (lista.length ? lista.slice(0, 120).map(c => `
    <div class="card click estado-${c.estado}" onclick="abrirFicha('${esc(c.codigo)}')">
      <div class="row between" style="align-items:flex-start;"><span class="t-strong">${esc(c.nombre)}</span><span class="row wrap" style="gap:4px; justify-content:flex-end;">${badgesAlerta(c.alertas)}<span class="badge ${etiqueta[c.estado][0]}">${etiqueta[c.estado][1]}</span></span></div>
      <div class="t-small">${esc(c.poblacion)}${YO.permisos.ver_todos ? ' · ' + esc(c.usuario) : ''} · ${esc(c.frecuencia)}${c.fijada ? '' : ' (propuesta)'}${c.telefonico ? ' · <span class="badge">&#9742; Telefónico</span>' : ''}</div>
      <div class="t-small">Última visita: ${c.ultima_visita ? fechaCorta(c.ultima_visita) + ` (hace ${c.dias_sin_visita} días)` : 'ninguna registrada'} · ${c.visitas_90d} en 90 días${c.telefonico ? ` · ${c.llamadas_90d} llamada${c.llamadas_90d === 1 ? '' : 's'}` : ''}</div>
      ${c.texto ? `<div class="t-small" style="margin-top:4px; color:${c.estado === 'toca' ? '#fca5a5' : c.estado === 'demasiado' ? '#fde68a' : 'var(--accent)'}">${esc(c.texto)}</div>` : ''}
    </div>`).join('') + (lista.length > 120 ? `<div class="empty">${lista.length - 120} más: usa el buscador.</div>` : '')
    : `<div class="empty">${textos[filtroClientes] || 'Sin resultados.'}</div>`);
}
function abrirFicha(codigo){ location.hash = 'ficha/' + encodeURIComponent(codigo); }

async function pintarRecuperar() {
  const cont = document.getElementById('cli-lista');
  if (!RECUPERAR) {
    cont.innerHTML = '<div class="empty">Calculando...</div>';
    const com = filtroComercial('cli-comercial');
    try { RECUPERAR = await api('/recuperar' + (com ? '?comercial=' + encodeURIComponent(com) : '')); } catch (e) { cont.innerHTML = `<div class="aviso">${esc(e.message)}</div>`; return; }
  }
  const palabras = norm(document.getElementById('cli-q').value).split(/\s+/).filter(Boolean);
  const lista = RECUPERAR.clientes.filter(c => palabras.every(p => norm(c.nombre + ' ' + c.poblacion).includes(p)));
  cont.innerHTML = `<div class="aviso info">${esc(RECUPERAR.criterio)} Ordenados por lo que compraban.</div>` + (lista.length ? lista.slice(0, 80).map(c => `
    <div class="card click borde-${c.estado === 'dormido' ? 'rojo' : 'ambar'}" onclick="abrirFicha('${esc(c.codigo)}')">
      <div class="row between"><span class="t-strong">${esc(c.nombre)}</span>${c.estado === 'dormido' ? '<span class="badge bad">Dormido</span>' : '<span class="badge warn">En riesgo</span>'}</div>
      <div class="t-small">${esc(c.poblacion)}${YO.permisos.ver_todos ? ' · ' + esc(c.comercial || 'sin comercial') : ''} · compraba ${eur(c.compraba_al_anio)}/año · última ${fechaCorta(c.ultima)}</div>
      <div class="t-small" style="margin-top:4px;color:#fde68a">${esc(c.motivo)}</div></div>`).join('') : '<div class="empty">No hay clientes a recuperar con ese filtro.</div>');
}

// --- selector de cliente (para visitas, llamadas y precios)
let pickCallback = null;
async function elegirCliente(callback, permitirOtro = true) {
  pickCallback = callback;
  document.getElementById('pick-q').value = '';
  document.getElementById('pick-mios').checked = YO.rol === 'comercial';
  document.getElementById('pick-lista').innerHTML = '<div class="empty">Cargando clientes...</div>';
  document.getElementById('pick-lista').dataset.otro = permitirOtro ? '1' : '';
  abrirHoja('sh-cliente');
  await cargarClientes();
  pintarPicker();
  setTimeout(() => document.getElementById('pick-q').focus(), 80);
}
function pintarPicker() {
  const q = document.getElementById('pick-q').value.trim();
  const soloMios = document.getElementById('pick-mios').checked;
  let lista = filtrarClientes(q, soloMios).slice(0, 40);
  let html = '';
  if (soloMios && q && !lista.length) {
    // No está entre los suyos: se enseñan los del resto de comerciales.
    lista = filtrarClientes(q, false).slice(0, 40);
    if (lista.length) html += '<div class="t-small" style="margin:4px 2px 10px;">No está entre tus clientes; resultados de todos:</div>';
  }
  html += lista.map(c => filaCliente(c, 'pickElegido')).join('');
  if (document.getElementById('pick-lista').dataset.otro && q)
    html += `<div class="card click" onclick="pickOtro()"><div class="t-strong">+ Usar «${esc(q)}»</div><div class="t-small">Cliente potencial o no dado de alta en Pirineos</div></div>`;
  document.getElementById('pick-lista').innerHTML = html || '<div class="empty">Escribe el nombre del cliente.</div>';
}
function pickElegido(codigo) {
  const c = CLIENTES.find(x => x.codigo === codigo);
  cerrarHoja('sh-cliente');
  if (pickCallback) pickCallback({codigo: c.codigo, nombre: c.nombre, poblacion: c.poblacion});
}
function pickOtro() {
  const q = document.getElementById('pick-q').value.trim();
  cerrarHoja('sh-cliente');
  if (pickCallback) pickCallback({codigo: '', nombre: q, poblacion: ''});
}

// ===================================================================== pedidos
// El comercial elige cliente, si son consumibles o maquinaria, añade las líneas (artículo de Pirineos o nombre libre,
// cantidad y nota) y lo envía: llega un correo a la oficina (carolina@sugraf.es). El borrador se queda en PED
// mientras no se envíe (se puede ir a otra pestaña y volver).
const DESTINO_PEDIDOS = 'carolina@sugraf.es';
let PED = null, PED_PESTANA = 'nuevo', _tPed = null, _nPed = 0;
function pedidoVacio(cliente) {
  return {cliente: cliente || null, tipo: '', lineas: [], contacto: '', observaciones: ''};
}
function abrirPedidos() {
  if (!PED) PED = pedidoVacio();
  pestanaPedidos(PED_PESTANA);
}
function nuevoPedido(cliente) {
  if (!PED || (!PED.lineas.length && !PED.cliente)) PED = pedidoVacio(cliente);
  else if (cliente && (!PED.cliente || PED.cliente.codigo !== cliente.codigo)) {
    // Hay un borrador de otro cliente: se cambia el cliente pero se conservan las líneas.
    PED.cliente = cliente;
  }
  PED_PESTANA = 'nuevo';
  if ((location.hash || '').slice(1) === 'pedidos') abrirPedidos(); else irA('pedidos');
}
function pestanaPedidos(p) {
  PED_PESTANA = p;
  document.getElementById('ped-tab-nuevo').classList.toggle('on', p === 'nuevo');
  document.getElementById('ped-tab-enviados').classList.toggle('on', p === 'enviados');
  document.getElementById('ped-form').style.display = p === 'nuevo' ? '' : 'none';
  document.getElementById('ped-lista').style.display = p === 'enviados' ? '' : 'none';
  document.getElementById('ped-comercial').style.visibility = p === 'enviados' ? '' : 'hidden';
  if (p === 'nuevo') pintarPedido(); else cargarPedidos();
}
// Guarda en PED lo escrito en los campos antes de repintar.
function leerCamposPedido() {
  if (!PED || !document.getElementById('ped-obs')) return;
  const v = id => (document.getElementById(id)?.value || '');
  PED.contacto = v('ped-contacto'); PED.observaciones = v('ped-obs');
  document.querySelectorAll('[data-ped-cant]').forEach(el => { const l = PED.lineas[+el.dataset.pedCant]; if (l) l.cantidad = el.value; });
  document.querySelectorAll('[data-ped-nota]').forEach(el => { const l = PED.lineas[+el.dataset.pedNota]; if (l) l.nota = el.value; });
}
function pintarPedido() {
  const P = PED, ast = ' <span style="color:#fca5a5">*</span>';
  const esMaq = P.tipo === 'Maquinaria';
  const lineas = P.lineas.map((l, i) => `<div class="card" style="padding:10px 12px; margin:8px 0;">
      <div class="row between" style="gap:10px; align-items:flex-start;">
        <div style="flex:1; min-width:0;"><div class="t-strong" style="font-size:0.9rem;">${l.descripcion || l.referencia ? esc(l.descripcion || l.referencia) : `&#128247; ${esMaq ? 'Máquina' : 'Artículo'} ${i + 1} (por foto)`}</div>
          <div class="t-small">${l.referencia ? 'Ref. ' + esc(l.referencia) : l.descripcion ? 'Sin referencia de Pirineos (nombre libre)' : 'Sin referencia: la oficina la verá en la foto'}</div></div>
        <button class="btn btn-ghost btn-sm" type="button" onclick="quitarLineaPedido(${i})">Quitar</button>
      </div>
      <div style="display:grid; grid-template-columns:96px 1fr; gap:8px; margin-top:8px;">
        <input type="number" inputmode="decimal" min="0" step="any" data-ped-cant="${i}" value="${esc(l.cantidad)}" aria-label="Cantidad" placeholder="Cant.">
        <input type="text" data-ped-nota="${i}" value="${esc(l.nota)}" placeholder="${esMaq ? 'Configuración, opciones, color...' : 'Nota (formato, medida, color...)'}">
      </div>
      ${l.foto ? `<div class="row" style="gap:10px; margin-top:8px; align-items:center;">
          <img src="${l.foto}" alt="Foto" style="width:64px; height:64px; object-fit:cover; border-radius:8px; border:1px solid var(--line); cursor:pointer;" onclick="verFotoPedido(${i})">
          <span class="t-small" style="flex:1;">Foto adjunta</span>
          <button class="btn btn-ghost btn-sm" type="button" onclick="this.nextElementSibling.click()">Repetir</button><input type="file" accept="image/*" capture="environment" style="display:none" onchange="fotoLineaPedido(${i}, this)">
          ${l.descripcion || l.referencia ? `<button class="btn btn-ghost btn-sm" type="button" onclick="quitarFotoPedido(${i})">Quitar</button>` : ''}</div>`
        : `<button class="btn btn-ghost btn-sm" type="button" style="margin-top:8px;" onclick="this.nextElementSibling.click()">&#128247; Hacer foto (etiqueta, referencia...)</button><input type="file" accept="image/*" capture="environment" style="display:none" onchange="fotoLineaPedido(${i}, this)">`}
      </div>`).join('');
  document.getElementById('ped-form').innerHTML = `
    ${P.origen === 'ficha' ? `<div class="aviso info" style="margin-bottom:12px;">Pedido preparado desde las compras de la ficha. Las cantidades son las de la última vez que lo compró: revísalas y pulsa «Enviar pedido».</div>` : ''}
    <label style="margin-top:0;">Cliente${ast}</label>
    <div class="campo-cliente" onclick="elegirClientePedido()"><span id="ped-cliente" class="${P.cliente ? '' : 'vacio'}">${P.cliente ? esc(P.cliente.nombre) + (P.cliente.codigo ? ` <span class="t-small">· ${esc(P.cliente.codigo)}</span>` : '') : 'Elegir cliente'}</span><span class="t-small">Cambiar</span></div>
    <label>¿Qué se pide?${ast}</label>
    <div class="seg" id="ped-tipo">${[['Consumibles', 'Consumibles'], ['Maquinaria', 'Maquinaria']].map(([v, n]) =>
      `<button type="button" class="${P.tipo === v ? 'on' : ''}" onclick="tipoPedido('${v}')">${n}</button>`).join('')}</div>
    <label>${esMaq ? 'Máquinas' : 'Artículos'}${ast} <span style="text-transform:none; letter-spacing:0; font-weight:600;">(${P.lineas.length} línea${P.lineas.length === 1 ? '' : 's'})</span></label>
    <div id="ped-lineas">${lineas || `<div class="t-small" style="margin:4px 2px 8px;">Busca ${esMaq ? 'la máquina' : 'el artículo'} por referencia o nombre y tócala para añadirla, o simplemente hazle una foto (no hace falta escribir nada).</div>`}</div>
    <div class="buscador">
      <svg viewBox="0 0 24 24" fill="none" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
      <input type="search" id="ped-buscar" autocomplete="off" placeholder="+ Añadir: referencia o nombre..." oninput="buscarArticuloPedido(this.value)" onfocus="if (!this.value) buscarArticuloPedido('')">
    </div>
    <button class="btn btn-ghost btn-block" type="button" style="margin-top:8px;" onclick="this.nextElementSibling.click()">&#128247;&nbsp; Añadir ${esMaq ? 'máquina' : 'artículo'} con una foto</button><input type="file" accept="image/*" capture="environment" style="display:none" onchange="nuevaLineaFoto(this)">
    <div id="ped-res"></div>
    <label>Comentarios</label>
    <textarea id="ped-obs" data-dictado placeholder="Cualquier cosa que deba saber la oficina...">${esc(P.observaciones)}</textarea>
    <label>Persona de contacto <span style="text-transform:none; letter-spacing:0; font-weight:600;">(opcional)</span></label>
    <input id="ped-contacto" value="${esc(P.contacto)}" placeholder="Nombre y teléfono">
    <div style="display:grid; grid-template-columns:1fr 2fr; gap:10px; margin:16px 0 8px;">
      <button class="btn btn-ghost" type="button" onclick="borrarPedido()">Vaciar</button>
      <button class="btn btn-primary" type="button" id="ped-enviar" onclick="enviarPedido()">Enviar pedido</button>
    </div>
    <div class="t-small" style="text-align:center;">Llega por correo a ${DESTINO_PEDIDOS}</div>
    <div style="height:80px"></div>`;
}
function elegirClientePedido() {
  leerCamposPedido();
  elegirCliente(c => { PED.cliente = c; pintarPedido(); if (c && c.codigo) habitualesCliente(c.codigo); });
}
function tipoPedido(t) { leerCamposPedido(); PED.tipo = t; pintarPedido(); }
function quitarLineaPedido(i) { leerCamposPedido(); PED.lineas.splice(i, 1); pintarPedido(); }
function anadirLineaPedido(linea) {
  leerCamposPedido();
  const ya = linea.referencia && PED.lineas.find(l => l.referencia === linea.referencia);
  if (ya) ya.cantidad = (parseFloat(String(ya.cantidad).replace(',', '.')) || 0) + 1;
  else PED.lineas.push({cantidad: 1, nota: '', ...linea});
  pintarPedido();
  const b = document.getElementById('ped-buscar'); if (b) b.focus();
}
// Foto de una línea: se hace con la cámara del móvil, se reduce (lado mayor 1600 px, JPEG) para que el envío
// sea ligero y se adjunta al correo del pedido.
const FOTO_LADO = 1600, FOTO_CALIDAD = 0.72, MAX_FOTOS_PEDIDO = 10;
function reducirFoto(fichero) {
  return new Promise((ok, mal) => {
    const url = URL.createObjectURL(fichero), img = new Image();
    img.onload = () => {
      const k = Math.min(1, FOTO_LADO / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      ok(c.toDataURL('image/jpeg', FOTO_CALIDAD));
    };
    img.onerror = () => { URL.revokeObjectURL(url); mal(new Error('No se ha podido leer la foto.')); };
    img.src = url;
  });
}
async function fotoLineaPedido(i, input) {
  const f = input.files && input.files[0]; if (!f) return;
  leerCamposPedido();
  const l = PED.lineas[i]; if (!l) return;
  if (!l.foto && PED.lineas.filter(x => x.foto).length >= MAX_FOTOS_PEDIDO) { await appAlert(`Como mucho ${MAX_FOTOS_PEDIDO} fotos por pedido.`, {type: 'error'}); return; }
  try { l.foto = await reducirFoto(f); }
  catch (e) { await appAlert(e.message, {type: 'error'}); return; }
  pintarPedido();
}
// Línea nueva solo con foto (sin referencia ni nombre): luego se pone la cantidad y, si se quiere, una nota.
async function nuevaLineaFoto(input) {
  const f = input.files && input.files[0]; if (!f) return;
  leerCamposPedido();
  if (PED.lineas.filter(x => x.foto).length >= MAX_FOTOS_PEDIDO) { await appAlert(`Como mucho ${MAX_FOTOS_PEDIDO} fotos por pedido.`, {type: 'error'}); return; }
  let foto;
  try { foto = await reducirFoto(f); }
  catch (e) { await appAlert(e.message, {type: 'error'}); return; }
  PED.lineas.push({referencia: '', descripcion: '', cantidad: 1, nota: '', foto});
  pintarPedido();
}
function quitarFotoPedido(i) { leerCamposPedido(); if (PED.lineas[i]) PED.lineas[i].foto = ''; pintarPedido(); }
function verFotoPedido(i) {
  const l = PED.lineas[i]; if (!l || !l.foto) return;
  const w = window.open(); if (w) w.document.write(`<title>Foto</title><body style="margin:0;background:#000"><img src="${l.foto}" style="width:100%;height:auto"></body>`);
}
function htmlTextoLibrePedido(q) {
  return `<div class="card" style="padding:9px 12px; margin:6px 0; cursor:pointer; border-style:dashed;" onclick="usarTextoLibrePedido()">
    <div class="t-strong" style="font-size:0.88rem;">&#9998; Añadir «${esc(q.trim())}» tal cual</div><div class="t-small">Nombre libre, sin artículo de Pirineos</div></div>`;
}
function usarTextoLibrePedido() {
  const t = (document.getElementById('ped-buscar')?.value || '').trim().replace(/\s+/g, ' ');
  if (!t) return;
  clearTimeout(_tPed); _nPed++;
  anadirLineaPedido({referencia: '', descripcion: t});
}
function elegirArticuloPedido(i) {
  const a = (window._artsPedido || [])[i]; if (!a) return;
  clearTimeout(_tPed); _nPed++;
  anadirLineaPedido({referencia: a.referencia, descripcion: a.descripcion});
}
// Buscador de artículos del pedido. Con cliente elegido, primero lo que ese cliente compra (por ejemplo, al escribir
// «vinilo» salen los vinilos que compra siempre); debajo, «Otra referencia» para buscar en todos los artículos o
// añadirlo con un nombre libre. Sin coincidencias en sus compras, se busca directamente en todos.
const HABITUALES = {};
async function habitualesCliente(cod) {
  if (!cod) return [];
  if (!HABITUALES[cod]) {
    try { HABITUALES[cod] = (await api('/clientes/' + encodeURIComponent(cod) + '/habituales')).compras || []; }
    catch (e) { return []; }
  }
  return HABITUALES[cod];
}
const vecesTxt = n => `${n} ${n === 1 ? 'vez' : 'veces'}`;
function htmlHabitualesPedido(lista, titulo, q) {
  window._habPedido = lista;
  return `<div class="t-small" style="margin:10px 2px 4px; font-weight:700; color:#bfe0f7;">${esc(titulo)}</div>` +
    lista.map((h, i) => `<div class="card" style="padding:9px 12px; margin:6px 0; cursor:pointer; border-color:rgba(96,165,250,.45);" onclick="elegirHabitualPedido(${i})">
      <div class="t-strong" style="font-size:0.88rem;">${esc(h.descripcion || h.referencia)}</div>
      <div class="t-small">${h.referencia ? 'Ref. ' + esc(h.referencia) + ' · ' : ''}comprado ${vecesTxt(h.veces)} · última ${fechaCorta(h.ultima_fecha)}${h.ultima_cantidad ? ' (' + Number(h.ultima_cantidad).toLocaleString('es-ES') + ' uds.)' : ''}</div></div>`).join('') +
    (q ? `<div class="card" style="padding:9px 12px; margin:6px 0; cursor:pointer; border-style:dashed;" onclick="buscarArticuloPedido(document.getElementById('ped-buscar').value, true)">
      <div class="t-strong" style="font-size:0.88rem;">&#128269; Otra referencia: buscar «${esc(q.trim())}» en todos los artículos</div><div class="t-small">O añadirlo con un nombre libre</div></div>` : '');
}
function elegirHabitualPedido(i) {
  const h = (window._habPedido || [])[i]; if (!h) return;
  clearTimeout(_tPed); _nPed++;
  anadirLineaPedido({referencia: h.referencia, descripcion: h.descripcion});
}
function buscarArticuloPedido(q, enTodos = false) {
  clearTimeout(_tPed);
  const res = document.getElementById('ped-res'), cod = PED.cliente && PED.cliente.codigo;
  const n0 = ++_nPed;
  const palabras = norm(q).split(/\s+/).filter(Boolean);
  if (!enTodos && cod) {
    habitualesCliente(cod).then(hab => {
      if (n0 !== _nPed) return;
      if (!palabras.length) {   // campo vacío: lo que más compra
        const top = hab.filter(h => h.veces >= 2).sort((a, b) => b.veces - a.veces).slice(0, 8);
        res.innerHTML = top.length ? htmlHabitualesPedido(top, `Lo que más compra ${PED.cliente.nombre}`, '') : '';
        return;
      }
      const coinciden = hab.filter(h => palabras.every(w => norm(h.referencia + ' ' + h.descripcion + ' ' + h.familia).includes(w)))
        .sort((a, b) => b.veces - a.veces || (b.ultima_fecha || '').localeCompare(a.ultima_fecha || '')).slice(0, 10);
      if (coinciden.length) res.innerHTML = htmlHabitualesPedido(coinciden, `Lo que compra ${PED.cliente.nombre}`, q);
      else buscarArticuloPedido(q, true);
    });
    return;
  }
  if (q.trim().length < 2) { res.innerHTML = q.trim() ? htmlTextoLibrePedido(q) : ''; return; }
  res.innerHTML = htmlTextoLibrePedido(q);
  _tPed = setTimeout(async () => {
    const n = ++_nPed;
    res.innerHTML = htmlTextoLibrePedido(q) + '<div class="t-small" style="padding:8px 2px;">Buscando artículos...</div>';
    let d;
    try { d = await api(`/articulos?limite=15&q=${encodeURIComponent(q)}${cod ? '&cliente=' + encodeURIComponent(cod) : ''}`); }
    catch (e) { if (n === _nPed) res.innerHTML = htmlTextoLibrePedido(q) + `<div class="t-small" style="padding:8px 2px;">${esc(e.message)}</div>`; return; }
    if (n !== _nPed) return;
    window._artsPedido = d.articulos || [];
    const compra = new Set(((cod && HABITUALES[cod]) || []).map(h => h.referencia));
    res.innerHTML = htmlTextoLibrePedido(q) + (window._artsPedido.length ? window._artsPedido.map((a, i) => `<div class="card" style="padding:9px 12px; margin:6px 0; cursor:pointer;" onclick="elegirArticuloPedido(${i})">
        <div class="t-strong" style="font-size:0.88rem;">${esc(a.descripcion)}</div><div class="t-small">Ref. ${esc(a.referencia)}${a.familia ? ' · ' + esc(a.familia) : ''}${compra.has(a.referencia) ? ' · <b style="color:#bfe0f7">ya lo compra</b>' : ''}</div>${htmlStock(a, true)}</div>`).join('')
      : '<div class="t-small" style="padding:8px 2px;">No se ha encontrado en Pirineos: añádelo con el nombre tal cual.</div>');
  }, 300);
}
async function borrarPedido() {
  leerCamposPedido();
  if ((PED.lineas.length || PED.observaciones) && !(await appConfirm('¿Vaciar el pedido? Se borra todo lo que has puesto.', {okText: 'Vaciar'}))) return;
  PED = pedidoVacio(); pintarPedido();
}
async function enviarPedido() {
  leerCamposPedido();
  const P = PED;
  const lineas = P.lineas.map(l => ({referencia: l.referencia, descripcion: l.descripcion, nota: (l.nota || '').trim(),
                                     cantidad: parseFloat(String(l.cantidad).replace(',', '.')), foto: l.foto || ''}));
  const falta = [!P.cliente && 'el cliente', !P.tipo && 'si es de consumibles o de maquinaria', !lineas.length && 'al menos una línea'].filter(Boolean);
  if (falta.length) { await appAlert('Para enviar el pedido falta: ' + falta.join(', ') + '.', {type: 'error'}); return; }
  // El servidor (Vercel) no admite envíos de más de ~4,5 MB: las fotos ya van reducidas, pero se comprueba el total.
  if (lineas.reduce((t, l) => t + l.foto.length, 0) > 3_800_000) { await appAlert('Las fotos ocupan demasiado para un solo pedido: quita alguna o envía el pedido en dos.', {type: 'error'}); return; }
  const mala = lineas.find(l => !(l.cantidad > 0));
  const nombre = (l, i) => l.descripcion || l.referencia || `${P.tipo === 'Maquinaria' ? 'máquina' : 'artículo'} ${i + 1} (por foto)`;
  const iMala = lineas.findIndex(l => !(l.cantidad > 0));
  if (iMala >= 0) { await appAlert(`Pon una cantidad válida en «${nombre(lineas[iMala], iMala)}».`, {type: 'error'}); return; }
  const resumen = lineas.map((l, i) => `· ${String(l.cantidad).replace('.', ',')} × ${nombre(l, i)}${l.foto && (l.descripcion || l.referencia) ? ' (con foto)' : ''}`).join('\n');
  if (!(await appConfirm(`¿Enviar el pedido de ${P.tipo.toLowerCase()} de ${P.cliente.nombre} a ${DESTINO_PEDIDOS}?\n\n${resumen}`, {okText: 'Enviar'}))) return;
  const b = document.getElementById('ped-enviar'); if (b) b.disabled = true;
  const r = await conCarga(() => api('/pedidos', {method: 'POST', body: JSON.stringify({
    cod_cliente: P.cliente.codigo || '', cliente: P.cliente.nombre, tipo: P.tipo, lineas,
    contacto: P.contacto.trim(), observaciones: P.observaciones.trim()})}));
  if (b) b.disabled = false;
  if (!r) return;   // el error ya se ha enseñado; el borrador sigue ahí para reintentar
  PED = pedidoVacio();
  await appAlert(`Pedido enviado a ${(r.destinos || [DESTINO_PEDIDOS]).join(', ')}.` +
                 (r.guardado ? '' : '\n\n(No ha quedado en «Enviados» porque falta el fichero Pedidos_comerciales.json en Drive; el correo sí ha salido.)'), {type: 'success'});
  pintarPedido();
}
async function cargarPedidos() {
  const el = document.getElementById('ped-lista');
  el.innerHTML = '<div class="empty">Cargando...</div>';
  const com = filtroComercial('ped-comercial');
  let d;
  try { d = await api('/pedidos' + (com ? '?comercial=' + encodeURIComponent(com) : '')); }
  catch (e) { el.innerHTML = `<div class="aviso">${esc(e.message)}</div>`; return; }
  if (!d.historico) { el.innerHTML = '<div class="aviso info">Los pedidos se envían por correo, pero para verlos aquí hay que crear en Drive el fichero SAT-App/Comerciales/Pedidos_comerciales.json (con {"pedidos": []}).</div>'; return; }
  if (!d.pedidos.length) { el.innerHTML = '<div class="empty">Todavía no se ha enviado ningún pedido.</div>'; return; }
  const ver = YO.permisos.ver_todos;
  el.innerHTML = d.pedidos.map(p => `<div class="card">
      <div class="row between" style="gap:8px;"><span class="t-strong">${esc(p.cliente)}</span>
        <span><span class="badge ${p.tipo === 'Maquinaria' ? 'visita' : 'llamada'}">${esc(p.tipo)}</span></span></div>
      ${p.tramitado ? `<div class="t-small" style="color:#86efac;">&#10003; Tramitado: ${esc(p.tramitado.tipo)} ${esc(p.tramitado.documento || '')} del ${fechaCorta(p.tramitado.fecha)} en Pirineos</div>`
        : p.recordatorio ? `<div class="t-small" style="color:#fde68a;">Sin movimiento en Pirineos: recordatorio enviado a la oficina el ${esc(p.recordatorio.slice(8, 10) + '/' + p.recordatorio.slice(5, 7))}</div>` : ''}
      <div class="t-small" style="margin:2px 0 6px;">${esc(p.creado.slice(8, 10) + '/' + p.creado.slice(5, 7) + '/' + p.creado.slice(0, 4) + ' ' + p.creado.slice(11))}${ver ? ' · ' + esc(p.comercial) : ''}${p.cod_cliente ? ' · Cód. ' + esc(p.cod_cliente) : ''}</div>
      ${p.lineas.map(l => `<div class="t-txt">${esc(String(l.cantidad).replace('.', ','))} × ${esc(l.descripcion || l.referencia || (l.foto ? 'Por foto' : ''))}${l.referencia && l.descripcion ? ` <span class="t-small">ref. ${esc(l.referencia)}</span>` : ''}${l.nota ? ` <span class="t-small">— ${esc(l.nota)}</span>` : ''}${l.foto ? ' <span class="t-small">&#128247;</span>' : ''}</div>`).join('')}
      ${p.observaciones ? `<div class="t-small" style="margin-top:6px;">Comentarios: ${esc(p.observaciones)}</div>` : ''}
      ${p.contacto ? `<div class="t-small">Contacto: ${esc(p.contacto)}</div>` : ''}
      <div style="margin-top:8px;"><button class="btn btn-ghost btn-sm" onclick="repetirPedido('${esc(p.id)}')">Repetir pedido</button></div>
    </div>`).join('');
  window._pedidosEnviados = d.pedidos;
}
function repetirPedido(id) {
  const p = (window._pedidosEnviados || []).find(x => x.id === id); if (!p) return;
  PED = {...pedidoVacio({codigo: p.cod_cliente, nombre: p.cliente, poblacion: ''}), tipo: p.tipo,
         contacto: p.contacto || '', lineas: p.lineas.filter(l => l.referencia || l.descripcion).map(l => ({...l, foto: ''}))};
  pestanaPedidos('nuevo');
}

// ===================================================================== ficha de cliente
let FICHA = null;
async function cargarFicha(codigo) {
  const cont = document.getElementById('ficha');
  FICHA = null; SEL_COMPRAS.clear();
  cont.innerHTML = '<div class="empty">Cargando ficha (la primera vez puede tardar unos segundos)...</div>';
  try { FICHA = await api('/clientes/' + encodeURIComponent(codigo)); }
  catch (e) { cont.innerHTML = `<div class="aviso">${esc(e.message)}</div>`; return; }
  const c = FICHA.cliente, r = FICHA.resumen;
  const tel = c.movil || c.telefono;
  const dir = [c.direccion, c.cp, c.poblacion, c.provincia].filter(Boolean).join(', ');
  cont.innerHTML = `
    <h2>${esc(c.nombre)}</h2>
    <div class="t-small" style="margin-top:4px;">${esc([c.nombre_comercial, c.poblacion].filter(Boolean).join(' · '))} · Cód. ${esc(c.codigo)}</div>
    ${FICHA.otros_codigos.length ? `<div class="aviso info" style="margin-top:10px;">Mismo cliente con otros códigos de Pirineos: ${FICHA.otros_codigos.map(o => `<b>${esc(o.codigo)}</b>${o.nombre_comercial ? ' (' + esc(o.nombre_comercial) + ')' : ''}`).join(', ')}. Compras, visitas y precios dados se suman.</div>` : ''}
    <div class="row wrap" style="gap:6px; margin-top:12px;">
      ${tel ? `<a class="btn btn-ghost btn-sm" href="tel:${esc(tel.replace(/\s/g,''))}">&#9742; Llamar</a>` : ''}
      ${c.email ? `<a class="btn btn-ghost btn-sm" href="mailto:${esc(c.email)}">&#9993; Email</a>` : ''}
      ${dir ? `<a class="btn btn-ghost btn-sm" target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(dir)}">&#9906; Mapa</a>` : ''}
    </div>
    <div class="acciones" style="margin-top:12px;">
      <button class="btn btn-primary grande" onclick="nuevaActividad('VISITA', clienteFicha())">&#43;&nbsp; Nueva visita</button>
      <button class="btn btn-ghost" onclick="nuevaActividad('LLAMADA', clienteFicha())">Llamada</button>
      <button class="btn btn-ghost" onclick="preciosDeFicha()">Precios cliente</button>
      <button class="btn btn-ghost" onclick="nuevoPedido(clienteFicha())">&#128230;&nbsp; Hacer pedido</button>
      <button class="btn btn-ghost" onclick="nuevaIncidencia()">&#9888;&nbsp; Incidencia</button>
      <button class="btn btn-ghost" onclick="programarVisita(clienteFicha())">&#128197;&nbsp; Programar visita</button>
      <button class="btn btn-ghost" onclick="cambiarNoVisitar()">${FICHA.control.no_visitar ? 'Volver a visitar' : '&#8856;&nbsp; No visitar'}</button>
    </div>
    ${htmlAlertasFicha()}
    ${htmlControlFicha()}
    <div class="stats" style="margin-top:14px;">
      <div class="stat"><b>${r.ultima_compra ? fechaCorta(r.ultima_compra) : '—'}</b><span>Últ. compra</span></div>
      <div class="stat"><b>${r.ultima_visita ? fechaCorta(r.ultima_visita) : '—'}</b><span>Últ. visita</span></div>
      <div class="stat"><b>${r.ultimo_contacto ? fechaCorta(r.ultimo_contacto) : '—'}</b><span>Últ. contacto</span></div>
      <div class="stat"><b>${FICHA.compras.length}</b><span>Productos</span></div>
    </div>
    <div class="tabs" id="ficha-tabs">
      <button class="on" onclick="tabFicha('preparar', this)">Preparar visita</button>
      <button onclick="tabFicha('datos', this)">Datos</button>
      <button onclick="tabFicha('actividad', this)">Actividad (${FICHA.actividad.length})</button>
      <button onclick="tabFicha('compras', this)">Compras</button>
      <button onclick="tabFicha('precios_dados', this)">Precios y ofertas (${FICHA.precios_dados.length + FICHA.ofertas.length})</button>
      <button onclick="tabFicha('maquinas', this)">Máquinas (${FICHA.maquinas.filter(m => !m.baja).length})</button>
      <button onclick="tabFicha('pedidos', this)">Pedidos (${FICHA.preparar.pedidos.length})</button>
      <button onclick="tabFicha('sat', this)">SAT (${FICHA.preparar.avisos_sat.length})</button>
      <button onclick="tabFicha('incidencias', this)">Incidencias (${incAbiertas().length})</button>
      <button onclick="tabFicha('especiales', this)">Precios especiales (${FICHA.especiales.filter(e=>e.vigente).length})</button>
    </div>
    <div id="ficha-tab"></div>`;
  tabFicha('preparar');
}

const ESTADO_COMPRA = {activo: ['ok', 'Compra con normalidad'], en_riesgo: ['warn', 'En riesgo'], dormido: ['bad', 'Dormido'], sin_compras: ['', 'Sin compras recientes']};
function badgeEstado(e){ const x = ESTADO_COMPRA[e] || ESTADO_COMPRA.sin_compras; return `<span class="badge ${x[0]}">${x[1]}</span>`; }
// Lista con los primeros n elementos visibles y el resto detrás de «Ver más».
function plegable(htmls, n) {
  if (htmls.length <= n) return htmls.join('');
  return htmls.slice(0, n).join('') + `<div style="display:none">${htmls.slice(n).join('')}</div>
    <button class="btn btn-ghost btn-sm" onclick="this.previousElementSibling.style.display=''; this.remove()">Ver ${htmls.length - n} más</button>`;
}
function seccion(titulo, contenido, n) { return contenido ? `<h3>${titulo}${n != null ? ` <span class="cuenta">${n}</span>` : ''}</h3>${contenido}` : ''; }

function htmlAviso(a) {
  return `<div class="card borde-${a.origen === 'Finalizado' ? 'gris' : 'rojo'}">
    <div class="row between wrap" style="gap:6px;"><span class="t-strong">${esc(a.maquina || a.modelo || 'Máquina sin indicar')}</span>
      <span class="badge ${a.origen === 'Finalizado' ? '' : 'bad'}" style="white-space:normal;">${esc(a.origen)}${a.urgente ? ' · urgente' : ''}${a.parado ? ' · parada' : ''}</span></div>
    <div class="t-small">${a.origen === 'Finalizado' ? 'Realizado ' + fechaCorta(a.fecha_realizacion) : 'Entrada ' + fechaCorta(a.fecha_entrada)}${a.asignado ? ' · ' + esc(a.asignado) : ''}</div>
    <div class="t-txt">${esc(a.descripcion)}${a.solucion ? '\n→ ' + esc(a.solucion) : ''}</div></div>`;
}
function htmlPedido(p) {
  const ll = p.llegada, rc = p.reclamado;
  return `<div class="card ${p.retraso ? 'borde-rojo' : ''}"><div class="row between" style="align-items:flex-start;"><span class="t-strong">${esc(p.descripcion)}</span><span class="t-small" style="white-space:nowrap;">${eur(p.importe)}</span></div>
    <div class="t-small">Pedido ${esc(p.pedido)} del ${fechaCorta(p.fecha)} · ${Number(p.cantidad).toLocaleString('es-ES')} uds.
    ${p.entrega ? ' · <b style="color:#fff">entrega ' + fechaCorta(p.entrega) + '</b>' : ''}${p.urgente ? ' <span class="badge bad">Urgente</span>' : ''}
    ${p.retraso ? ` <span class="badge bad">Retrasado ${p.retraso} día${p.retraso === 1 ? '' : 's'}</span>` : ''}</div>
    ${ll ? `<div class="t-small" style="margin-top:3px;">Proveedor${ll.proveedor ? ' ' + esc(ll.proveedor) : ''}: ${ll.prevista ? (ll.retrasada ? `<b style="color:#fca5a5">debía llegar el ${fechaCorta(ll.prevista)}</b>` : 'llega el ' + fechaCorta(ll.prevista)) : 'pedido, sin fecha'}</div>` : ''}
    ${rc ? `<div class="t-small" style="margin-top:3px; color:#86efac;">Reclamado por la oficina el ${fechaCorta(rc.fecha)}${rc.veces > 1 ? ` (${rc.veces} veces)` : ''}</div>`
         : p.retraso ? '<div class="t-small" style="margin-top:3px; color:#fcd34d;">Aún no se ha reclamado</div>' : ''}</div>`;
}
function htmlMaquina(m) {
  const nombre = [m.marca, m.modelo || m.maquina].filter(Boolean).join(' ') || m.equipo;
  return `<div class="card" ${m.baja ? 'style="opacity:.55"' : ''}><div class="row between"><span class="t-strong">${esc(nombre)}</span>${m.baja ? '<span class="badge">Baja</span>' : ''}</div>
    <div class="t-small">${esc([m.equipo, m.maquina !== nombre ? m.maquina : '', m.n_serie ? 'nº ' + m.n_serie : ''].filter(Boolean).join(' · '))}</div>
    <div class="t-small">${m.instalacion ? 'Instalada ' + fechaCorta(m.instalacion) : 'Sin fecha de instalación'}${m.garantia ? ' · garantía hasta ' + fechaCorta(m.garantia) : ''}</div></div>`;
}

function htmlPreparar() {
  const P = FICHA.preparar, pf = P.perfil;
  // Comparativa explicada con fechas: el último año (hasta hoy) frente al año anterior.
  const hoy = new Date(), dia = n => { const d = new Date(hoy); d.setDate(d.getDate() + n); return d.toLocaleDateString('es-ES', {day: 'numeric', month: 'short', year: 'numeric'}); };
  const haceUnAnio = new Date(hoy); haceUnAnio.setFullYear(hoy.getFullYear() - 1);
  const diasAnio = Math.round((hoy - haceUnAnio) / 864e5);
  let frase = '';
  if (pf.prev12 > 0) {
    const pct = Math.round((pf.ult12 - pf.prev12) / pf.prev12 * 100);
    frase = pct === 0 ? 'Compra lo mismo que el año anterior.'
      : `<b style="color:${pct > 0 ? '#86efac' : '#fca5a5'}">Ha comprado un ${Math.abs(pct)} % ${pct > 0 ? 'más' : 'menos'}</b> que el año anterior.`;
  } else if (pf.ult12 > 0) frase = 'El año anterior no compró nada: es un cliente nuevo o recuperado.';
  else frase = 'No ha comprado nada en los dos últimos años.';
  let h = `<div class="card"><div class="row between"><span class="t-strong">Cómo compra</span>${badgeEstado(pf.estado)}</div>
    ${pf.motivo ? `<div class="t-small" style="margin-top:6px;">${esc(pf.motivo)}</div>` : ''}
    <div class="dato"><span>Último año<br><small style="text-transform:none; letter-spacing:0; font-weight:600;">${dia(-diasAnio + 1)} – hoy</small></span><span><b>${eur(pf.ult12)}</b></span></div>
    <div class="dato"><span>Año anterior<br><small style="text-transform:none; letter-spacing:0; font-weight:600;">${dia(-2 * diasAnio + 1)} – ${dia(-diasAnio)}</small></span><span>${eur(pf.prev12)}</span></div>
    <div class="t-small" style="margin-top:8px; color:#fff;">${frase}${pf.intervalo && !pf.motivo ? ` Suele comprar cada ~${pf.intervalo} días.` : ''}</div>
    <div class="t-small" style="margin-top:4px;">Material y consumibles facturados; no cuenta maquinaria ni servicio técnico.</div></div>`;
  const u = P.ultimo_contacto;
  h += seccion('Último contacto', u ? `<div class="card click" onclick="verActividad('${esc(u.ID)}')">${badgeTipo(u)} <span class="t-small">${fechaCorta(u.FECHA)} · ${esc(u.COMERCIAL)}</span>
      ${u.DESCRIPCION || u.TEMAS ? `<div class="t-txt">${esc([u.TEMAS, u.DESCRIPCION].filter(Boolean).join(' — ').slice(0, 260))}</div>` : ''}
      ${u.RESULTADO ? `<div class="t-small" style="margin-top:4px;">Resultado: ${esc(u.RESULTADO)}</div>` : ''}
      ${u.OFERTA_ENTREGADA ? `<div class="t-small" style="margin-top:4px; color:#86efac;">Oferta entregada: ${esc(u.OFERTA_ENTREGADA)}</div>` : ''}
      ${u.PROXIMA_ACCION ? `<div class="t-small">&rarr; ${esc(u.PROXIMA_ACCION)}</div>` : ''}</div>`
    : '<div class="empty" style="padding:8px;">Sin contactos registrados en la app.</div>');
  if (P.seguimientos.length) h += seccion('Seguimientos abiertos', P.seguimientos.map(r => `<div class="card click" onclick="verActividad('${esc(r.ID)}')">
      <span class="badge ${r.FECHA_SEGUIMIENTO < hoyISO() ? 'bad' : 'warn'}">${fechaCorta(r.FECHA_SEGUIMIENTO)}</span> <span class="t-strong">${esc(r.PROXIMA_ACCION || 'Seguimiento')}</span></div>`).join(''), P.seguimientos.length);
  if (P.avisos_sat.length) h += seccion('Avisos del SAT abiertos', '<div class="aviso">Tiene avisos de servicio técnico sin cerrar: conviene saberlo antes de entrar.</div>' + plegable(P.avisos_sat.map(htmlAviso), 3), P.avisos_sat.length);
  if (P.oportunidades_sat.length) h += seccion('Oportunidades de venta', P.oportunidades_sat.map(htmlOportunidad).join(''), P.oportunidades_sat.length);
  const ofs = (FICHA.ofertas || []).filter(o => ABIERTAS_OFERTA.includes(o.estado));
  if (ofs.length) h += seccion('Ofertas abiertas', ofs.map(o => `<div class="card borde-ambar">
      <div class="row between"><span class="t-strong">${esc(o.tipo)} · oferta ${esc(o.numero)}</span><span class="t-small">${fechaCorta(o.fecha)} (hace ${o.dias} días)</span></div>
      ${o.lineas.slice(0, 3).map(l => `<div class="t-small" style="color:#fff;">• ${esc(l.texto)}${l.precio ? ' — ' + eur(l.precio) : ''}</div>`).join('')}
      ${(o.seguimiento || {}).nota ? `<div class="t-small" style="margin-top:4px;">${esc(o.seguimiento.nota)}</div>` : ''}</div>`).join('') +
    `<button class="btn btn-ghost btn-sm" onclick="irSeguimiento('enviadas', 'oferta')">Seguimiento de ofertas</button>`, ofs.length);
  const pdp = (FICHA.precios_dados || []).filter(r => r.estado_precio === 'PENDIENTE' || r.estado_precio === 'ACEPTADO');
  if (pdp.length) h += seccion('Precios dados sin respuesta', pdp.slice(0, 5).map(r => `<div class="card"><span class="t-strong">${esc(r.DESCRIPCION || r.PRODUCTOS)}</span>
      <div class="t-small">${eur(r.IMPORTE)} · ${fechaCorta(r.FECHA)} · ${esc(ESTADOS_PRECIO_TXT[r.estado_precio])} — pregúntale si lo quiere</div></div>`).join(''), pdp.length);
  if (P.pedidos.length) h += seccion(P.pedidos.some(p => p.retraso) ? 'Pedidos pendientes de servir (hay retrasos)' : 'Pedidos pendientes de servir', P.pedidos.slice(0, 5).map(htmlPedido).join('') +
      (P.pedidos.length > 5 ? `<button class="btn btn-ghost btn-sm" onclick="tabFicha('pedidos', document.querySelectorAll('#ficha-tabs button')[5])">Ver los ${P.pedidos.length}</button>` : ''), P.pedidos.length);
  if (P.dejando_de_comprar.length) h += seccion('Está dejando de comprar', plegable(P.dejando_de_comprar.map(d => `<div class="card">
      <div class="row between" style="align-items:flex-start;"><span class="t-strong">${esc(d.descripcion)}</span><span class="badge warn" style="white-space:nowrap;">${d.dias_sin_comprar} días</span></div>
      <div class="t-small">Ref. ${esc(d.referencia)} · lo compraba cada ~${d.cada_dias} días (${d.compras} veces, ~${Number(d.cantidad_habitual).toLocaleString('es-ES')} uds.) · última ${fechaCorta(d.ultima)} a ${eur(d.ultimo_precio)}</div>
      ${d.posible_sustituto ? `<div class="t-small" style="color:#fde68a; margin-top:4px;">Puede que lo haya sustituido por: ${esc(d.posible_sustituto.descripcion)}</div>` : ''}</div>`), 5), P.dejando_de_comprar.length);
  if (P.familias_en_caida.length) h += seccion('Familias en las que compra mucho menos', '<div class="card">' + P.familias_en_caida.map(f =>
      `<div class="dato"><span>${esc(f.familia)}</span><span>${eur(f.ultimos_12_meses)} <span class="t-small">antes ${eur(f.anteriores_12_meses)}</span> <b style="color:#fca5a5">${f.variacion_pct} %</b></span></div>`).join('') + '</div>');
  if (P.sugerencias.length) h += seccion('Podría interesarle', P.sugerencias.map(x => `<div class="card click" onclick="buscarEnPrecios('${esc(x.referencia)}')">
      <div class="t-strong">${esc(x.descripcion)}</div><div class="t-small">Ref. ${esc(x.referencia)} · ${esc(x.familia)}</div>
      <div class="t-small" style="margin-top:4px; color:#bfdbfe;">${esc(x.motivo)}</div></div>`).join('') +
      '<div class="t-small" style="margin:4px 2px 0;">Sugerencias calculadas con las ventas a otros clientes. Toca una para ver su precio.</div>');
  if (P.avisos_maquinas.length) h += seccion('Sus máquinas', plegable(P.avisos_maquinas.map(a => `<div class="card"><span class="badge ${a.tipo === 'garantia' ? 'warn' : ''}">${a.tipo === 'garantia' ? 'Garantía' : 'Renovación'}</span> <span class="t-small" style="color:#fff">${esc(a.texto)}</span></div>`), 4));
  h += `<button class="btn btn-ghost btn-block" style="margin-top:16px;" onclick="abrirAsistente('Prepárame la visita a este cliente: qué temas sacar y qué ofrecerle.')">Pedir a Cayetano un resumen de la visita</button>`;
  return h;
}
function buscarEnPrecios(ref) { precioCliente = clienteFicha(); pintarClientePrecios(); document.getElementById('pre-q').value = ref; irA('precios'); buscarPrecios(); }
// ---- incidencias, avisos del SAT y «no visitar» (arriba de la ficha, para que se vean antes de ir)
const TAB_FICHA = {preparar: 0, datos: 1, actividad: 2, compras: 3, precios_dados: 4, maquinas: 5, pedidos: 6, sat: 7, incidencias: 8, especiales: 9};
function irTabFicha(t) { const b = document.querySelectorAll('#ficha-tabs button')[TAB_FICHA[t]]; tabFicha(t, b); b.scrollIntoView({block: 'nearest', inline: 'center'}); document.getElementById('ficha-tabs').scrollIntoView({behavior: 'smooth'}); }
function incAbiertas() { return (FICHA.incidencias || []).filter(i => i.estado === 'ABIERTA'); }
function nombreTipoInc(t) { return (FICHA && FICHA.tipos_incidencia || TIPOS_INC)[t] || t; }
const TIPOS_INC = {PAGOS: 'Problemas de pago', SAT_NO_RESUELTO: 'SAT no resuelto', SAT_NO_PAGADO: 'SAT no pagado', QUEJA: 'Queja / descontento', OTRA: 'Otra'};
function htmlAlertasFicha() {
  const inc = incAbiertas(), sat = FICHA.preparar.avisos_sat, k = FICHA.control;
  const err = (FICHA.incidencias || []).find(i => i.error);
  return (err ? `<div class="aviso">${esc(err.error)}</div>` : '') +
    inc.map(i => `<div class="alerta roja" onclick="irTabFicha('incidencias')"><span>&#9888;</span><div><b>${esc(nombreTipoInc(i.tipo))}</b>${esc(i.detalle)}
      <div class="t-small" style="color:#fca5a5; margin-top:3px;">${esc(i.creado_por)} · ${fechaCorta(i.creado_en)}${i.origen === 'SAT' ? ' · desde el SAT' : ''}</div></div></div>`).join('') +
    (sat.length ? `<div class="alerta ambar" onclick="irTabFicha('sat')"><span>&#128295;</span><div><b>${sat.length} aviso${sat.length > 1 ? 's' : ''} del SAT abierto${sat.length > 1 ? 's' : ''}</b>
      ${esc(sat.slice(0, 2).map(a => (a.maquina || a.modelo || 'Máquina') + ': ' + (a.descripcion || '').slice(0, 70)).join(' · '))}</div></div>` : '') +
    (() => { const r = FICHA.preparar.pedidos.filter(p => p.retraso); return r.length ? `<div class="alerta roja" onclick="irTabFicha('pedidos')"><span>&#128230;</span><div><b>${r.length} pedido${r.length > 1 ? 's' : ''} retrasado${r.length > 1 ? 's' : ''}</b>
      ${esc(r.slice(0, 2).map(p => `${p.descripcion.slice(0, 40)} (${p.retraso} d${p.reclamado ? ', reclamado' : ''})`).join(' · '))}</div></div>` : ''; })() +
    (k.no_visitar ? `<div class="alerta gris" onclick="cambiarNoVisitar()"><span>&#8856;</span><div><b>No visitar</b>${esc(k.motivo_no_visitar || '')}
      <div class="t-small" style="margin-top:3px;">${esc(k.frecuencia_origen.replace('fijada por', 'Marcado por'))}</div></div></div>` : '');
}
function htmlIncidencias() {
  const lista = FICHA.incidencias.filter(i => !i.error);
  return `<button class="btn btn-primary btn-sm" style="margin-bottom:10px;" onclick="nuevaIncidencia()">+ Apuntar incidencia</button>` +
    (lista.length ? lista.map(i => `<div class="card borde-${i.estado === 'ABIERTA' ? 'rojo' : 'gris'}">
      <div class="row between" style="align-items:flex-start;"><span class="t-strong">${esc(nombreTipoInc(i.tipo))}</span>
        <span class="badge ${i.estado === 'ABIERTA' ? 'bad' : 'ok'}">${i.estado === 'ABIERTA' ? 'Abierta' : 'Resuelta'}</span></div>
      <div class="t-txt">${esc(i.detalle)}</div>
      <div class="t-small" style="margin-top:4px;">${esc(i.creado_por)} · ${fechaCorta(i.creado_en)}${i.origen !== 'Comercial' ? ' · desde ' + (i.origen === 'SAT' ? 'el SAT' : 'la oficina') : ''}${FICHA.otros_codigos.length ? ' · cód. ' + esc(i.codigo) : ''}</div>
      ${i.estado === 'RESUELTA' ? `<div class="t-small" style="margin-top:4px; color:#86efac;">Resuelta por ${esc(i.resuelto_por)} el ${fechaCorta(i.resuelto_en)}${i.resolucion ? ': ' + esc(i.resolucion) : ''}</div>`
        : `<button class="btn btn-ghost btn-sm" style="margin-top:10px;" onclick="resolverIncidencia('${esc(i.id)}')">Marcar resuelta</button>`}</div>`).join('')
    : '<div class="empty">Sin incidencias apuntadas.</div>');
}
async function nuevaIncidencia() {
  const tipos = FICHA.tipos_incidencia || TIPOS_INC;
  const r = await pedirTexto(`Incidencia de ${FICHA.cliente.nombre}\nTipo y explicación (la verán los comerciales, Master y la oficina):`,
    {opciones: Object.values(tipos), valor: tipos.PAGOS, texto: '', placeholder: 'Qué pasa: impago, queja, avería sin resolver...'});
  if (!r) return;
  if (!r.texto) { await appAlert('Explica la incidencia.', {type: 'error'}); return; }
  const tipo = Object.keys(tipos).find(k => tipos[k] === r.opcion) || 'OTRA';
  const ok = await conCarga(() => api('/incidencias', {method: 'POST', body: JSON.stringify({cod_cliente: FICHA.cliente.codigo, cliente: FICHA.cliente.nombre, tipo, detalle: r.texto})}));
  if (ok) { CLIENTES = null; clientesCargando = null; CONTROL = null; cargarFicha(FICHA.cliente.codigo); }
}
async function resolverIncidencia(id) {
  const nota = await pedirTexto('¿Cómo se ha resuelto? (opcional)', {estructurado: true, texto: '', placeholder: 'Ej.: ya ha pagado, el técnico volvió y quedó bien...'});
  if (!nota) return;
  const ok = await conCarga(() => api(`/incidencias/${encodeURIComponent(id)}/resolver`, {method: 'POST', body: JSON.stringify({nota: nota.texto})}));
  if (ok) { CLIENTES = null; clientesCargando = null; CONTROL = null; cargarFicha(FICHA.cliente.codigo); }
}
async function cambiarNoVisitar() {
  const k = FICHA.control;
  if (k.no_visitar) {
    if (!(await appConfirm(`¿Volver a visitar a ${FICHA.cliente.nombre}? Se quita la marca «No visitar» y vuelve la frecuencia automática.`, {okText: 'Volver a visitar'}))) return;
  }
  let motivo = '';
  if (!k.no_visitar) {
    motivo = await pedirTexto(`¿Por qué no hay que visitar a ${FICHA.cliente.nombre}?`, {placeholder: 'Ej.: impagos, ha cerrado, no le interesa, lo lleva otra persona...'});
    if (!motivo) return;
  }
  const ok = await conCarga(() => api('/no_visitar/' + encodeURIComponent(FICHA.cliente.codigo), {method: 'PUT', body: JSON.stringify({no_visitar: !k.no_visitar, motivo})}));
  if (ok) { CLIENTES = null; clientesCargando = null; CONTROL = null; cargarFicha(FICHA.cliente.codigo); }
}

function htmlControlFicha() {
  const k = FICHA.control, color = {toca: 'rojo', demasiado: 'ambar', pronto: 'gris', ok: 'verde', no_visitar: 'gris'}[k.estado];
  return `<div class="card borde-${color}" style="margin-top:14px;">
    <div class="row between"><span class="t-strong">Visitas</span>${{toca: '<span class="badge bad">Toca visitar</span>', demasiado: '<span class="badge warn">Visitado de más</span>', pronto: '<span class="badge">Pronto</span>', ok: '<span class="badge ok">Al día</span>', no_visitar: '<span class="badge">No visitar</span>'}[k.estado]}</div>
    <div class="dato"><span>Frecuencia</span><span>${esc(k.frecuencia)}<br><small class="t-small">${esc(k.frecuencia_origen)}</small></span></div>
    <div class="dato"><span>Última visita</span><span>${k.ultima_visita ? fechaCorta(k.ultima_visita) + ` (hace ${k.dias_sin_visita} días)` : 'Ninguna registrada'}</span></div>
    <div class="dato"><span>Últimos 90 días</span><span>${k.visitas_90d} visita${k.visitas_90d === 1 ? '' : 's'}${k.telefonico ? ` y ${k.llamadas_90d} llamada${k.llamadas_90d === 1 ? '' : 's'}` : ''}</span></div>
    <div class="dato"><span>Telefónico</span><span>${YO.rol === 'master'
      ? `<label style="display:inline-flex; align-items:center; gap:6px; margin:0; text-transform:none; letter-spacing:0;"><input type="checkbox" style="width:auto;" ${k.telefonico ? 'checked' : ''} onchange="cambiarTelefonico(this.checked)"> ${k.telefonico ? 'Sí' : 'No'}</label>`
      : (k.telefonico ? 'Sí' : 'No')}<br><small class="t-small">${k.telefonico ? 'La frecuencia se cumple con visitas o llamadas' : 'La frecuencia se cumple con visitas'}</small></span></div>
    ${k.texto ? `<div class="t-small" style="margin-top:8px; color:#fff;">${esc(k.texto)}</div>` : ''}
    ${YO.rol === 'master' ? `<button class="btn btn-ghost btn-sm" style="margin-top:10px;" onclick="cambiarFrecuencia()">Cambiar frecuencia</button>` : ''}</div>`;
}
async function cambiarTelefonico(si) {
  const ok = await conCarga(() => api('/telefonico/' + encodeURIComponent(FICHA.cliente.codigo), {method: 'PUT', body: JSON.stringify({telefonico: si})}));
  CONTROL = null; cargarFicha(FICHA.cliente.codigo);
}
async function cambiarFrecuencia() {
  const opciones = ['Automática (según lo que compra)', ...FICHA.frecuencias.map(f => f[1])];
  const actual = FICHA.control.fijada ? (FICHA.frecuencias.find(f => f[0] === FICHA.control.frecuencia_dias) || [0, ''])[1] : opciones[0];
  const r = await pedirTexto(`¿Cada cuánto hay que visitar a ${FICHA.cliente.nombre}?`, {opciones, valor: actual, sinTexto: true});
  if (!r) return;
  const elegida = FICHA.frecuencias.find(f => f[1] === r.opcion);
  const ok = await conCarga(() => api('/frecuencia/' + encodeURIComponent(FICHA.cliente.codigo), {method: 'PUT', body: JSON.stringify({dias: elegida ? elegida[0] : null})}));
  if (ok) { CONTROL = null; cargarFicha(FICHA.cliente.codigo); }
}
function clienteFicha(){ const c = FICHA.cliente; return {codigo: c.codigo, nombre: c.nombre, poblacion: c.poblacion}; }
function preciosDeFicha(){ precioCliente = clienteFicha(); pintarClientePrecios(); irA('precios'); }

function tabFicha(tab, boton) {
  if (boton) document.querySelectorAll('#ficha-tabs button').forEach(b => b.classList.toggle('on', b === boton));
  const c = FICHA.cliente, el = document.getElementById('ficha-tab');
  if (tab === 'preparar') {
    el.innerHTML = htmlPreparar();
  } else if (tab === 'maquinas') {
    el.innerHTML = FICHA.maquinas.length ? FICHA.maquinas.slice().sort((a, b) => (a.baja - b.baja) || (b.instalacion || '').localeCompare(a.instalacion || '')).map(htmlMaquina).join('')
      : '<div class="empty">No hay máquinas de este cliente en Pirineos (Máquinas por cliente).</div>';
  } else if (tab === 'pedidos') {
    el.innerHTML = FICHA.preparar.pedidos.length ? FICHA.preparar.pedidos.map(htmlPedido).join('') : '<div class="empty">No tiene pedidos pendientes de servir.</div>';
  } else if (tab === 'sat') {
    const P = FICHA.preparar;
    el.innerHTML = (P.avisos_sat.length ? P.avisos_sat.map(htmlAviso).join('') : '<div class="empty">Sin avisos del SAT abiertos.</div>') +
      (P.partes_recientes.length ? '<h3>Partes de los últimos 4 meses</h3>' + P.partes_recientes.map(htmlAviso).join('') : '');
  } else if (tab === 'datos') {
    const filas = [['Razón social', c.nombre], ['Nombre comercial', c.nombre_comercial], ['NIF', c.nif],
      ['Dirección', [c.direccion, c.cp, c.poblacion, c.provincia].filter(Boolean).join(', ')],
      ['Teléfono', c.telefono], ['Teléfono 2', c.telefono2], ['Móvil', c.movil], ['Email', c.email],
      ['Grupo', c.grupo], ['Actividad', c.actividad], ['Comercial', c.comercial], ['Forma de pago', [c.forma_pago, c.vencimiento].filter(Boolean).join(' · ')]];
    el.innerHTML = '<div class="card">' + filas.filter(f => f[1]).map(f => `<div class="dato"><span>${f[0]}</span><span>${
      f[0].startsWith('Tel') || f[0] === 'Móvil' ? `<a href="tel:${esc(String(f[1]).replace(/\s/g,''))}">${esc(f[1])}</a>` : f[0] === 'Email' ? `<a href="mailto:${esc(f[1])}">${esc(f[1])}</a>` : esc(f[1])}</span></div>`).join('') + '</div>';
  } else if (tab === 'precios_dados') {
    el.innerHTML = `<button class="btn btn-ghost btn-sm" style="margin-bottom:10px;" onclick="preciosDeFicha()">+ Apuntar un precio dado (en Precios)</button>` +
      htmlFiltrosSeg('fseg') + '<div id="fseg-lista"><div class="empty">Cargando...</div></div>';
    cargarSegFicha();
  } else if (tab === 'actividad') {
    el.innerHTML = FICHA.actividad.length ? FICHA.actividad.map(itemActividad).join('')
      : `<div class="empty">Sin actividad registrada en la app${YO.permisos.ver_todos ? '' : ' por ti'} con este cliente.</div>`;
  } else if (tab === 'compras') {
    const p = FICHA.periodo_ventas;
    el.innerHTML = `<div class="aviso info">Histórico de ventas de ${esc(p.leidos.map(n => n.replace('MovimientosVenta','').replace('.xlsx','')).join(', ') || '—')}.
      ${p.faltan.length ? 'Faltan: ' + esc(p.faltan.join(', ')) + '. ' : ''}El precio facturado es <b>histórico</b>; el punto de color es el precio que se puede ofrecer hoy.</div>
      <div class="buscador"><svg viewBox="0 0 24 24" fill="none" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
      <input type="search" id="compras-q" placeholder="Buscar producto comprado..." oninput="pintarCompras(this.value)"></div>
      <div class="t-small" style="margin:8px 2px 0;">Pulsa «Volver a pedir» en los productos que quiera repetir y luego «Tramitar pedido».</div>
      <div id="compras-lista" style="margin-top:10px;"></div>
      <div id="compras-pie" style="display:none; position:sticky; bottom:calc(76px + env(safe-area-inset-bottom)); z-index:20; padding:10px 0; background:linear-gradient(transparent, var(--navy) 35%);"></div>`;
    pintarCompras('');
  } else if (tab === 'incidencias') {
    el.innerHTML = htmlIncidencias();
  } else if (tab === 'especiales') {
    const lista = FICHA.especiales.slice().sort((a,b) => (b.vigente - a.vigente) || (b.desde||'').localeCompare(a.desde||''));
    el.innerHTML = lista.length ? lista.map(e => `<div class="card"><div class="row between"><div class="t-strong">${esc(e.descripcion || 'Ref. ' + e.referencia)}</div>
      ${chipPrecio({precio:e.precio, clase:'especial'}, 'peq')}</div>
      <div class="t-small">Ref. ${esc(e.referencia)}${FICHA.otros_codigos.length ? ' · cód. ' + esc(e.codigo) : ''} · ${e.desde ? 'desde ' + fechaCorta(e.desde) : ''} ${e.hasta ? 'hasta ' + fechaCorta(e.hasta) : ''}
      ${e.vigente ? '<span class="badge ok">Vigente</span>' : '<span class="badge">Caducado</span>'}</div></div>`).join('')
      : '<div class="empty">Este cliente no tiene precios especiales en Pirineos.</div>';
  }
}
// Compras de la ficha: tocar la tarjeta enseña la evolución del precio; «Volver a pedir» la marca para el pedido.
// Con una o varias marcadas sale abajo «Tramitar pedido», que prepara el pedido para revisarlo y enviarlo.
const SEL_COMPRAS = new Map();
const claveCompra = p => p.referencia || p.descripcion;
function pintarCompras(q) {
  const palabras = norm(q).split(/\s+/).filter(Boolean);
  const lista = FICHA.compras.filter(p => palabras.every(w => norm(p.referencia + ' ' + p.descripcion + ' ' + p.familia).includes(w)));
  window._comprasVista = lista;
  document.getElementById('compras-lista').innerHTML = lista.length ? lista.slice(0, 80).map((p, i) => {
    const sel = SEL_COMPRAS.has(claveCompra(p));
    return `
    <div class="card click" style="${sel ? 'border-color:var(--accent); box-shadow:0 0 0 1px var(--accent) inset;' : ''}" onclick="this.querySelector('.evolucion').classList.toggle('show')">
      <div class="row between" style="align-items:flex-start;"><div class="t-strong">${esc(p.descripcion)}</div>${chipPrecio(p.precio_actual, 'peq')}</div>
      <div class="t-small">Ref. ${esc(p.referencia)} · ${esc(p.familia)}</div>
      <div class="t-small">Última compra <b>${fechaCorta(p.ultima_fecha)}</b> · facturado ${eur(p.ultimo_precio)}${p.ultimo_dto ? ' (dto ' + p.ultimo_dto + ' %)' : ''} · ${p.veces} ${p.veces === 1 ? 'vez' : 'veces'} · ${Number(p.cantidad_total.toFixed(2)).toLocaleString('es-ES')} uds.</div>
      <div class="evolucion">${p.precios.map(x => `<div class="hist">${fechaCorta(x.fecha)} · ${eur(x.precio)}${x.dto ? ' · dto ' + x.dto + ' %' : ''}</div>`).join('')}</div>
      <button class="btn ${sel ? 'btn-primary' : 'btn-ghost'} btn-sm" style="margin-top:8px;" onclick="event.stopPropagation(); marcarCompra(${i})">${sel ? '&#10003; Seleccionado para pedir' : '&#8635; Volver a pedir'}</button>
    </div>`; }).join('') : '<div class="empty">Sin compras en el periodo disponible.</div>';
  pintarBarraCompras();
}
function marcarCompra(i) {
  const p = (window._comprasVista || [])[i]; if (!p) return;
  const k = claveCompra(p);
  if (SEL_COMPRAS.has(k)) SEL_COMPRAS.delete(k); else SEL_COMPRAS.set(k, p);
  pintarCompras(document.getElementById('compras-q')?.value || '');
}
function pintarBarraCompras() {
  const el = document.getElementById('compras-pie'); if (!el) return;
  const n = SEL_COMPRAS.size;
  el.style.display = n ? '' : 'none';
  el.innerHTML = n ? `<div style="display:grid; grid-template-columns:1fr 2fr; gap:8px;">
      <button class="btn btn-ghost" onclick="SEL_COMPRAS.clear(); pintarCompras(document.getElementById('compras-q')?.value || '')">Quitar (${n})</button>
      <button class="btn btn-primary" onclick="tramitarPedidoFicha()">Tramitar pedido (${n})</button></div>` : '';
}
async function tramitarPedidoFicha() {
  const sel = [...SEL_COMPRAS.values()]; if (!sel.length) return;
  const c = FICHA.cliente, cliente = {codigo: c.codigo, nombre: c.nombre, poblacion: c.poblacion || ''};
  if (PED && PED.lineas.length && PED.cliente && PED.cliente.codigo !== c.codigo &&
      !(await appConfirm(`Tienes un pedido a medias de ${PED.cliente.nombre} (${PED.lineas.length} líneas). ¿Sustituirlo por este?`, {okText: 'Sustituir'}))) return;
  const mismo = PED && PED.cliente && PED.cliente.codigo === c.codigo && PED.lineas.length;
  if (!mismo) PED = pedidoVacio(cliente);
  const maquina = sel.every(p => /MAQUIN/i.test(p.familia || ''));
  if (!PED.tipo) PED.tipo = maquina ? 'Maquinaria' : 'Consumibles';
  sel.forEach(p => {
    const ya = PED.lineas.find(l => (l.referencia || l.descripcion) === claveCompra(p));
    if (!ya) PED.lineas.push({referencia: p.referencia, descripcion: p.descripcion, cantidad: p.ultima_cantidad > 0 ? p.ultima_cantidad : 1, nota: '', foto: ''});
  });
  PED.origen = 'ficha';
  SEL_COMPRAS.clear();
  PED_PESTANA = 'nuevo';
  irA('pedidos');
}

// ===================================================================== precios
let precioCliente = null, temporizadorPrecios = null, incluirSinStockPrecios = false;
function alternarStockPrecios() {
  incluirSinStockPrecios = !incluirSinStockPrecios;
  document.getElementById('pre-stock-toggle').textContent = incluirSinStockPrecios ? 'Ver solo con stock' : 'Ver también sin stock';
  buscarPrecios();
}
function elegirClientePrecios() {
  if (precioCliente) { precioCliente = null; pintarClientePrecios(); buscarPrecios(); return; }
  elegirCliente(c => { precioCliente = c; pintarClientePrecios(); buscarPrecios(); }, false);
}
function pintarClientePrecios() {
  const el = document.getElementById('pre-cliente');
  el.textContent = precioCliente ? precioCliente.nombre : 'Sin cliente';
  el.className = precioCliente ? '' : 'vacio';
  document.getElementById('pre-quitar').textContent = precioCliente ? '✕ quitar' : 'elegir';
}
function buscarPreciosPronto(){ clearTimeout(temporizadorPrecios); temporizadorPrecios = setTimeout(buscarPrecios, 300); }
async function buscarPrecios() {
  const q = document.getElementById('pre-q').value.trim();
  const cont = document.getElementById('pre-lista');
  if (!q) { ULTIMOS_ARTICULOS = []; ULTIMOS_VINILOS = []; cont.innerHTML = '<div class="empty">Escribe para buscar un artículo.</div>'; return; }
  cont.innerHTML = '<div class="empty">Buscando...</div>';
  let d;
  try { d = await api(`/articulos?q=${encodeURIComponent(q)}${precioCliente && precioCliente.codigo ? '&cliente=' + encodeURIComponent(precioCliente.codigo) : ''}&incluir_sin_stock=${incluirSinStockPrecios ? 'true' : 'false'}`); }
  catch (e) { cont.innerHTML = `<div class="aviso">${esc(e.message)}</div>`; return; }
  if (q !== document.getElementById('pre-q').value.trim()) return;
  const articulos = d.articulos || [], vinilos = d.tarifas_vinilo || [];
  ULTIMOS_ARTICULOS = articulos; ULTIMOS_VINILOS = vinilos;
  if (!articulos.length && !vinilos.length) { cont.innerHTML = '<div class="empty">No hay resultados con este filtro. Si buscas material sin existencias, pulsa «Ver también sin stock».</div>'; return; }
  cont.innerHTML = articulos.map(a => {
    let interno = '';
    if ('coste' in a) {
      const m = a.margen_aplicable || (a.tarifas[0] && a.margenes[a.tarifas[0].clase]);
      interno = `<details class="interno-det"><summary>&#9662; más datos</summary><div class="interno">INTERNO · Coste último ${eur(a.coste)} · Stock ${a.stock}<br>${a.aplicable ? '' : a.tarifas.map(t => {
        const mm = a.margenes[t.clase]; return `<i style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${colorClase(t.clase)}"></i> ${mm ? `margen ${eur(mm.euros)} (${mm.pct_venta} % s/venta, recargo ${mm.recargo_coste} %)` : 'margen no calculable'}`; }).join('<br>')}
        ${a.margen_aplicable ? `Precio cliente: margen ${eur(a.margen_aplicable.euros)} (${a.margen_aplicable.pct_venta} % s/venta)` : ''}
        <br><span style="opacity:.75">Estimación con el último coste de compra; no es margen neto.</span></div></details>`;
    }
    return `<div class="card">
      <div class="t-strong">${esc(a.descripcion)}</div>
      <div class="t-small">Ref. ${esc(a.referencia)}${a.ref_proveedor ? ' · ' + esc(a.ref_proveedor) : ''} · ${esc([a.familia, a.marca].filter(Boolean).join(' · '))}
        ${a.hay_stock ? '<span class="badge ok">Stock</span>' : '<span class="badge">Sin stock</span>'}</div>${htmlSinonimo(a)}${htmlStock(a)}
      ${a.aplicable ? `<div class="t-small" style="margin-top:10px;">Precio para ${esc(precioCliente.nombre)}:</div>
        <div style="margin-top:4px;">${chipPrecio(a.aplicable, 'grande')}${a.aplicable.hasta ? `<span class="t-small"> &nbsp;precio especial hasta ${fechaCorta(a.aplicable.hasta)}</span>` : ''}</div>` : ''}
      ${a.aplicable ? '' : `<div class="row wrap" style="gap:6px; margin-top:10px;">${a.tarifas.length ? a.tarifas.map(t => chipPrecio(t, 'peq')).join('') : '<span class="t-small">Sin precio de tarifa</span>'}</div>`}
      ${precioCliente && precioCliente.codigo ? `<button class="btn btn-ghost btn-sm" style="margin-top:10px;" onclick='apuntarPrecio(${JSON.stringify({ref: a.referencia, desc: a.descripcion, precio: a.aplicable ? a.aplicable.precio : ''}).replace(/'/g, "&#39;")})'>Apuntar precio dado</button>` : ''}
      ${interno}</div>`;
  }).join('') + (vinilos.length ? `<h3 style="margin:18px 0 8px;">Vinilo de corte · precios de venta</h3><div class="t-small" style="margin-bottom:8px;">Tarifa por zona. IVA y portes no incluidos; precios tomados del Excel de tarifas.</div>` + vinilos.map(v => `
    <div class="card"><div class="t-strong">${esc(v.marca)} ${esc(v.referencia)} · ${esc(v.acabado)}</div>
      <div class="t-small">Ancho de bobina: ${Number(v.ancho_m || 0).toLocaleString('es-ES')} m · Precio por m², bobina completa de ${Number(v.bobina_m || 50).toLocaleString('es-ES')} m y metro lineal suelto</div>
      <div class="grid2" style="margin-top:8px;">
        <div class="card" style="margin:0;padding:9px;"><div class="t-strong">Zaragoza y alrededores</div><div class="t-small">${eur(v.zaragoza.m2)}/m² · Bobina: ${eur(v.zaragoza.bobina)} · Metro: ${eur(v.zaragoza.metro_lineal)}</div></div>
        <div class="card" style="margin:0;padding:9px;"><div class="t-strong">Fuera de Zaragoza</div><div class="t-small">${eur(v.fuera_zaragoza.m2)}/m² · Bobina: ${eur(v.fuera_zaragoza.bobina)} · Metro: ${eur(v.fuera_zaragoza.metro_lineal)}</div></div>
      </div>
    </div>`).join('') : '');
}
// Stock, lo comprometido con pedidos de clientes y lo que llega de proveedores (pedidos pendientes a proveedor).
function htmlStock(a, corto = false) {
  if (a.stock_uds == null) return '';
  const n = x => Number(x || 0).toLocaleString('es-ES', {maximumFractionDigits: 2});
  const libre = (a.stock_uds || 0) - (a.comprometido || 0);
  const lleg = (a.llegadas || []).map(l => `${n(l.cantidad)} ${l.prevista ? (l.retrasada ? `<b style="color:#fca5a5">debían llegar el ${fechaCorta(l.prevista)}</b>` : 'llegan el ' + fechaCorta(l.prevista)) : 'pedidas, sin fecha'}`);
  const partes = [`Stock <b style="color:#fff">${n(a.stock_uds)}</b>`];
  if (a.comprometido) partes.push(`${n(a.comprometido)} comprometidas con pedidos (${libre >= 0 ? 'libres ' + n(libre) : '<span style="color:#fca5a5">faltan ' + n(-libre) + '</span>'})`);
  if (lleg.length) partes.push(corto ? lleg[0] : 'en camino: ' + lleg.join(' · '));
  else if (libre <= 0) partes.push('<span style="color:#fcd34d">no hay pedido a proveedor</span>');
  return `<div class="t-small" style="margin-top:6px;">${partes.join(' · ')}</div>`;
}
const htmlSinonimo = a => a.sinonimo ? `<div class="t-small" style="margin-top:2px; color:#bfe0f7;">Por el diccionario: «${esc(a.sinonimo)}»</div>` : '';

// Seguimiento de precios: el comercial apunta el precio que le ha dado al cliente.
async function apuntarPrecio(a) {
  const r = await pedirTexto(`Precio dado a ${precioCliente.nombre}\n${a.desc} (ref. ${a.ref})`,
    {numero: true, valorNumero: a.precio ? String(Math.round(a.precio * 100) / 100).replace('.', ',') : '', texto: '', placeholder: 'Nota (opcional): cantidad, condiciones...'});
  if (!r) return;
  const precio = parseFloat(String(r.numero).replace(/\./g, '').replace(',', '.'));
  if (!(precio > 0)) { await appAlert('Escribe un precio válido.', {type: 'error'}); return; }
  const enviar = confirmar => api('/precios_dados', {method: 'POST', body: JSON.stringify({cod_cliente: precioCliente.codigo, cliente: precioCliente.nombre,
    referencia: a.ref, descripcion: a.desc, precio, nota: r.texto, confirmar_precio_bajo: confirmar})});
  let ok;
  showLoading();
  try { ok = await enviar(false); }
  catch (e) {
    hideLoading();
    if (!(e.status === 409 && e.message.startsWith('PRECIO_BAJO|'))) { if (e.message !== '401') await appAlert(e.message, {type: 'error'}); return; }
    // Por debajo del margen mínimo: se avisa (sin enseñar el coste) y se pide confirmación.
    if (!await appConfirm(e.message.slice(12), {okText: 'Apuntar igualmente'})) return;
    showLoading();
    try { ok = await enviar(true); } catch (e2) { hideLoading(); await appAlert(e2.message, {type: 'error'}); return; }
  }
  hideLoading();
  if (ok) { SEG = null; SEG_FICHA = null; }
  if (ok) await appAlert('Precio apuntado. Lo verás en la ficha del cliente, pestaña «Precios dados».' +
    (ok.precio_bajo ? '\n\nSe ha avisado a la oficina de que está por debajo del margen mínimo.' : '') +
    (ok.correo === false ? '\n\n(No se ha podido enviar el aviso por correo a Lucía y Carolina.)' : ''), {type: 'success'});
}
function pintarLeyenda() {
  document.getElementById('leyenda').innerHTML = '<div class="t-small" style="margin-bottom:8px;">Leyenda interna (no la enseñes al cliente)</div>' +
    Object.entries(YO.colores).map(([k, c]) => `<div class="row" style="margin:5px 0;"><i style="width:12px;height:12px;border-radius:50%;background:${c.color};display:inline-block"></i><span class="t-small" style="color:#fff">${esc(c.nombre)} = ${esc(c.etiqueta)}</span></div>`).join('') +
    '<div class="t-small" style="margin-top:8px;">Con un cliente elegido solo se ve su precio (su precio especial vigente o su tarifa).</div>';
}

// ===================================================================== actividad: tarjetas
function itemActividad(r) {
  const horas = r.HORA_INICIO ? `${r.HORA_INICIO}${r.HORA_FIN ? '–' + r.HORA_FIN : ''}` : '';
  const quien = (YO.permisos.ver_todos ? ` · ${esc(r.COMERCIAL)}` : '') + (r.ANOTADO_POR ? ` · Anotado por ${esc(r.ANOTADO_POR)}` : '') + (r.REGISTRO === 'HISTORICO' ? ' · Histórico' : '');
  const texto = r.TIPO === 'PRECIO' ? `${r.PRODUCTOS} ${r.DESCRIPCION} · ${eur(r.IMPORTE)}` : [r.TEMAS, r.DESCRIPCION, r.OFERTA_ENTREGADA ? `Oferta entregada: ${r.OFERTA_ENTREGADA}` : ''].filter(Boolean).join(' — ');
  return `<div class="card click" onclick="verActividad('${esc(r.ID)}')">
    <div class="row between"><div class="row" style="gap:8px; min-width:0;">${badgeTipo(r)}<span class="t-strong" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(r.CLIENTE)}</span></div>
      <span class="t-small" style="white-space:nowrap;">${fechaCorta(r.FECHA)}</span></div>
    <div class="t-small" style="margin-top:4px;">${horas}${r.DURACION_MIN ? ' · ' + dur(r.DURACION_MIN) : ''}${r.SUBTIPO ? ' · ' + esc(r.SUBTIPO) : ''}${r.RESULTADO ? ' · ' + esc(r.RESULTADO) : ''}${quien}</div>
    ${texto ? `<div class="t-txt">${esc(texto.length > 180 ? texto.slice(0,180) + '…' : texto)}</div>` : ''}
    ${r.PROXIMA_ACCION ? `<div class="t-small" style="margin-top:6px;">&rarr; ${esc(r.PROXIMA_ACCION)}${r.FECHA_SEGUIMIENTO ? ' (' + fechaCorta(r.FECHA_SEGUIMIENTO) + ')' : ''}</div>` : ''}
  </div>`;
}

function resumenJornada(regs) {
  const val = regs.filter(r => r.ESTADO === 'REGISTRADA');
  const v = val.filter(r => r.TIPO === 'VISITA').length, l = val.filter(r => r.TIPO === 'LLAMADA').length;
  return `<div class="stat"><b>${v}</b><span>Visitas</span></div><div class="stat"><b>${l}</b><span>Llamadas</span></div>`;
}

// ===================================================================== HOY
function filtroComercial(id){ const el = document.getElementById(id); return el && YO.permisos.ver_todos ? el.value : ''; }

let HOY_DATOS = null, AGENDA_REGS = [], ULTIMOS_ARTICULOS = [], ULTIMOS_VINILOS = [];
async function cargarHoy() {
  if (!YO) return;
  const hoy = YO.hoy = hoyISO();
  document.getElementById('hoy-fecha').textContent = fechaLarga(hoy);
  const com = filtroComercial('hoy-comercial');
  let act, pend;
  try {
    [act, pend] = await Promise.all([
      api(`/actividad?desde=${hoy}&hasta=${hoy}${com ? '&comercial=' + encodeURIComponent(com) : ''}`),
      api(`/actividad/pendientes${com ? '?comercial=' + encodeURIComponent(com) : ''}`),
    ]);
  } catch (e) { document.getElementById('hoy-lista').innerHTML = `<div class="aviso">${esc(e.message)}</div>`; return; }
  pintarProgramadasHoy(pend.programadas || [], hoy);
  cargarSeguimientoHoy(com);
  const st = pend.sin_terminar;
  document.getElementById('hoy-sin-terminar').innerHTML = st.length ? seccion('Visitas sin terminar', '<div class="t-small" style="margin:-4px 2px 8px;">Complétalas y pulsa «Visita finalizada».</div>' +
    st.map(r => `<div class="card click borde-ambar" onclick="abrirVisita('${esc(r.ID)}')">
      <div class="row between"><span class="t-strong">${esc(r.CLIENTE)}</span><span class="t-small">${fechaCorta(r.FECHA)}</span></div>
      <div class="t-small">${r.HORA_INICIO ? 'Entrada ' + esc(r.HORA_INICIO) : 'Sin hora de entrada'}${r.HORA_FIN ? ' · salida ' + esc(r.HORA_FIN) : ' · falta la salida'}${YO.permisos.ver_todos ? ' · ' + esc(r.COMERCIAL) : ''}</div>
      <div class="t-small" style="color:var(--accent); margin-top:4px;">Completar &rsaquo;</div></div>`).join(''), st.length) : '';
  const hoyRegs = act.registros.filter(r => r.FECHA === hoy && r.TIPO !== 'PRECIO');
  document.getElementById('hoy-stats').innerHTML = resumenJornada(hoyRegs);
  document.getElementById('hoy-lista').innerHTML = hoyRegs.filter(r => r.ESTADO === 'REGISTRADA').map(itemActividad).join('') || '<div class="empty">Todavía no hay visitas cerradas hoy.</div>';
  const seg = pend.seguimientos.filter(r => r.FECHA_SEGUIMIENTO <= isoDe(new Date(Date.now() + 7*864e5)));
  HOY_DATOS = {sin_terminar: st, hoy: hoyRegs, seguimientos: seg};
  document.getElementById('hoy-seguimientos').innerHTML = seg.map(r => {
    const vencido = r.FECHA_SEGUIMIENTO < hoy;
    return `<div class="card"><div class="row between"><span class="t-strong">${esc(r.CLIENTE)}</span>
      <span class="badge ${vencido ? 'bad' : r.FECHA_SEGUIMIENTO === hoy ? 'warn' : ''}">${vencido ? 'Vencido ' : ''}${fechaCorta(r.FECHA_SEGUIMIENTO)}</span></div>
      <div class="t-txt">${esc(r.PROXIMA_ACCION || 'Seguimiento')}</div>
      <div class="t-small" style="margin-top:4px;">De ${r.TIPO.toLowerCase()} del ${fechaCorta(r.FECHA)}${YO.permisos.ver_todos ? ' · ' + esc(r.COMERCIAL) : ''}</div>
      <div class="row" style="gap:8px; margin-top:10px;">
        <button class="btn btn-ghost btn-sm" onclick="verActividad('${esc(r.ID)}')">Ver</button>
        ${puedeEditar(r) ? `<button class="btn btn-ghost btn-sm" onclick="nuevaActividad('LLAMADA', {codigo:'${esc(r.COD_CLIENTE)}', nombre:${esc(JSON.stringify(r.CLIENTE))}, poblacion:''})">Registrar llamada</button>
        <button class="btn btn-primary btn-sm" onclick="marcarSeguimiento('${esc(r.ID)}')">Hecho</button>` : ''}
      </div></div>`;
  }).join('') || '<div class="empty">Nada pendiente en los próximos 7 días.</div>';
  cargarControlHoy(com);
  cargarRecuperarHoy(com);
}

async function cargarControlHoy(com) {
  const el = document.getElementById('hoy-control');
  try {
    const d = await api('/control' + (com ? '?comercial=' + encodeURIComponent(com) : ''));
    const toca = d.clientes.filter(c => c.estado === 'toca'), demas = d.clientes.filter(c => c.estado === 'demasiado'), pronto = d.clientes.filter(c => c.estado === 'pronto');
    el.innerHTML = (toca.length || demas.length || pronto.length) ? `<div class="card click borde-rojo" style="margin-top:14px;" onclick="filtroClientes='toca'; irA('clientes')">
      <div class="row between"><span class="t-strong">Control de visitas</span><span class="t-small">ver &rsaquo;</span></div>
      <div class="t-small">${toca.length} toca visitar · ${pronto.length} pronto · ${demas.length} visitados de más</div>
      ${toca.slice(0, 3).map(c => `<div class="t-small" style="color:#fca5a5">• ${esc(c.nombre)} — ${esc(c.texto)}</div>`).join('')}</div>` : '';
  } catch (e) { el.innerHTML = ''; }
}

// ---- oportunidades de venta (las marcan los técnicos en el parte del SAT)
function htmlOportunidad(o, tag = '') {
  const cerrada = ['GANADA', 'PERDIDA', 'DESCARTADA'].includes(o.estado);
  return `<div class="card borde-${cerrada ? 'gris' : 'verde'}">${tag}
    <div class="row between" style="align-items:flex-start;"><span class="t-strong">${esc(o.detalle || 'Posible venta (el técnico no indicó qué)')}</span>
      <span class="badge ${o.estado === 'NUEVA' ? 'ok' : o.estado === 'GANADA' ? 'ok' : cerrada ? '' : 'warn'}">${esc(o.estado)}</span></div>
    <div class="t-small">${o.codigo ? `<a style="color:var(--accent)" onclick="abrirFicha('${esc(o.codigo)}')">${esc(o.cliente_nombre)}</a>` : esc(o.cliente_nombre)}${o.poblacion ? ' · ' + esc(o.poblacion) : ''}</div>
    <div class="t-small">Lo detectó ${esc(o.tecnico || 'el técnico')} el ${fechaCorta(o.fecha)}${o.maquina ? ' en ' + esc(o.maquina) : ''}${YO.permisos.ver_todos && o.comercial ? ' · comercial: ' + esc(o.comercial) : ''}</div>
    ${o.averia ? `<div class="t-txt" style="color:var(--muted)">Avería: ${esc(o.averia.slice(0, 160))}</div>` : ''}
    ${o.nota ? `<div class="t-small" style="margin-top:4px;">Nota: ${esc(o.nota)} <span style="opacity:.7">(${esc(o.actualizado_por)}, ${esc(o.actualizado)})</span></div>` : ''}
    <div class="row wrap" style="gap:6px; margin-top:10px;">
      <button class="btn btn-ghost btn-sm" onclick="gestionarOportunidad('${esc(o.id)}')">Actualizar estado</button>
      ${o.codigo ? `<button class="btn btn-ghost btn-sm" onclick="nuevaActividad('LLAMADA', {codigo:'${esc(o.codigo)}', nombre:${esc(JSON.stringify(o.cliente_nombre))}, poblacion:${esc(JSON.stringify(o.poblacion))}})">Registrar llamada</button>` : ''}
    </div></div>`;
}
async function gestionarOportunidad(id) {
  const o = (FICHA && FICHA.preparar.oportunidades_sat.find(x => x.id === id)) || (SEG && (SEG.oportunidades || []).find(x => x.id === id));
  if (!o) return;
  const estados = ['NUEVA', 'CONTACTADO', 'OFERTA ENVIADA', 'GANADA', 'PERDIDA', 'DESCARTADA'];
  const r = await pedirTexto(`Oportunidad: ${o.detalle}\nEstado y nota:`, {opciones: estados, valor: o.estado, texto: o.nota});
  if (!r) return;
  const ok = await conCarga(() => api('/oportunidades_sat/' + encodeURIComponent(id), {method:'POST', body: JSON.stringify({estado: r.opcion, nota: r.texto})}));
  if (ok) { SEG = null; SEG_FICHA = null; mostrarVista(); }
}

// ---- clientes a recuperar (aviso en Hoy)
async function cargarRecuperarHoy(com) {
  const el = document.getElementById('hoy-recuperar');
  try {
    const d = await api('/recuperar' + (com ? '?comercial=' + encodeURIComponent(com) : ''));
    const dorm = d.clientes.filter(c => c.estado === 'dormido').length, riesgo = d.clientes.filter(c => c.estado === 'en_riesgo').length;
    el.innerHTML = d.clientes.length ? `<div class="card click borde-ambar" style="margin-top:14px;" onclick="verRecuperar()">
      <div class="row between"><span class="t-strong">Clientes a recuperar</span><span class="t-small">ver &rsaquo;</span></div>
      <div class="t-small">${dorm} dormidos · ${riesgo} en riesgo${YO.permisos.ver_todos && !com ? ' (todas las carteras)' : ' en tu cartera'}. El que más compraba: ${esc(d.clientes[0].nombre)}.</div></div>` : '';
  } catch (e) { el.innerHTML = ''; }
}
function verRecuperar() { filtroClientes = 'recuperar'; irA('clientes'); }

function puedeEditar(r){ return YO.permisos.editar_otros || r.COMERCIAL === YO.nombre; }

async function marcarSeguimiento(id) {
  const d = await conCarga(() => api(`/actividad/${encodeURIComponent(id)}/seguimiento_hecho`, {method:'POST'}));
  if (d) cargarHoy();
}

// ===================================================================== formulario
let FORM = null; // {modo:'nuevo'|'editar', id, tipo, cliente:{codigo,nombre,poblacion}, registro}

function nuevaActividad(tipo, cliente) {
  FORM = {modo:'nuevo', tipo, cliente: cliente || null, registro: {FECHA: hoyISO(), HORA_INICIO: '', HORA_FIN: ''}};
  abrirFormulario();
}
function completarVisita(r) {
  FORM = {modo:'editar', id: r.ID, tipo: r.TIPO, cliente: {codigo: r.COD_CLIENTE, nombre: r.CLIENTE, poblacion: r.POBLACION}, registro: r};
  abrirFormulario();
}
async function abrirVisita(id) {
  const d = await conCarga(() => api('/actividad/' + encodeURIComponent(id)));
  if (d) completarVisita(d.registro);
}
function editarActividad(r) { cerrarHoja('sh-detalle'); completarVisita(r); }

function opcionesSelect(lista, valor, vacio = '— Elegir —') {
  return `<option value="">${vacio}</option>` + lista.map(o => `<option ${o === valor ? 'selected' : ''}>${esc(o)}</option>`).join('') +
    (valor && !lista.includes(valor) ? `<option selected>${esc(valor)}</option>` : '');
}
function horaActual() { const a = new Date(); return String(a.getHours()).padStart(2,'0') + ':' + String(a.getMinutes()).padStart(2,'0'); }
function ponerAhora(id) { document.getElementById(id).value = horaActual(); verDuracion(); }
// Campos que hacen falta para cerrar una visita (los marca con * en el formulario).
function obligatorio(campo) { return (YO.para_cerrar || []).includes(campo) ? ' <span style="color:#fca5a5">*</span>' : ''; }

function abrirFormulario() {
  const r = FORM.registro, t = FORM.tipo, O = YO.opciones;
  const cerrada = r.ESTADO === 'REGISTRADA';
  document.getElementById('f-titulo').textContent = t === 'VISITA'
    ? (FORM.modo === 'nuevo' ? 'Nueva visita' : cerrada ? 'Editar visita' : 'Completar visita')
    : (FORM.modo === 'nuevo' ? 'Nueva llamada' : 'Editar llamada');
  if (r.ESTADO === 'PROGRAMADA') document.getElementById('f-titulo').textContent = (r.SUBTIPO || 'Visita') + ' programada: rellénala';
  const segTipo = FORM.modo === 'nuevo' ? `<div class="seg" style="margin-top:10px;">${['VISITA','LLAMADA'].map(x =>
    `<button class="${x === t ? 'on' : ''}" onclick="cambiarTipo('${x}')">${{VISITA:'Visita', LLAMADA:'Llamada'}[x]}</button>`).join('')}</div>` : '';
  const ayuda = (r.MOTIVO ? `<div class="aviso info">Objetivo previsto: ${esc(r.MOTIVO)}</div>` : '') + (t === 'VISITA' && !cerrada
    ? '<div class="aviso info">Si aún no ha terminado (por ejemplo, al entrar, con la hora de entrada), pulsa «Visita sin terminar» y complétala después. Cuando esté todo, pulsa «Visita finalizada». Los campos con <span style="color:#fca5a5">*</span> son necesarios para cerrarla.</div>' : '');
  FORM.historico = YO.rol === 'master' && (FORM.historico || r.REGISTRO === 'HISTORICO');
  let html = segTipo + ayuda + `
    <label>Cliente${obligatorio('CLIENTE')}</label>
    <div class="campo-cliente" onclick="cambiarClienteForm()"><span id="f-cliente" class="${FORM.cliente ? '' : 'vacio'}">${FORM.cliente ? esc(FORM.cliente.nombre) : 'Elegir cliente...'}</span><span class="t-small">cambiar</span></div>
    <label>Fecha${obligatorio('FECHA')}</label><input type="date" id="f-FECHA" value="${esc(r.FECHA)}" max="${hoyISO()}">
    <div class="grid2">
      <div><label>${t === 'VISITA' ? 'Hora de entrada' : 'Hora inicio'}${obligatorio('HORA_INICIO')}</label><input type="time" id="f-HORA_INICIO" value="${esc(r.HORA_INICIO)}" oninput="verDuracion()"></div>
      <div><label>${t === 'VISITA' ? 'Hora de salida' : 'Hora fin'}${obligatorio('HORA_FIN')}</label><input type="time" id="f-HORA_FIN" value="${esc(r.HORA_FIN)}" oninput="verDuracion()"></div>
    </div>
    ${YO.rol === 'master' && t === 'LLAMADA' ? `<label class="row" style="gap:8px; margin-top:10px;"><input type="checkbox" id="f-HISTORICO" ${FORM.historico ? 'checked' : ''} onchange="FORM.historico=this.checked; abrirFormulario()" style="width:auto;"> Es un registro histórico (no conozco la hora)</label>
      <label>Nombre anotado</label><input id="f-ANOTADO_POR" maxlength="80" value="${esc(r.ANOTADO_POR || 'Lucía')}" placeholder="Nombre de quien realiza el seguimiento">` : ''}
    <div class="duracion" id="f-duracion"></div>
    <label>Qué se ha hablado${obligatorio('DESCRIPCION')}</label><textarea id="f-DESCRIPCION" data-dictado placeholder="Resumen de la conversación">${esc(r.DESCRIPCION)}</textarea>
    <label>Resultado${obligatorio('RESULTADO')}</label><select id="f-RESULTADO">${opcionesSelect(O.resultados, r.RESULTADO)}</select>
    ${htmlOfertaForm(r)}
    <label>Recordar el día… <span style="text-transform:none; letter-spacing:0; font-weight:600;">(se apunta en tu agenda)</span></label>
    <div class="grid2"><select id="f-REC_TIPO">${['Visita', 'Llamada'].map(x => `<option ${(recordatorio(r.PROXIMA_ACCION) || {}).tipo === x ? 'selected' : ''}>${x}</option>`).join('')}</select>
      <input type="date" id="f-REC_FECHA" min="${hoyISO()}" value="${(recordatorio(r.PROXIMA_ACCION) || {}).fecha || ''}"></div>
    <label>Observaciones</label><textarea id="f-OBSERVACIONES" style="min-height:56px;" placeholder="Opcional">${esc(r.OBSERVACIONES)}</textarea>`;
  document.getElementById('f-cuerpo').innerHTML = html;
  document.querySelectorAll('#f-cuerpo textarea[data-dictado]').forEach(x => window.activarDictado && activarDictado(x));
  // Botones: una visita abierta tiene «Visita sin terminar» y «Visita finalizada»; una ya cerrada o una llamada, solo «Guardar».
  document.getElementById('f-pie').innerHTML = t === 'VISITA' && !cerrada
    ? `<button class="btn btn-ghost" id="f-guardar" onclick="guardarFormulario(false)">Visita sin terminar</button><button class="btn btn-primary" id="f-cerrar" onclick="guardarFormulario(true)">Visita finalizada</button>`
    : `<button class="btn btn-ghost" onclick="cerrarFormulario()">Cancelar</button><button class="btn btn-primary" id="f-guardar" onclick="guardarFormulario(false)">Guardar</button>`;
  verDuracion();
  pintarArticuloOferta();
  if (t === 'VISITA') cargarCatalogoOfertas();
  abrirHoja('sh-form');
}

// ---- «¿Presupuesto solicitado?» (Sí / No). Con Sí: línea (maquinaria / consumibles) y qué productos (artículos del
// buscador o nombres escritos a mano), las dos obligatorias; la descripción es opcional. En consumibles se pueden
// poner varios productos; en maquinaria, uno. Se guardan en PRODUCTOS separados por « | ».
const SEP_PRODUCTOS = ' | ';
const productosDe = txt => String(txt || '').split(SEP_PRODUCTOS).map(x => x.trim()).filter(Boolean);
const variosProductos = () => FORM.ofertaLinea !== 'Maquinaria';
// SAT: no es una oferta de la oficina; va por correo a Laura. Se guarda en LINEA_OFERTA como «SAT · <qué>».
const TIPOS_SAT = ['Precio de pieza', 'Aviso técnico', 'Otro'];
const esSat = l => String(l || '').startsWith('SAT');
function htmlOfertaForm(r) {
  FORM.oferta = r.OFERTA || '';
  FORM.ofertaArts = r.OFERTA === 'SI' ? productosDe(r.PRODUCTOS) : [];
  FORM.ofertaLinea = r.OFERTA === 'SI' ? (r.LINEA_OFERTA || '') : '';
  const req = FORM.registro.ESTADO === 'REGISTRADA' && !r.OFERTA ? '' : ' <span style="color:#fca5a5">*</span>';
  const ast = ' <span style="color:#fca5a5">*</span>';
  return `<label>¿Presupuesto solicitado?${req}</label>
    <div class="seg" id="f-oferta-seg">${[['NO', 'No'], ['SI', 'Sí']].map(([v, n]) =>
      `<button type="button" data-v="${v}" class="${FORM.oferta === v ? 'on' : ''}" onclick="marcarOferta('${v}')">${n}</button>`).join('')}</div>
    <div id="f-oferta-det" style="display:${FORM.oferta === 'SI' ? 'block' : 'none'}; margin-top:2px;">
      <label>¿Maquinaria, consumibles o SAT?${ast}</label>
      <div class="seg" id="f-oferta-linea">${[['Maquinaria', 'Maquinaria'], ['Consumibles', 'Consumibles'], ['SAT', 'SAT']].map(([v, n]) =>
        `<button type="button" data-v="${v}" class="${(v === 'SAT' ? esSat(FORM.ofertaLinea) : FORM.ofertaLinea === v) ? 'on' : ''}" onclick="marcarLineaOferta('${v}')">${n}</button>`).join('')}</div>
      <div id="f-oferta-sat" style="display:${esSat(FORM.ofertaLinea) ? 'block' : 'none'};">
        <label>¿Qué necesita del SAT?${ast}</label>
        <div class="seg" id="f-oferta-sat-tipo">${TIPOS_SAT.map(t =>
          `<button type="button" data-v="SAT · ${t}" class="${FORM.ofertaLinea === 'SAT · ' + t ? 'on' : ''}" onclick="marcarLineaOferta('SAT · ${t}')">${t}</button>`).join('')}</div>
        <div class="t-small" style="margin:4px 2px 6px;">Le llega por correo a Laura (SAT). No pasa por Generación de ofertas.</div>
      </div>
      <label id="f-oferta-que-label">Qué (referencia o nombre)${ast}</label>
      <div id="f-oferta-elegido"></div>
      <input id="f-oferta-buscar" type="search" autocomplete="off" placeholder="Busca un artículo o escribe el nombre tal cual..." oninput="buscarArticuloOferta(this.value)">
      <div id="f-oferta-res"></div>
      <label>Descripción (opcional)</label>
      <textarea id="f-NECESIDADES" data-dictado style="min-height:56px;" placeholder="Detalles: modelo, medidas, cantidades...">${esc(r.OFERTA === 'SI' ? r.NECESIDADES : '')}</textarea>
    </div>
    ${FORM.tipo === 'VISITA' ? htmlOfertaEntregada(r) : ''}`;
}
let OFERTAS_GENERICAS = null, PROMESA_CATALOGO = null;
function htmlOfertaEntregada(r) {
  if (!Array.isArray(FORM.ofertasEntregadas)) {
    try { FORM.ofertasEntregadas = JSON.parse(r.OFERTAS_ENTREGADAS || '[]'); } catch (_) { FORM.ofertasEntregadas = []; }
    if (!FORM.ofertasEntregadas.length && r.OFERTA_ENTREGADA)
      FORM.ofertasEntregadas = [{id: r.OFERTA_ENTREGADA_ID || '', nombre: r.OFERTA_ENTREGADA}];
  }
  const si = FORM.ofertasEntregadas.length > 0;
  return `<div style="border-top:1px solid var(--line); margin-top:14px; padding-top:10px;">
    <label>¿Oferta entregada?</label>
    <select id="f-OFERTA_ENTREGADA" onchange="cambioOfertaEntregada(this.value)"><option value="NO" ${si ? '' : 'selected'}>No</option><option value="SI" ${si ? 'selected' : ''}>Sí</option></select>
    <div id="f-entregada-det" style="display:${si ? 'block' : 'none'};">
      <label>Ofertas o tarifas entregadas</label>
      <select id="f-OFERTA_ENTREGADA_ID" onchange="cambioOfertaCatalogo(this.value)"><option value="">Cargando catálogo…</option></select>
      <div id="f-entregada-manual" style="display:none;"><label>Nombre de la nueva oferta</label><input id="f-OFERTA_ENTREGADA_MANUAL" maxlength="180" placeholder="Escribe qué oferta o tarifa entregaste"></div>
      <button class="btn btn-ghost btn-sm" type="button" style="margin-top:8px;" onclick="anadirOfertaEntregada()">Añadir oferta</button>
      <div id="f-entregadas-lista" style="margin-top:8px;">${htmlListaOfertasEntregadas()}</div>
      <div class="t-small" style="margin-top:5px;">Las ofertas marcadas «Revisar vigencia» aparecen con aviso. Comprueba el PDF antes de cotizar.</div>
    </div>
  </div>`;
}
function cambioOfertaEntregada(v) {
  if (v !== 'SI' && FORM) { FORM.ofertasEntregadas = []; const lista = document.getElementById('f-entregadas-lista'); if (lista) lista.innerHTML = ''; }
  const caja = document.getElementById('f-entregada-det'); if (caja) caja.style.display = v === 'SI' ? 'block' : 'none';
}
function cambioOfertaCatalogo(v) {
  const caja = document.getElementById('f-entregada-manual'); if (caja) caja.style.display = v === 'MANUAL' ? 'block' : 'none';
}
function htmlListaOfertasEntregadas() {
  return (FORM?.ofertasEntregadas || []).map((o, i) => `<div class="card" style="display:flex;align-items:center;gap:8px;padding:8px 10px;margin:5px 0;">
    <span style="flex:1;">${esc(o.nombre)}</span><button class="btn btn-ghost btn-sm" type="button" onclick="quitarOfertaEntregada(${i})">Quitar</button></div>`).join('');
}
function anadirOfertaEntregada() {
  const sel = document.getElementById('f-OFERTA_ENTREGADA_ID');
  const id = sel?.value || '';
  let oferta;
  if (id === 'MANUAL') oferta = {id: '', nombre: document.getElementById('f-OFERTA_ENTREGADA_MANUAL')?.value.trim() || ''};
  else oferta = (OFERTAS_GENERICAS || []).find(o => o.id === id);
  if (!oferta?.nombre) { appAlert('Selecciona una oferta o escribe el nombre de la nueva.', {type:'error'}); return; }
  FORM.ofertasEntregadas = FORM.ofertasEntregadas || [];
  const clave = x => x.id || String(x.nombre).toLocaleLowerCase();
  if (!FORM.ofertasEntregadas.some(x => clave(x) === clave(oferta))) FORM.ofertasEntregadas.push({id: oferta.id || '', nombre: oferta.nombre});
  const no = document.getElementById('f-OFERTA_ENTREGADA'); if (no) no.value = 'SI';
  const manual = document.getElementById('f-OFERTA_ENTREGADA_MANUAL'); if (manual) manual.value = '';
  if (sel) sel.value = '';
  cambioOfertaEntregada('SI'); cambioOfertaCatalogo('');
  const lista = document.getElementById('f-entregadas-lista'); if (lista) lista.innerHTML = htmlListaOfertasEntregadas();
}
function quitarOfertaEntregada(i) {
  FORM.ofertasEntregadas.splice(i, 1);
  const lista = document.getElementById('f-entregadas-lista'); if (lista) lista.innerHTML = htmlListaOfertasEntregadas();
  if (!FORM.ofertasEntregadas.length) { const no = document.getElementById('f-OFERTA_ENTREGADA'); if (no) no.value = 'NO'; cambioOfertaEntregada('NO'); }
}
async function cargarCatalogoOfertas() {
  if (!OFERTAS_GENERICAS && !PROMESA_CATALOGO) PROMESA_CATALOGO = api('/ofertas-genericas').then(x => OFERTAS_GENERICAS = x.ofertas || []).catch(() => OFERTAS_GENERICAS = []);
  if (PROMESA_CATALOGO) await PROMESA_CATALOGO;
  const sel = document.getElementById('f-OFERTA_ENTREGADA_ID'); if (!sel) return;
  sel.innerHTML = '<option value="">— Selecciona una oferta —</option>' + (OFERTAS_GENERICAS || []).map(o =>
    `<option value="${esc(o.id)}">${esc(o.nombre)}${o.estado === 'REVISAR' ? ' · REVISAR VIGENCIA' : ''}</option>`).join('') + '<option value="MANUAL">＋ Añadir una nueva</option>';
  cambioOfertaCatalogo('');
}
function marcarLineaOferta(v) {
  // «SAT» a secas: se elige luego qué (si ya había uno de SAT, se mantiene).
  if (v === 'SAT') v = esSat(FORM.ofertaLinea) ? FORM.ofertaLinea : 'SAT';
  FORM.ofertaLinea = v;
  document.querySelectorAll('#f-oferta-linea button').forEach(b => b.classList.toggle('on', b.dataset.v === 'SAT' ? esSat(v) : b.dataset.v === v));
  document.querySelectorAll('#f-oferta-sat-tipo button').forEach(b => b.classList.toggle('on', b.dataset.v === v));
  const sat = document.getElementById('f-oferta-sat');
  if (sat) sat.style.display = esSat(v) ? 'block' : 'none';
  pintarArticuloOferta();
}
function marcarOferta(v) {
  FORM.oferta = FORM.oferta === v ? '' : v;
  document.querySelectorAll('#f-oferta-seg button').forEach(b => b.classList.toggle('on', b.dataset.v === FORM.oferta));
  document.getElementById('f-oferta-det').style.display = FORM.oferta === 'SI' ? 'block' : 'none';
  pintarArticuloOferta();
}
// Productos elegidos (cada uno con «Quitar») y el buscador debajo: en consumibles siempre se puede añadir otro;
// en maquinaria, solo mientras no haya ninguno.
function pintarArticuloOferta() {
  const el = document.getElementById('f-oferta-elegido'), bus = document.getElementById('f-oferta-buscar');
  if (!el) return;
  FORM.ofertaArts = FORM.ofertaArts || [];
  const varios = variosProductos(), n = FORM.ofertaArts.length;
  el.innerHTML = FORM.ofertaArts.map((t, i) => `<div class="card" style="display:flex; align-items:center; gap:10px; padding:10px 12px; margin:6px 0;">
      <span style="flex:1;">${esc(t)}</span><button class="btn btn-ghost btn-sm" type="button" onclick="quitarArticuloOferta(${i})">Quitar</button></div>`).join('') +
    (!varios && n > 1 ? '<div class="t-small" style="color:#fca5a5; margin:2px 2px 6px;">En maquinaria se pide presupuesto de un solo producto: quita los que sobren.</div>' : '');
  const lab = document.getElementById('f-oferta-que-label');
  if (lab) lab.innerHTML = esSat(FORM.ofertaLinea)
    ? 'Pieza o máquina (referencia o nombre; opcional si lo explicas en la descripción)'
    : (varios ? 'Productos (referencia o nombre; puedes añadir varios)' : 'Qué (referencia o nombre)') + ' <span style="color:#fca5a5">*</span>';
  if (bus) {
    bus.style.display = !varios && n ? 'none' : '';
    bus.placeholder = n ? 'Añadir otro producto: busca o escribe el nombre...' : 'Busca un artículo o escribe el nombre tal cual...';
  }
}
function quitarArticuloOferta(i) { FORM.ofertaArts.splice(i, 1); pintarArticuloOferta(); setTimeout(() => document.getElementById('f-oferta-buscar')?.focus(), 50); }
function anadirProductoOferta(t) {
  t = String(t || '').trim().replace(/\s+/g, ' ').replace(/\s*\|\s*/g, ' / ');
  if (!t) return;
  FORM.ofertaArts = FORM.ofertaArts || [];
  if (!variosProductos()) FORM.ofertaArts = [];
  if (!FORM.ofertaArts.includes(t)) FORM.ofertaArts.push(t);
  pintarArticuloOferta();
}
let _tOferta = null, _nOferta = 0;
function buscarArticuloOferta(q) {
  clearTimeout(_tOferta);
  const res = document.getElementById('f-oferta-res');
  if (q.trim().length < 2) { res.innerHTML = q.trim() ? htmlTextoLibreOferta(q) : ''; return; }
  res.innerHTML = htmlTextoLibreOferta(q);
  _tOferta = setTimeout(async () => {
    const n = ++_nOferta;
    res.innerHTML = htmlTextoLibreOferta(q) + '<div class="t-small" style="padding:8px 2px;">Buscando artículos...</div>';
    let d;
    try { d = await api(`/articulos?limite=15&q=${encodeURIComponent(q)}${FORM.cliente && FORM.cliente.codigo ? '&cliente=' + encodeURIComponent(FORM.cliente.codigo) : ''}`); }
    catch (e) { if (n === _nOferta) res.innerHTML = htmlTextoLibreOferta(q) + `<div class="t-small" style="padding:8px 2px;">${esc(e.message)}</div>`; return; }
    if (n !== _nOferta) return;
    window._artsOferta = d.articulos || [];
    res.innerHTML = htmlTextoLibreOferta(q) + (window._artsOferta.length ? window._artsOferta.map((a, i) => `<div class="card" style="padding:9px 12px; margin:6px 0; cursor:pointer;" onclick="elegirArticuloOferta(${i})">
        <div class="t-strong" style="font-size:0.88rem;">${esc(a.descripcion)}</div><div class="t-small">Ref. ${esc(a.referencia)}${a.familia ? ' · ' + esc(a.familia) : ''}</div>${htmlSinonimo(a)}${htmlStock(a, true)}</div>`).join('')
      : '<div class="t-small" style="padding:8px 2px;">No se ha encontrado ningún artículo en Pirineos: usa el nombre tal cual lo has escrito.</div>');
  }, 300);
}
// «Usar tal cual»: lo escrito a mano, sin elegir artículo (también se toma solo al guardar si no se elige nada).
function htmlTextoLibreOferta(q) {
  return `<div class="card" style="padding:9px 12px; margin:6px 0; cursor:pointer; border-style:dashed;" onclick="usarTextoLibreOferta()">
    <div class="t-strong" style="font-size:0.88rem;">&#9998; Usar «${esc(q.trim())}» tal cual</div><div class="t-small">Nombre libre, sin artículo de Pirineos</div></div>`;
}
function limpiarBuscadorOferta() {
  clearTimeout(_tOferta); _nOferta++;
  document.getElementById('f-oferta-res').innerHTML = '';
  document.getElementById('f-oferta-buscar').value = '';
}
function usarTextoLibreOferta() {
  const t = document.getElementById('f-oferta-buscar').value;
  if (!t.trim()) return;
  limpiarBuscadorOferta();
  anadirProductoOferta(t);
}
function elegirArticuloOferta(i) {
  const a = (window._artsOferta || [])[i]; if (!a) return;
  limpiarBuscadorOferta();
  anadirProductoOferta(`${a.referencia} · ${a.descripcion}`);
}

function textoRecordatorio(tipo, iso) { return `Recordar ${tipo.toLowerCase()} el ${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`; }
function recordatorio(texto) {
  const m = /^Recordar (visita|llamada) el (\d{2})\/(\d{2})\/(\d{4})/i.exec(texto || '');
  return m ? {tipo: m[1][0].toUpperCase() + m[1].slice(1).toLowerCase(), fecha: `${m[4]}-${m[3]}-${m[2]}`} : null;
}
function leerFormulario() {
  const val = id => { const el = document.getElementById('f-' + id); return el ? el.value.trim() : ''; };
  const d = {TIPO: FORM.tipo, COD_CLIENTE: FORM.cliente ? FORM.cliente.codigo : '', CLIENTE: FORM.cliente ? FORM.cliente.nombre : '',
             POBLACION: FORM.cliente ? FORM.cliente.poblacion : ''};
  ['FECHA','HORA_INICIO','HORA_FIN','DESCRIPCION','RESULTADO','OBSERVACIONES'].forEach(k => d[k] = val(k));
  const ofertasEntregadas = val('OFERTA_ENTREGADA') === 'SI' ? (FORM.ofertasEntregadas || []) : [];
  d.OFERTAS_ENTREGADAS = JSON.stringify(ofertasEntregadas);
  d.OFERTA_ENTREGADA_ID = ofertasEntregadas[0]?.id || '';
  d.OFERTA_ENTREGADA = ofertasEntregadas.map(o => o.nombre).join(' · ');
  d.OFERTA_ENTREGADA_FECHA = ofertasEntregadas.length ? d.FECHA : '';
  d.OFERTA = FORM.oferta || '';
  // Lo que se haya quedado escrito en el buscador sin añadir también cuenta como un producto más.
  const escrito = (document.getElementById('f-oferta-buscar')?.value || '').trim().replace(/\s+/g, ' ').replace(/\s*\|\s*/g, ' / ');
  const prods = (FORM.ofertaArts || []).slice();
  if (escrito && !prods.includes(escrito) && (variosProductos() || !prods.length)) prods.push(escrito);
  d.PRODUCTOS = d.OFERTA === 'SI' ? prods.join(SEP_PRODUCTOS) : '';
  d.LINEA_OFERTA = d.OFERTA === 'SI' ? (FORM.ofertaLinea || '') : '';
  d.NECESIDADES = d.OFERTA === 'SI' ? val('NECESIDADES') : '';
  d.ESTADO_OPERACION = FORM.registro.ESTADO_OPERACION || '';
  d.SUBTIPO = FORM.registro.SUBTIPO || '';   // ya no se pregunta (se conserva el de las programadas y antiguas)
  // «Recordar visita el día…»: se guarda en PROXIMA_ACCION («Recordar visita el 20/11/2026») y, al guardar, se programa en la agenda.
  const recF = val('REC_FECHA'), recT = val('REC_TIPO') || 'Visita';
  d.PROXIMA_ACCION = recF ? textoRecordatorio(recT, recF) : (recordatorio(FORM.registro.PROXIMA_ACCION) ? '' : (FORM.registro.PROXIMA_ACCION || ''));
  d.FECHA_SEGUIMIENTO = FORM.registro.FECHA_SEGUIMIENTO || '';
  // Contacto y temas ya no se piden; se conserva lo que tuvieran los registros antiguos.
  d.CONTACTO = FORM.registro.CONTACTO || '';
  d.ANOTADO_POR = document.getElementById('f-ANOTADO_POR')?.value.trim() || FORM.registro.ANOTADO_POR || '';
  d.TEMAS = FORM.registro.TEMAS || '';
  if (FORM.registro.SEGUIMIENTO_HECHO) d.SEGUIMIENTO_HECHO = FORM.registro.SEGUIMIENTO_HECHO;
  if (d.FECHA_SEGUIMIENTO !== (FORM.registro.FECHA_SEGUIMIENTO || '')) d.SEGUIMIENTO_HECHO = '';
  return d;
}

function cambiarTipo(t) { const d = leerFormulario(); FORM.tipo = t; FORM.registro = {...FORM.registro, ...d, TIPO: t}; abrirFormulario(); }
function cambiarClienteForm() { elegirCliente(c => { FORM.cliente = c; const el = document.getElementById('f-cliente'); el.textContent = c.nombre; el.className = ''; }); }
function verDuracion() {
  const a = minutos(document.getElementById('f-HORA_INICIO')?.value), b = minutos(document.getElementById('f-HORA_FIN')?.value);
  const el = document.getElementById('f-duracion'); if (!el) return;
  if (a == null || b == null) { el.textContent = ''; return; }
  el.style.color = b > a ? '' : 'var(--red)';
  el.textContent = b > a ? 'Duración: ' + dur(b - a) : 'La hora de salida debe ser posterior a la de entrada.';
}
function cerrarFormulario() { cerrarHoja('sh-form'); FORM = null; }

const NOMBRES_CAMPOS = {CLIENTE: 'cliente', FECHA: 'fecha', HORA_INICIO: 'hora de entrada', HORA_FIN: 'hora de salida',
                        TEMAS: 'temas tratados', DESCRIPCION: 'qué se ha hablado', RESULTADO: 'resultado',
                        OFERTA: 'si se ha solicitado presupuesto'};
// La pregunta de la oferta no se exige al editar visitas cerradas antes de que existiera.
function faltanCampos(d, cerrar) {
  return (YO.para_cerrar || []).filter(c => !d[c] && !(c === 'OFERTA' && !cerrar && FORM.registro.ESTADO === 'REGISTRADA' && !FORM.registro.OFERTA));
}

// silencioso (lo usa el robot): sin avisos que esperen a que se pulse Aceptar; devuelve {ok, mensaje|error}.
async function guardarFormulario(cerrar, confirmarSolape = false, silencioso = false) {
  const aviso = async (texto, tipo) => { if (!silencioso) await appAlert(texto, {type: tipo}); };
  const d = leerFormulario();
  if (!d.CLIENTE) { await aviso('Elige el cliente.', 'error'); return {ok: false, error: 'Falta el cliente.'}; }
  if (FORM.tipo === 'VISITA' && document.getElementById('f-OFERTA_ENTREGADA')?.value === 'SI' && !d.OFERTA_ENTREGADA) {
    await aviso('Añade al menos una oferta del catálogo o escribe el nombre de una nueva.', 'error');
    return {ok: false, error: 'Falta añadir alguna oferta entregada.'};
  }
  if (FORM.tipo === 'LLAMADA') {
    // Una llamada se guarda de una vez: tiene que llevar todo lo obligatorio.
    const faltan = faltanCampos(d, false).map(c => ({HORA_INICIO: 'hora de inicio', HORA_FIN: 'hora de fin'}[c] || NOMBRES_CAMPOS[c] || c));
    if (YO.rol === 'master' && FORM.historico) {
      const sinHoras = faltan.filter(x => x !== 'hora de inicio' && x !== 'hora de fin');
      faltan.length = 0; faltan.push(...sinHoras);
    }
    if (faltan.length) {
      await aviso('Para guardar la llamada falta: ' + faltan.join(', ') + '.', 'error');
      return {ok: false, error: 'Para guardar la llamada falta: ' + faltan.join(', ') + '.'};
    }
  }
  if (cerrar || FORM.registro.ESTADO === 'REGISTRADA') {
    const faltan = faltanCampos(d, cerrar).map(c => NOMBRES_CAMPOS[c] || c);
    if (FORM.tipo === 'VISITA' && faltan.length) {
      await aviso('Para cerrar la visita falta: ' + faltan.join(', ') + '.\n\nPuedes pulsar «Visita sin terminar» y completarla más tarde.', 'error');
      return {ok: false, error: 'Para cerrar la visita falta: ' + faltan.join(', ') + '. Se puede guardar como sin terminar.'};
    }
  }
  if (d.OFERTA === 'SI' && d.LINEA_OFERTA === 'SAT') {
    await aviso('Has marcado SAT: indica qué necesita (precio de pieza, aviso técnico u otro).', 'error');
    return {ok: false, error: 'Solicitud SAT: falta indicar qué necesita (Precio de pieza, Aviso técnico u Otro).'};
  }
  if (d.OFERTA === 'SI' && esSat(d.LINEA_OFERTA) && !d.PRODUCTOS && !d.NECESIDADES) {
    await aviso('Solicitud para el SAT: indica la pieza o máquina, o explica en la descripción qué necesita.', 'error');
    return {ok: false, error: 'Solicitud SAT: falta la pieza o una descripción.'};
  }
  if (d.OFERTA === 'SI' && !esSat(d.LINEA_OFERTA) && (!d.LINEA_OFERTA || !d.PRODUCTOS)) {
    const falta = [!d.LINEA_OFERTA && 'si es maquinaria, consumibles o SAT', !d.PRODUCTOS && 'la referencia o el nombre del producto'].filter(Boolean).join(' y ');
    await aviso('Has marcado que se ha solicitado presupuesto: indica ' + falta + '.', 'error');
    return {ok: false, error: 'Presupuesto solicitado: falta ' + falta + '.'};
  }
  if (d.OFERTA === 'SI' && d.LINEA_OFERTA === 'Maquinaria' && productosDe(d.PRODUCTOS).length > 1) {
    await aviso('En maquinaria se pide presupuesto de un solo producto: quita los que sobren (o regístralo como consumibles).', 'error');
    return {ok: false, error: 'Presupuesto de maquinaria con más de un producto: deja solo uno.'};
  }
  document.querySelectorAll('#f-pie .btn').forEach(b => b.disabled = true);
  showLoading();
  try {
    const cuerpo = JSON.stringify({datos: d, confirmar_solape: confirmarSolape, cerrar, historico: YO.rol === 'master' && FORM.historico});
    const resp = FORM.modo === 'nuevo' ? await api('/actividad', {method:'POST', body: cuerpo})
                                       : await api('/actividad/' + encodeURIComponent(FORM.id), {method:'PUT', body: cuerpo});
    const avisoOf = (resp && resp.aviso_oferta) || null;
    // Recordatorio nuevo (o cambiado): se programa la visita o llamada en la agenda de ese día.
    const rec = recordatorio(d.PROXIMA_ACCION);
    if (rec && d.PROXIMA_ACCION !== (FORM.registro.PROXIMA_ACCION || '')) {
      await api('/programar', {method: 'POST', body: JSON.stringify({cod_cliente: d.COD_CLIENTE, cliente: d.CLIENTE, poblacion: d.POBLACION,
        fecha: rec.fecha, tipo: rec.tipo === 'Llamada' ? 'LLAMADA' : 'VISITA', objetivo: d.DESCRIPCION ? 'Seguimiento: ' + d.DESCRIPCION.slice(0, 120) : 'Seguimiento'})});
    }
    hideLoading();
    const tipo = FORM.tipo, abierta = tipo === 'VISITA' && !cerrar && FORM.registro.ESTADO !== 'REGISTRADA';
    const ofertaNueva = d.OFERTA === 'SI' && (FORM.registro.OFERTA !== 'SI' || FORM.registro.PRODUCTOS !== d.PRODUCTOS || (FORM.registro.NECESIDADES || '') !== d.NECESIDADES || (FORM.registro.LINEA_OFERTA || '') !== d.LINEA_OFERTA);
    const mensaje = (abierta ? 'Guardada. La visita sigue sin terminar: la tienes en «Hoy» para completarla y cerrarla.'
                             : tipo === 'VISITA' ? 'Visita cerrada.' : 'Guardado.') +
      (rec && d.PROXIMA_ACCION !== (FORM.registro.PROXIMA_ACCION || '') ? `\n\n${rec.tipo} apuntada en tu agenda para el ${fechaLarga(rec.fecha)}.` : '') +
      (!ofertaNueva ? '' : esSat(d.LINEA_OFERTA)
        ? (avisoOf && avisoOf.ok ? `\n\nSolicitud enviada por correo a Laura (${avisoOf.destinos || 'SAT'}).`
                                 : `\n\n⚠ La visita se ha guardado, pero NO se ha podido enviar el correo a Laura (${(avisoOf && (avisoOf.correo_error || avisoOf.error)) || 'error'}). Díselo a Laura.`)
        : avisoOf && !avisoOf.ok
        ? `\n\n⚠ La visita se ha guardado, pero NO se ha podido avisar a la oficina del presupuesto (${avisoOf.error || 'error'}). Díselo a la oficina.`
        : `\n\nPresupuesto avisado a la oficina en «${(avisoOf && avisoOf.nombre) || (d.LINEA_OFERTA === 'Maquinaria' ? 'Ofertas de maquinaria' : 'Ofertas de consumibles')}» para que la prepare` +
          (avisoOf && avisoOf.correo === false ? `.\n\n⚠ No se ha podido enviar el correo a lucia@sugraf.es (${avisoOf.correo_error || 'error'}).` : ' y por correo a lucia@sugraf.es.'));
    cerrarFormulario();
    await aviso(mensaje, 'success');
    mostrarVista();
    return {ok: true, mensaje};
  } catch (e) {
    hideLoading();
    if (e.status === 409 && e.message.startsWith('SOLAPE|')) {
      if (silencioso) return {ok: false, error: e.message.slice(7) + ' Si el usuario confirma, repite con confirmar_solape=true.'};
      const ok = await appConfirm(e.message.slice(7), {okText:'Guardar igualmente'});
      if (ok) return guardarFormulario(cerrar, true);
      return {ok: false, error: 'Cancelado.'};
    }
    if (e.message !== '401') await aviso(e.message, 'error');
    return {ok: false, error: e.message};
  } finally { document.querySelectorAll('#f-pie .btn').forEach(b => b.disabled = false); }
}

// ===================================================================== detalle
async function verActividad(id) {
  const d = await conCarga(() => api('/actividad/' + encodeURIComponent(id)));
  if (!d) return;
  const r = d.registro;
  document.getElementById('d-titulo').textContent = {VISITA:'Visita', LLAMADA:'Llamada', PRECIO:'Precio dado'}[r.TIPO] || 'Actividad';
  const filas = r.TIPO === 'PRECIO'
    ? [['Comercial', r.COMERCIAL], ['Cliente', r.CLIENTE], ['Fecha', fechaLarga(r.FECHA)], ['Referencia', r.PRODUCTOS], ['Artículo', r.DESCRIPCION],
       ['Precio dado', eur(r.IMPORTE)], ['Nota', r.OBSERVACIONES], ['Seguimiento', ESTADOS_PRECIO_TXT[r.ESTADO_OPERACION] || 'Pendiente de respuesta']]
    : [['Comercial', r.COMERCIAL], ['Cliente', r.CLIENTE + (r.COD_CLIENTE ? ` (${r.COD_CLIENTE})` : ' · no está en Pirineos')],
    ['Fecha', fechaLarga(r.FECHA)], ['Horario', r.HORA_INICIO ? `${r.HORA_INICIO}${r.HORA_FIN ? ' – ' + r.HORA_FIN : ' – (falta la salida)'}` : ''],
    ['Duración', dur(r.DURACION_MIN)], ['Tipo', r.SUBTIPO], ['Objetivo', r.MOTIVO], ['Contacto', r.CONTACTO], ['Anotado por', r.ANOTADO_POR], ['Temas', r.TEMAS], ['Qué se ha hablado', r.DESCRIPCION],
    ['Resultado', r.RESULTADO], ['Presupuesto solicitado', r.OFERTA === 'SI' ? 'Sí' + [r.LINEA_OFERTA, productosDe(r.PRODUCTOS).join('; '), r.NECESIDADES].filter(Boolean).map(x => ' — ' + x).join('') : r.OFERTA === 'NO' ? 'No' : ''],
    ['Oferta entregada', r.OFERTA_ENTREGADA ? `${r.OFERTA_ENTREGADA}${r.OFERTA_ENTREGADA_FECHA ? ' · ' + fechaCorta(r.OFERTA_ENTREGADA_FECHA) : ''}` : ''],
    ['Próxima acción', r.PROXIMA_ACCION], ['Seguimiento', r.FECHA_SEGUIMIENTO ? fechaCorta(r.FECHA_SEGUIMIENTO) + (r.SEGUIMIENTO_HECHO === 'SI' ? ' (hecho)' : '') : ''],
    ['Observaciones', r.OBSERVACIONES], ['Estado', r.ESTADO === 'REGISTRADA' ? (r.TIPO === 'VISITA' ? 'Cerrada' : 'Registrada') : r.ESTADO === 'SIN TERMINAR' ? 'Sin terminar' : r.ESTADO === 'PROGRAMADA' ? 'Programada (aún no hecha)' : r.ESTADO]];
  const ubic = [];
  const hist = d.historial.map(h => `<div class="hist">${esc(h.FECHA_CAMBIO)} · ${esc(h.USUARIO)} · ${esc(h.ACCION)}${h.CAMPO ? `: ${esc(h.CAMPO)} «${esc(h.VALOR_ANTERIOR)}» → «${esc(h.VALOR_NUEVO)}»` : ''}</div>`).join('');
  document.getElementById('d-cuerpo').innerHTML = `<div class="card" style="margin-top:10px;">${filas.filter(f => f[1]).map(f => `<div class="dato"><span>${f[0]}</span><span>${esc(f[1])}</span></div>`).join('')}
    ${ubic.filter(f => f[1]).map(f => `<div class="dato"><span>${f[0]}</span><span>${f[1]}</span></div>`).join('')}</div>
    <div class="t-small">Creado por ${esc(r.CREADO_POR)} el ${esc(r.CREADO_EN)}${r.MODIFICADO_EN ? ` · modificado por ${esc(r.MODIFICADO_POR)} el ${esc(r.MODIFICADO_EN)}` : ''}</div>
    ${r.COD_CLIENTE ? `<button class="btn btn-ghost btn-sm" style="margin-top:12px;" onclick="cerrarHoja('sh-detalle'); abrirFicha('${esc(r.COD_CLIENTE)}')">Ver ficha del cliente</button>` : ''}
    <h3>Historial de cambios</h3>${hist || '<div class="t-small">Sin cambios.</div>'}`;
  const pie = document.getElementById('d-pie');
  window._detalle = r;
  pie.innerHTML = d.puede_editar && r.ESTADO === 'PROGRAMADA'
    ? `<button class="btn btn-ghost" onclick="cerrarHoja('sh-detalle'); cancelarProgramada('${esc(r.ID)}')">Cancelar</button><button class="btn btn-ghost" onclick="cerrarHoja('sh-detalle'); moverProgramada('${esc(r.ID)}')">Cambiar día</button><button class="btn btn-primary" onclick="cerrarHoja('sh-detalle'); confirmarProgramada('${esc(r.ID)}')">Hecha</button>`
    : d.puede_editar && r.ESTADO !== 'ANULADA'
    ? `<button class="btn btn-danger" onclick="anularActividad()">Anular</button>${r.TIPO === 'PRECIO' ? '' : `<button class="btn btn-primary" onclick="editarActividad(window._detalle)">${r.ESTADO === 'SIN TERMINAR' ? 'Completar' : 'Editar'}</button>`}`
    : `<button class="btn btn-ghost" onclick="cerrarHoja('sh-detalle')">Cerrar</button>`;
  abrirHoja('sh-detalle');
}

async function anularActividad() {
  const r = window._detalle;
  const motivo = await pedirTexto('Motivo de la anulación (el registro no se borra, queda como anulado):');
  if (!motivo) return;
  const d = await conCarga(() => api(`/actividad/${encodeURIComponent(r.ID)}/anular`, {method:'POST', body: JSON.stringify({motivo})}));
  if (d) { cerrarHoja('sh-detalle'); mostrarVista(); }
}

function pedirTexto(mensaje, opts = {}) {
  // Con opts.opciones devuelve {opcion, texto}; si no, el texto escrito ('' si se cancela).
  return new Promise(resolve => {
    const ov = document.createElement('div');
    ov.id = 'app-modal-overlay'; ov.className = 'show';
    const desplegable = (opts.opciones ? `<select id="pt-sel" style="margin-top:12px; ${opts.sinTexto ? 'margin-bottom:16px;' : ''}">${opts.opciones.map(o => `<option ${o === opts.valor ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>` : '') +
      (opts.numero ? `<input id="pt-num" inputmode="decimal" style="margin-top:12px; font-size:1.2rem; font-weight:700;" placeholder="Precio (€)" value="${esc(opts.valorNumero || '')}">` : '') +
      (opts.fecha ? `<div class="grid2" style="margin-top:12px;"><input type="date" id="pt-fecha" value="${esc(opts.valorFecha || '')}"><input type="time" id="pt-hora" value="${esc(opts.valorHora || '')}" ${opts.sinHora ? 'style="display:none"' : ''}></div>` : '');
    ov.innerHTML = `<div class="app-modal-card"><div class="app-modal-msg" style="white-space:pre-wrap">${esc(mensaje)}</div>${desplegable}
      <textarea id="pt-txt" style="margin:12px 0; min-height:70px; ${opts.sinTexto ? 'display:none;' : ''}" placeholder="${esc(opts.placeholder || (opts.opciones ? 'Nota (opcional)' : ''))}">${esc(opts.texto || '')}</textarea>
      <div class="app-modal-actions"><button type="button" class="app-modal-btn-secondary" id="pt-no">Cancelar</button><button type="button" class="app-modal-btn-primary" id="pt-si">Aceptar</button></div></div>`;
    document.body.appendChild(ov);
    const fin = v => { ov.remove(); resolve(v); };
    const estructurado = opts.opciones || opts.numero || opts.estructurado || opts.fecha;
    ov.querySelector('#pt-no').onclick = () => fin(estructurado ? null : '');
    ov.querySelector('#pt-si').onclick = () => fin(estructurado
      ? {opcion: opts.opciones ? ov.querySelector('#pt-sel').value : '', numero: opts.numero ? ov.querySelector('#pt-num').value.trim() : '',
         fecha: opts.fecha ? ov.querySelector('#pt-fecha').value : '', hora: opts.fecha ? ov.querySelector('#pt-hora').value : '',
         texto: ov.querySelector('#pt-txt').value.trim()}
      : ov.querySelector('#pt-txt').value.trim());
    setTimeout(() => (ov.querySelector('#pt-num') || ov.querySelector('#pt-txt')).focus(), 50);
  });
}

// ===================================================================== RUTAS
let RUTA = {origen: 'gps', cliente: null, pos: null, radio: 25, candidatos: []};
const RUTA_SEL = new Set();
function rutaDesdeAqui() { RUTA.origen = 'gps'; RUTA.pos = null; irA('ruta'); }
function origenRuta(o) {
  RUTA.origen = o;
  ['gps', 'cli'].forEach(x => document.getElementById('ruta-o-' + x).classList.toggle('on', (o === 'gps') === (x === 'gps')));
  if (o === 'cliente') elegirCliente(c => { RUTA.cliente = c; cargarRuta(); }, false); else { RUTA.pos = null; cargarRuta(); }
}
function pintarRadios() {
  document.getElementById('ruta-radios').innerHTML = [10, 25, 50, 100].map(r =>
    `<button class="chip ${RUTA.radio === r ? 'on' : ''}" onclick="RUTA.radio=${r}; pintarRadios(); cargarRuta()">${r} km</button>`).join('');
}
function ubicacionActual(timeout = 12000) {
  return new Promise(resolve => {
    if (!navigator.geolocation) return resolve({error: 'el navegador no permite ubicación'});
    navigator.geolocation.getCurrentPosition(
      p => resolve({lat: p.coords.latitude, lon: p.coords.longitude, precision: p.coords.accuracy}),
      e => resolve({error: e.code === 1 ? 'permiso denegado' : e.code === 3 ? 'tiempo agotado' : 'sin señal'}),
      {enableHighAccuracy: true, timeout, maximumAge: 60000});
  });
}
async function prepararMapa(boton) {
  boton.disabled = true;
  try {
    while (true) {
      const r = await api('/geo/preparar', {method:'POST'});
      boton.textContent = `Preparando... faltan ${r.faltan}`;
      if (r.faltan <= 0 || r.hechos === 0) break;
    }
  } catch (e) { await appAlert(e.message, {type:'error'}); }
  boton.disabled = false; cargarRuta();
}
async function cargarRuta() {
  pintarRadios();
  const lista = document.getElementById('ruta-lista'), txt = document.getElementById('ruta-origen-txt');
  document.getElementById('ruta-orden').innerHTML = '';
  let q = `radio=${RUTA.radio}`;
  if (RUTA.origen === 'gps') {
    if (!RUTA.pos) {
      txt.textContent = 'Buscando tu ubicación...';
      const u = await ubicacionActual();
      if (u.error) { txt.textContent = ''; lista.innerHTML = `<div class="aviso">No se ha podido obtener tu ubicación (${esc(u.error)}). Permite la ubicación en el navegador o sal desde un cliente.</div>`; return; }
      RUTA.pos = u;
    }
    txt.textContent = `Desde tu posición actual (±${Math.round(RUTA.pos.precision)} m).`;
    q += `&lat=${RUTA.pos.lat}&lon=${RUTA.pos.lon}`;
  } else {
    if (!RUTA.cliente) { lista.innerHTML = '<div class="empty">Elige el cliente desde el que sales.</div>'; return; }
    txt.textContent = `Desde ${RUTA.cliente.nombre}.`;
    q += `&cliente=${encodeURIComponent(RUTA.cliente.codigo)}`;
  }
  const com = filtroComercial('ruta-comercial');
  if (com) q += `&comercial=${encodeURIComponent(com)}`;
  if (!document.getElementById('ruta-cartera').checked) q += '&todos=true';
  lista.innerHTML = '<div class="empty">Buscando clientes cerca...</div>';
  let d;
  try { d = await api('/ruta/candidatos?' + q); } catch (e) { lista.innerHTML = `<div class="aviso">${esc(e.message)}</div>`; return; }
  RUTA.candidatos = d.candidatos; RUTA.origenPos = d.origen;
  document.getElementById('ruta-geo').innerHTML = d.pendientes_geo ? `<div class="aviso">Faltan por situar en el mapa ${d.pendientes_geo} códigos postales de clientes.
      Se hace una sola vez (unos minutos).<br><button class="btn btn-primary btn-sm" style="margin-top:8px" onclick="prepararMapa(this)">Preparar el mapa ahora</button></div>` : '';
  lista.innerHTML = d.candidatos.length ? d.candidatos.map(c => `
    <div class="card"><label class="row" style="gap:10px; align-items:flex-start; margin:0; text-transform:none; letter-spacing:0; font-size:inherit; color:inherit; font-weight:inherit; cursor:pointer;">
      <input type="checkbox" class="chk" ${RUTA_SEL.has(c.codigo) ? 'checked' : ''} onchange="marcarRuta('${esc(c.codigo)}', this.checked)">
      <div style="flex:1; min-width:0;">
        <div class="row between"><span class="t-strong">${esc(c.nombre)}</span><span class="t-small" style="white-space:nowrap;">${String(c.km).replace('.', ',')} km</span></div>
        <div class="t-small">${esc(c.poblacion)}${YO.permisos.ver_todos ? ' · ' + esc(c.comercial || 'sin comercial') : ''}${c.compras_12m ? ' · ' + eur(c.compras_12m) + '/año' : ''}</div>
        ${c.motivos.map(m => `<div class="t-small" style="color:#fde68a">• ${esc(m)}</div>`).join('')}
      </div></label>
      <div style="text-align:right; margin-top:4px;"><a class="t-small" style="color:var(--accent)" onclick="abrirFicha('${esc(c.codigo)}')">Preparar visita &rsaquo;</a></div></div>`).join('')
    : `<div class="empty">No hay clientes situados a menos de ${RUTA.radio} km.</div>`;
  actualizarPieRuta();
}
function marcarRuta(codigo, si) { if (si) RUTA_SEL.add(codigo); else RUTA_SEL.delete(codigo); actualizarPieRuta(); }
function actualizarPieRuta() {
  const verPie = RUTA_SEL.size && location.hash.startsWith('#ruta');
  document.getElementById('ruta-pie').style.display = verPie ? '' : 'none';
  document.body.classList.toggle('ruta-pie-on', !!verPie);
  document.getElementById('ruta-btn').textContent = `Ordenar ruta (${RUTA_SEL.size} cliente${RUTA_SEL.size === 1 ? '' : 's'})`;
}
function km(a, b) {
  const R = 6371, rad = x => x * Math.PI / 180, dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat/2)**2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon/2)**2;
  return 2 * R * Math.asin(Math.sqrt(h)) * 1.3;
}
function ordenar(origen, puntos) {
  // vecino más cercano + mejora 2-opt (para pocos puntos es casi óptimo)
  let resto = puntos.slice(), orden = [], actual = origen;
  while (resto.length) { resto.sort((a, b) => km(actual, a) - km(actual, b)); actual = resto.shift(); orden.push(actual); }
  const total = o => o.reduce((s, p, i) => s + km(i ? o[i-1] : origen, p), 0);
  let mejora = true;
  while (mejora) {
    mejora = false;
    for (let i = 0; i < orden.length - 1; i++) for (let j = i + 1; j < orden.length; j++) {
      const nuevo = orden.slice(0, i).concat(orden.slice(i, j + 1).reverse(), orden.slice(j + 1));
      if (total(nuevo) + 0.01 < total(orden)) { orden = nuevo; mejora = true; }
    }
  }
  return orden;
}
function ordenarRuta() {
  const puntos = RUTA.candidatos.filter(c => RUTA_SEL.has(c.codigo));
  if (!puntos.length) return;
  const origen = RUTA.origenPos, orden = ordenar(origen, puntos);
  let total = 0;
  const filas = orden.map((c, i) => { const t = km(i ? orden[i-1] : origen, c); total += t;
    return `<div class="tramo">&darr; ~${t.toFixed(1).replace('.', ',')} km</div><div class="card"><div class="row" style="gap:10px;"><span class="badge ok">${i + 1}</span><span class="t-strong">${esc(c.nombre)}</span></div><div class="t-small">${esc(c.direccion)}</div></div>`; }).join('');
  // Google Maps admite hasta 9 paradas intermedias en un enlace: si hay más, se parte en tramos.
  const enlaces = [];
  for (let i = 0; i < orden.length; i += 10) {
    const tramo = orden.slice(i, i + 10), salida = i ? orden[i - 1] : origen;
    const destino = tramo[tramo.length - 1], paradas = tramo.slice(0, -1).map(c => c.direccion).join('|');
    enlaces.push(`https://www.google.com/maps/dir/?api=1&travelmode=driving&origin=${encodeURIComponent(salida.direccion || salida.lat + ',' + salida.lon)}&destination=${encodeURIComponent(destino.direccion)}${paradas ? '&waypoints=' + encodeURIComponent(paradas) : ''}`);
  }
  document.getElementById('ruta-orden').innerHTML = `<h3>Ruta propuesta · ~${Math.round(total)} km</h3>
    <div class="t-small" style="margin-bottom:8px;">Distancias aproximadas (por código postal). Es una planificación: lo que se haga se registra con las visitas.</div>${filas}
    ${enlaces.map((u, i) => `<a class="btn btn-primary btn-block" style="margin-top:10px;" target="_blank" rel="noopener" href="${u}">Abrir en Google Maps${enlaces.length > 1 ? ' (tramo ' + (i + 1) + ')' : ''}</a>`).join('')}`;
  document.getElementById('ruta-orden').scrollIntoView({behavior: 'smooth'});
}

// ===================================================================== ASISTENTE (robot)
// El robot (comercial/robot.js) es el mismo que el del SAT y la app de escritorio: chat, dictado, búsqueda en
// internet y modo control. Aquí se le dice qué hay en pantalla y qué puede hacer en la app.
function abrirAsistente(pregunta) {
  if (!window.SugrafBot) return;
  SugrafBot.abrir();
  if (pregunta) SugrafBot.enviar(pregunta);
}
// Lo que hay abierto en la app, para que el asistente sepa de qué se le habla.
function contextoPantalla() {
  const vista = (location.hash || '#hoy').slice(1).split('/')[0];
  const ctx = {vista: {hoy: 'Hoy', clientes: 'Clientes (control de visitas)', ficha: 'Ficha de cliente', precios: 'Precios', agenda: 'Agenda', ruta: 'Ruta'}[vista] || vista};
  if (vista === 'ficha' && FICHA) {
    ctx.cliente = FICHA.cliente.codigo;
    const pest = document.querySelector('#ficha-tabs button.on'); if (pest) ctx.pestana_ficha = pest.textContent;
    ctx.control_visitas_cliente = FICHA.control;
  }
  if (vista === 'clientes') {
    ctx.filtro_clientes = filtroClientes; ctx.busqueda = document.getElementById('cli-q').value;
    if (CONTROL && filtroClientes !== 'todos' && filtroClientes !== 'recuperar') ctx.clientes_en_pantalla = CONTROL.clientes.slice(0, 15).map(c => ({nombre: c.nombre, estado: c.estado, texto: c.texto}));
  }
  if (vista === 'precios') {
    ctx.busqueda_precios = document.getElementById('pre-q').value;
    if (precioCliente) { ctx.cliente_precios = precioCliente.nombre; ctx.cliente = precioCliente.codigo; }
    ctx.articulos_en_pantalla = [...document.querySelectorAll('#pre-lista .card .t-strong')].slice(0, 6).map(x => x.textContent);
  }
  if (vista === 'agenda') ctx.agenda = {modo: modoAg, fecha: document.getElementById('ag-fecha').value, comercial: filtroComercial('ag-comercial')};
  if (vista === 'ruta') ctx.ruta = {origen: RUTA.origen === 'gps' ? 'mi ubicación' : (RUTA.cliente || {}).nombre, radio_km: RUTA.radio, seleccionados: [...RUTA_SEL]};
  const breve = r => ({id: r.ID, tipo: r.TIPO, cliente: r.CLIENTE, cod_cliente: r.COD_CLIENTE, fecha: r.FECHA, entrada: r.HORA_INICIO, salida: r.HORA_FIN,
                       estado: r.ESTADO, resultado: r.RESULTADO, comercial: r.COMERCIAL, proxima_accion: r.PROXIMA_ACCION, fecha_seguimiento: r.FECHA_SEGUIMIENTO});
  if (vista === 'hoy') {
    ctx.comercial_filtrado = filtroComercial('hoy-comercial');
    if (HOY_DATOS) {
      ctx.visitas_sin_terminar = HOY_DATOS.sin_terminar.slice(0, 15).map(breve);
      ctx.actividad_de_hoy = HOY_DATOS.hoy.slice(0, 20).map(breve);
      ctx.seguimientos_7_dias = HOY_DATOS.seguimientos.slice(0, 15).map(breve);
    }
  }
  if (vista === 'agenda') ctx.registros_agenda = AGENDA_REGS.slice(0, 40).map(breve);
  if (vista === 'precios' && (ULTIMOS_ARTICULOS.length || ULTIMOS_VINILOS.length))
    ctx.articulos_en_pantalla = ULTIMOS_ARTICULOS.slice(0, 8).map(a => ({referencia: a.referencia, descripcion: a.descripcion,
      precio_cliente: a.aplicable ? a.aplicable.precio : null, tarifas: a.tarifas.map(t => t.precio)})).concat(ULTIMOS_VINILOS.slice(0,8).map(v => ({marca:v.marca,referencia:v.referencia,acabado:v.acabado,zaragoza:v.zaragoza,fuera_zaragoza:v.fuera_zaragoza})));
  // Formulario de visita o llamada abierto (lo que lleva escrito)
  if (FORM && document.getElementById('sh-form').classList.contains('show')) {
    const d = leerFormulario();
    ctx.formulario_abierto = {tipo: FORM.tipo, nueva: FORM.modo === 'nuevo', estado: FORM.registro.ESTADO || 'nueva',
      ...Object.fromEntries(Object.entries(d).filter(([k, v]) => v)),
      falta_para_cerrar: FORM.tipo === 'VISITA' ? (YO.para_cerrar || []).filter(c => !d[c]).map(c => NOMBRES_CAMPOS[c] || c) : []};
    if (d.COD_CLIENTE) ctx.cliente = d.COD_CLIENTE;
  }
  if (document.getElementById('sh-detalle').classList.contains('show') && window._detalle) {
    const r = window._detalle;
    ctx.registro_abierto = Object.fromEntries(Object.entries(r).filter(([k, v]) => v && !/^(CREADO|MODIFICADO)/.test(k)));
  }
  ctx.etiqueta = ctx.formulario_abierto ? (ctx.formulario_abierto.tipo === 'VISITA' ? 'visita' : 'llamada') + (ctx.formulario_abierto.CLIENTE ? ' a ' + ctx.formulario_abierto.CLIENTE : '')
    : (vista === 'ficha' && FICHA) ? FICHA.cliente.nombre : (vista === 'precios' && precioCliente) ? precioCliente.nombre : '';
  return ctx;
}
window.sugrafBotContexto = contextoPantalla;

// ---- Lo que el robot puede hacer en la app (modo control). Cada acción devuelve {ok, ...} o {ok:false, error}.
const esperarA = async (cond, ms = 20000) => { const fin = Date.now() + ms; while (Date.now() < fin) { try { if (cond()) return true; } catch (e) {} await new Promise(r => setTimeout(r, 120)); } return false; };
const cargando = () => [...document.querySelectorAll('.view.active .empty')].some(e => /^(Cargando|Calculando|Buscando)/.test(e.textContent.trim()));
const hojaAbierta = id => document.getElementById(id).classList.contains('show');
const bot = () => window.SugrafBot;
async function clienteRobot(codigo, nombre) {
  await cargarClientes();
  if (codigo) {
    const c = (CLIENTES || []).find(x => x.codigo === String(codigo).trim());
    if (!c) throw new Error(`No hay ningún cliente con el código ${codigo}. Búscalo con buscar_clientes.`);
    return {codigo: c.codigo, nombre: c.nombre, poblacion: c.poblacion};
  }
  if (nombre) return {codigo: '', nombre: String(nombre).trim(), poblacion: ''};
  return null;
}
async function irVistaRobot(v) {
  ['sh-detalle', 'sh-cliente'].forEach(id => hojaAbierta(id) && cerrarHoja(id));
  const boton = document.querySelector(`.nav button[data-v="${v}"]`);
  if (boton && bot()) await bot().resaltar(boton);
  if ((location.hash || '#hoy').slice(1) === v) mostrarVista(); else location.hash = v;
  await new Promise(r => setTimeout(r, 250));
  await esperarA(() => !cargando());
}
function estadoFormularioRobot() {
  if (!FORM || !hojaAbierta('sh-form')) return null;
  const d = leerFormulario();
  return {tipo: FORM.tipo, nueva: FORM.modo === 'nuevo', estado: FORM.registro.ESTADO || 'sin guardar',
          campos: Object.fromEntries(Object.entries(d).filter(([k, v]) => v)),
          falta_para_cerrar: FORM.tipo === 'VISITA' ? (YO.para_cerrar || []).filter(c => !d[c]).map(c => NOMBRES_CAMPOS[c] || c) : []};
}
const FORM_ABIERTO = 'Hay una visita o llamada abierta en pantalla. Guárdala (guardar_visita) o ciérrala sin guardar (cerrar_formulario) antes.';

function definirAccionesRobot() {
  const O = YO.opciones, obj = (props, req = []) => ({type: 'object', properties: props, required: req, additionalProperties: false});
  const VISTAS_NAV = ['hoy', 'clientes', 'precios', 'agenda', 'ruta', 'seguimiento', 'documentos'];
  const PESTANAS = TAB_FICHA;
  window.sugrafBotAcciones = {
    ir_a: {
      descripcion: 'Cambia de pantalla: hoy (programadas, visitas sin terminar, actividad y seguimientos), clientes (control de visitas), precios, agenda (semana para planificar), ruta, seguimiento (precios dados y ofertas abiertas) o documentos (tarifas, ofertas especiales y catálogos en PDF para ver, descargar y enviar).',
      parametros: obj({vista: {type: 'string', enum: VISTAS_NAV}}, ['vista']),
      etiqueta: a => `Abriendo ${{hoy: 'Hoy', clientes: 'Clientes', precios: 'Precios', agenda: 'Agenda', ruta: 'Ruta', seguimiento: 'Seguimiento', documentos: 'Documentos'}[a.vista] || a.vista}`,
      ejecutar: async a => {
        if (!VISTAS_NAV.includes(a.vista)) return {ok: false, error: 'Pantalla desconocida.'};
        if (estadoFormularioRobot()) return {ok: false, error: FORM_ABIERTO};
        await irVistaRobot(a.vista);
        return {ok: true};
      },
    },
    abrir_ficha_cliente: {
      descripcion: 'Abre la ficha de un cliente (preparar visita, datos, actividad, compras, precios dados, máquinas, pedidos, SAT, precios especiales). Necesita el código de cliente.',
      parametros: obj({codigo: {type: 'string', description: 'Código de cliente de Pirineos'}}, ['codigo']),
      etiqueta: a => `Abriendo la ficha del cliente ${a.codigo}`,
      ejecutar: async a => {
        if (estadoFormularioRobot()) return {ok: false, error: FORM_ABIERTO};
        const c = await clienteRobot(a.codigo);
        ['sh-detalle', 'sh-cliente'].forEach(id => hojaAbierta(id) && cerrarHoja(id));
        const destino = 'ficha/' + encodeURIComponent(c.codigo);
        if ((location.hash || '').slice(1) === destino) cargarFicha(c.codigo); else location.hash = destino;
        const ok = await esperarA(() => (FICHA && FICHA.cliente.codigo === c.codigo) || document.querySelector('#ficha .aviso'), 30000);
        if (!ok || !FICHA) return {ok: false, error: (document.querySelector('#ficha .aviso') || {}).textContent || 'La ficha no ha cargado.'};
        return {ok: true, cliente: c.nombre};
      },
    },
    ver_pestana_ficha: {
      descripcion: 'En la ficha de cliente abierta, cambia de pestaña.',
      parametros: obj({pestana: {type: 'string', enum: Object.keys(PESTANAS)}}, ['pestana']),
      etiqueta: a => `Abriendo la pestaña ${String(a.pestana).replace('_', ' ')}`,
      ejecutar: async a => {
        if (!FICHA || vistaActualRobot() !== 'ficha') return {ok: false, error: 'No hay ninguna ficha abierta.'};
        const b = document.querySelectorAll('#ficha-tabs button')[PESTANAS[a.pestana]];
        if (!b) return {ok: false, error: 'Pestaña desconocida.'};
        if (bot()) await bot().resaltar(b);
        tabFicha(a.pestana, b);
        return {ok: true};
      },
    },
    filtrar_clientes: {
      descripcion: 'En Clientes, elige el filtro (toca = toca visitar o pronto, demasiado = visitados de más, cartera, recuperar = dormidos/en riesgo, todos = buscar en todos) y opcionalmente una búsqueda.',
      parametros: obj({filtro: {type: 'string', enum: FILTROS_CLIENTES.map(f => f[0])}, busqueda: {type: 'string'}}, ['filtro']),
      etiqueta: a => `Filtrando clientes: ${(FILTROS_CLIENTES.find(f => f[0] === a.filtro) || [0, a.filtro])[1]}`,
      ejecutar: async a => {
        if (estadoFormularioRobot()) return {ok: false, error: FORM_ABIERTO};
        filtroClientes = a.filtro;
        if (vistaActualRobot() !== 'clientes') await irVistaRobot('clientes');
        if (bot()) await bot().escribir(document.getElementById('cli-q'), a.busqueda || '', {eventos: false});
        await pintarClientes();
        await esperarA(() => !cargando());
        const n = document.querySelectorAll('#cli-lista .card').length;
        return {ok: true, clientes_en_lista: n};
      },
    },
    nueva_visita: {
      descripcion: 'Abre el formulario de una visita o llamada nueva (sin guardar todavía). Con codigo_cliente si está en Pirineos; si es un cliente potencial, nombre_cliente.',
      parametros: obj({tipo: {type: 'string', enum: ['VISITA', 'LLAMADA']}, codigo_cliente: {type: 'string'}, nombre_cliente: {type: 'string'}}),
      etiqueta: a => `Abriendo ${a.tipo === 'LLAMADA' ? 'una llamada nueva' : 'una visita nueva'}`,
      ejecutar: async a => {
        if (estadoFormularioRobot()) return {ok: false, error: FORM_ABIERTO};
        const c = await clienteRobot(a.codigo_cliente, a.nombre_cliente);
        nuevaActividad(a.tipo === 'LLAMADA' ? 'LLAMADA' : 'VISITA', c);
        await new Promise(r => setTimeout(r, 300));
        return {ok: true, formulario: estadoFormularioRobot()};
      },
    },
    abrir_visita: {
      descripcion: 'Abre para completar o editar una visita o llamada ya guardada (por ejemplo una visita sin terminar), por su id.',
      parametros: obj({id: {type: 'string'}}, ['id']),
      etiqueta: () => 'Abriendo la visita',
      ejecutar: async a => {
        if (estadoFormularioRobot()) return {ok: false, error: FORM_ABIERTO};
        let d;
        try { d = await api('/actividad/' + encodeURIComponent(a.id)); } catch (e) { return {ok: false, error: e.message}; }
        if (d.registro.TIPO === 'PRECIO') return {ok: false, error: 'Es un precio dado, no una visita.'};
        if (!d.puede_editar || d.registro.ESTADO === 'ANULADA') return {ok: false, error: 'Este registro no se puede editar.'};
        ['sh-detalle'].forEach(id => hojaAbierta(id) && cerrarHoja(id));
        completarVisita(d.registro);
        await new Promise(r => setTimeout(r, 300));
        return {ok: true, formulario: estadoFormularioRobot()};
      },
    },
    rellenar_visita: {
      descripcion: 'Escribe en el formulario de visita/llamada abierto. Solo los campos que se pasen; el resto se queda como está. Horas HH:MM, fechas AAAA-MM-DD. No inventes lo que no te hayan dicho.',
      parametros: obj({
        codigo_cliente: {type: 'string', description: 'Cambia el cliente'},
        fecha: {type: 'string'}, hora_entrada: {type: 'string'}, hora_salida: {type: 'string'},
        descripcion: {type: 'string', description: 'Qué se ha hablado'},
        resultado: {type: 'string', enum: O.resultados},
        recordar_tipo: {type: 'string', enum: ['Visita', 'Llamada'], description: 'Recordar visita/llamada el día… (se apunta en la agenda)'},
        recordar_fecha: {type: 'string', description: 'AAAA-MM-DD'}, observaciones: {type: 'string'},
        oferta: {type: 'string', enum: ['SI', 'NO'], description: '¿Se ha solicitado presupuesto? (obligatorio para cerrar)'},
        oferta_linea: {type: 'string', enum: ['Maquinaria', 'Consumibles', 'SAT · Precio de pieza', 'SAT · Aviso técnico', 'SAT · Otro'], description: 'Si se ha solicitado presupuesto: maquinaria, consumibles o algo del SAT (precio de una pieza, aviso técnico u otro; lo del SAT va por correo a Laura) (obligatorio)'},
        oferta_articulo: {type: 'string', description: 'Si se ha solicitado presupuesto: referencia o nombre del producto (obligatorio). En consumibles pueden ser varios, separados por punto y coma; en maquinaria, uno. Cada uno se busca y se elige el primer artículo que coincida o, si no hay ninguno, se guarda el nombre tal cual'},
        oferta_descripcion: {type: 'string', description: 'Si hay oferta: breve descripción libre de lo que se oferta'},
      }),
      etiqueta: () => 'Rellenando la visita',
      ejecutar: async a => {
        if (!estadoFormularioRobot()) return {ok: false, error: 'No hay ninguna visita o llamada abierta: usa nueva_visita o abrir_visita.'};
        const avisos = [];
        if (a.codigo_cliente) {
          const c = await clienteRobot(a.codigo_cliente);
          FORM.cliente = c;
          const el = document.getElementById('f-cliente'); if (bot()) await bot().resaltar(el.parentElement); el.textContent = c.nombre; el.className = '';
        }
        const campos = {fecha: 'FECHA', hora_entrada: 'HORA_INICIO', hora_salida: 'HORA_FIN',
                        descripcion: 'DESCRIPCION', resultado: 'RESULTADO', recordar_tipo: 'REC_TIPO', recordar_fecha: 'REC_FECHA', observaciones: 'OBSERVACIONES'};
        for (const [k, id] of Object.entries(campos)) {
          if (a[k] === undefined || a[k] === null) continue;
          const el = document.getElementById('f-' + id);
          if (!el) { avisos.push(`${k}: no existe en este formulario`); continue; }
          await bot().escribir(el, a[k]);
          if (String(a[k]) && el.value !== String(a[k])) avisos.push(`${k}: valor no válido «${a[k]}»`);
        }
        if (a.oferta && a.oferta !== FORM.oferta) marcarOferta(a.oferta);
        if (a.oferta_linea && FORM.oferta === 'SI') marcarLineaOferta(a.oferta_linea);
        if (a.oferta_articulo && FORM.oferta === 'SI') {
          // Varios productos (solo consumibles) separados por « | » o por punto y coma.
          for (const nombre of String(a.oferta_articulo).split(/\s*[|;]\s*/).filter(Boolean)) {
            try {
              const r = await api(`/articulos?limite=5&q=${encodeURIComponent(nombre)}`);
              const art = (r.articulos || [])[0];
              if (art) anadirProductoOferta(`${art.referencia} · ${art.descripcion}`);
              else { anadirProductoOferta(nombre); avisos.push(`oferta_articulo: «${nombre}» no está en Pirineos; se guarda el nombre tal cual`); }
            } catch (e) { avisos.push('oferta_articulo: ' + e.message); }
          }
        }
        if (a.oferta_descripcion != null && FORM.oferta === 'SI') await bot().escribir(document.getElementById('f-NECESIDADES'), a.oferta_descripcion);
        verDuracion();
        const duracion = document.getElementById("f-duracion").textContent;
        return {ok: true, formulario: estadoFormularioRobot(), duracion, avisos};
      },
    },
    guardar_visita: {
      descripcion: 'Guarda la visita/llamada abierta sin cerrarla (una visita queda «sin terminar» para completarla después).',
      parametros: obj({confirmar_solape: {type: 'boolean', description: 'Solo si el usuario ha confirmado guardar aunque se solape con otra'}}),
      etiqueta: () => 'Guardando',
      ejecutar: async a => {
        if (!estadoFormularioRobot()) return {ok: false, error: 'No hay ninguna visita o llamada abierta.'};
        const b = document.getElementById('f-guardar'); if (b && bot()) await bot().resaltar(b);
        return guardarFormulario(false, !!a.confirmar_solape, true);
      },
    },
    cerrar_visita: {
      descripcion: 'Cierra la visita abierta (queda como bien visitada). Exige cliente, fecha, horas de entrada y salida, qué se ha hablado y resultado.',
      parametros: obj({confirmar_solape: {type: 'boolean', description: 'Solo si el usuario ha confirmado guardar aunque se solape con otra'}}),
      etiqueta: () => 'Cerrando la visita',
      ejecutar: async a => {
        const f = estadoFormularioRobot();
        if (!f) return {ok: false, error: 'No hay ninguna visita abierta.'};
        if (f.tipo !== 'VISITA') return guardarFormulario(false, !!a.confirmar_solape, true);
        const b = document.getElementById('f-cerrar') || document.getElementById('f-guardar'); if (b && bot()) await bot().resaltar(b);
        return guardarFormulario(true, !!a.confirmar_solape, true);
      },
    },
    cerrar_formulario: {
      descripcion: 'Cierra el formulario de visita/llamada abierto SIN guardar los cambios.',
      parametros: obj({}),
      etiqueta: () => 'Cerrando el formulario sin guardar',
      ejecutar: async () => { if (hojaAbierta('sh-form')) cerrarFormulario(); return {ok: true}; },
    },
    ver_registro: {
      descripcion: 'Abre el detalle de una visita, llamada o precio dado por su id (con su historial de cambios).',
      parametros: obj({id: {type: 'string'}}, ['id']),
      etiqueta: () => 'Abriendo el registro',
      ejecutar: async a => {
        if (estadoFormularioRobot()) return {ok: false, error: FORM_ABIERTO};
        try { await api('/actividad/' + encodeURIComponent(a.id)); } catch (e) { return {ok: false, error: e.message}; }
        await verActividad(a.id);
        return {ok: true};
      },
    },
    buscar_precios: {
      descripcion: 'En Precios, busca artículos por referencia o descripción. Por defecto muestra material con stock disponible y precio igual o superior al último coste; incluir_sin_stock=true también muestra los demás. Los vinilos de corte muestran precios de venta por Zaragoza y fuera, sin IVA ni portes. Con codigo_cliente muestra su precio (vacío = sin cliente).',
      parametros: obj({texto: {type: 'string'}, codigo_cliente: {type: 'string'}, incluir_sin_stock: {type: 'boolean'}}, ['texto']),
      etiqueta: a => `Buscando «${a.texto}» en Precios`,
      ejecutar: async a => {
        if (estadoFormularioRobot()) return {ok: false, error: FORM_ABIERTO};
        if (a.codigo_cliente !== undefined) { precioCliente = a.codigo_cliente ? await clienteRobot(a.codigo_cliente) : null; pintarClientePrecios(); }
        if (a.incluir_sin_stock !== undefined) {
          incluirSinStockPrecios = !!a.incluir_sin_stock;
          document.getElementById('pre-stock-toggle').textContent = incluirSinStockPrecios ? 'Ver solo con stock' : 'Ver también sin stock';
        }
        if (vistaActualRobot() !== 'precios') await irVistaRobot('precios');
        const el = document.getElementById('pre-q');
        await bot().escribir(el, a.texto, {eventos: false});
        await buscarPrecios();
        return {ok: true, cliente: precioCliente ? precioCliente.nombre : '', resultados: ULTIMOS_ARTICULOS.length + ULTIMOS_VINILOS.length,
                articulos: ULTIMOS_ARTICULOS.slice(0, 8).map(x => ({referencia: x.referencia, descripcion: x.descripcion,
                  precio_cliente: x.aplicable ? x.aplicable.precio : null, especial_hasta: x.aplicable && x.aplicable.hasta || '', tarifas: x.tarifas.map(t => t.precio)})),
                tarifas_vinilo: ULTIMOS_VINILOS.slice(0, 8)};
      },
    },
    apuntar_precio_dado: {
      descripcion: 'Apunta el precio que el comercial le ha dado al cliente elegido en Precios (seguimiento de precios). Solo si el usuario lo pide.',
      parametros: obj({referencia: {type: 'string'}, precio: {type: 'number', description: 'En euros'}, nota: {type: 'string'},
        confirmar_precio_bajo: {type: 'boolean', description: 'Solo si el usuario ha confirmado apuntarlo aunque esté por debajo del margen mínimo'}}, ['referencia', 'precio']),
      etiqueta: a => `Apuntando precio dado: ${a.referencia} a ${a.precio} €`,
      ejecutar: async a => {
        if (!precioCliente || !precioCliente.codigo) return {ok: false, error: 'Primero elige el cliente en Precios (buscar_precios con codigo_cliente).'};
        if (!(Number(a.precio) > 0)) return {ok: false, error: 'Precio no válido.'};
        let art = ULTIMOS_ARTICULOS.find(x => x.referencia === a.referencia);
        if (!art) { const d = await api(`/articulos?q=${encodeURIComponent(a.referencia)}`); art = d.articulos.find(x => x.referencia === a.referencia); }
        if (!art) return {ok: false, error: `No encuentro la referencia ${a.referencia}.`};
        let r;
        try {
          r = await api('/precios_dados', {method: 'POST', body: JSON.stringify({cod_cliente: precioCliente.codigo, cliente: precioCliente.nombre,
            referencia: art.referencia, descripcion: art.descripcion, precio: Number(a.precio), nota: a.nota || '', confirmar_precio_bajo: !!a.confirmar_precio_bajo})});
        } catch (e) {
          if (e.status === 409 && e.message.startsWith('PRECIO_BAJO|')) return {ok: false, error: e.message.slice(12) + ' Pregunta al usuario y, si confirma, repite con confirmar_precio_bajo=true.'};
          return {ok: false, error: e.message};
        }
        return {ok: true, mensaje: `Apuntado: ${art.descripcion} a ${a.precio} € para ${precioCliente.nombre}.` + (r.correo === false ? ' (El aviso por correo no se ha podido enviar.)' : ' Se ha avisado por correo a Lucía y Carolina.')};
      },
    },
    programar_visita: {
      descripcion: 'Programa una visita, reunión o llamada para un día (planificar la semana). No cuenta como hecha hasta que se confirma. Solo si el usuario lo pide.',
      parametros: obj({codigo_cliente: {type: 'string'}, nombre_cliente: {type: 'string', description: 'Si no está en Pirineos'},
        fecha: {type: 'string', description: 'AAAA-MM-DD'}, hora: {type: 'string', description: 'HH:MM (opcional)'},
        tipo: {type: 'string', enum: ['VISITA', 'REUNION', 'LLAMADA']}, objetivo: {type: 'string'}}, ['fecha']),
      etiqueta: a => `Programando ${String(a.tipo || 'visita').toLowerCase()} el ${fechaCorta(a.fecha)}`,
      ejecutar: async a => {
        const c = await clienteRobot(a.codigo_cliente, a.nombre_cliente) || (FICHA && vistaActualRobot() === 'ficha' ? clienteFicha() : null);
        if (!c) return {ok: false, error: 'Indica el cliente (codigo_cliente).'};
        try {
          await api('/programar', {method: 'POST', body: JSON.stringify({cod_cliente: c.codigo, cliente: c.nombre, poblacion: c.poblacion || '',
            fecha: a.fecha, hora: a.hora || '', tipo: a.tipo || 'VISITA', objetivo: a.objetivo || ''})});
        } catch (e) { return {ok: false, error: e.message}; }
        if (['hoy', 'agenda'].includes(vistaActualRobot())) mostrarVista();
        return {ok: true, mensaje: `Programado con ${c.nombre} el ${a.fecha}${a.hora ? ' a las ' + a.hora : ''}.`};
      },
    },
    apuntar_incidencia: {
      descripcion: 'Apunta una incidencia en el cliente abierto en la ficha (problema de pago, SAT no resuelto o no pagado, queja...). Solo si el usuario lo pide.',
      parametros: obj({tipo: {type: 'string', enum: Object.keys(TIPOS_INC)}, detalle: {type: 'string'}}, ['tipo', 'detalle']),
      etiqueta: a => `Apuntando incidencia: ${TIPOS_INC[a.tipo] || a.tipo}`,
      ejecutar: async a => {
        if (!FICHA || vistaActualRobot() !== 'ficha') return {ok: false, error: 'Abre antes la ficha del cliente (abrir_ficha_cliente).'};
        try {
          await api('/incidencias', {method: 'POST', body: JSON.stringify({cod_cliente: FICHA.cliente.codigo, cliente: FICHA.cliente.nombre, tipo: a.tipo, detalle: a.detalle})});
        } catch (e) { return {ok: false, error: e.message}; }
        CLIENTES = null; clientesCargando = null; CONTROL = null;
        await cargarFicha(FICHA.cliente.codigo);
        return {ok: true, mensaje: 'Incidencia apuntada en ' + FICHA.cliente.nombre};
      },
    },
    ver_agenda: {
      descripcion: 'Abre la Agenda en modo día, semana o mes en torno a una fecha (AAAA-MM-DD; por defecto hoy).',
      parametros: obj({modo: {type: 'string', enum: ['dia', 'semana', 'mes']}, fecha: {type: 'string'}}),
      etiqueta: a => `Abriendo la agenda (${a.modo || modoAg})`,
      ejecutar: async a => {
        if (estadoFormularioRobot()) return {ok: false, error: FORM_ABIERTO};
        if (vistaActualRobot() !== 'agenda') await irVistaRobot('agenda');
        if (a.fecha) document.getElementById('ag-fecha').value = a.fecha;
        if (a.modo) { modoAg = a.modo; ['dia','semana','mes'].forEach(x => document.getElementById('ag-' + x).classList.toggle('on', x === a.modo)); }
        await cargarAgenda();
        return {ok: true, registros: AGENDA_REGS.length};
      },
    },
    ruta_cerca: {
      descripcion: 'Abre Ruta con los clientes cercanos a un cliente (codigo_cliente) o a la ubicación del móvil (sin código), dentro de un radio.',
      parametros: obj({codigo_cliente: {type: 'string'}, radio_km: {type: 'number', enum: [10, 25, 50, 100]}}),
      etiqueta: () => 'Buscando clientes cerca',
      ejecutar: async a => {
        if (estadoFormularioRobot()) return {ok: false, error: FORM_ABIERTO};
        if (a.radio_km) RUTA.radio = Number(a.radio_km);
        if (a.codigo_cliente) { RUTA.origen = 'cliente'; RUTA.cliente = await clienteRobot(a.codigo_cliente); }
        else { RUTA.origen = 'gps'; RUTA.pos = null; }
        ['gps', 'cli'].forEach(x => document.getElementById('ruta-o-' + x).classList.toggle('on', (RUTA.origen === 'gps') === (x === 'gps')));
        if (vistaActualRobot() !== 'ruta') await irVistaRobot('ruta'); else await cargarRuta();
        await esperarA(() => !cargando(), 25000);
        return {ok: true, candidatos: (RUTA.candidatos || []).slice(0, 15).map(c => ({codigo: c.codigo, nombre: c.nombre, km: c.km, motivos: c.motivos}))};
      },
    },
    marcar_seguimiento_hecho: {
      descripcion: 'Marca como hecho el seguimiento pendiente de una visita o llamada (por su id). Solo si el usuario lo pide.',
      parametros: obj({id: {type: 'string'}}, ['id']),
      etiqueta: () => 'Marcando el seguimiento como hecho',
      ejecutar: async a => {
        try { await api(`/actividad/${encodeURIComponent(a.id)}/seguimiento_hecho`, {method: 'POST'}); } catch (e) { return {ok: false, error: e.message}; }
        if (vistaActualRobot() === 'hoy') cargarHoy();
        return {ok: true};
      },
    },
  };
}
function vistaActualRobot() { return (location.hash || '#hoy').slice(1).split('/')[0] || 'hoy'; }

// ===================================================================== VISITAS PROGRAMADAS
// Se programan para preparar la semana; el día que toca se confirman («Hecha» abre la visita para
// poner las horas reales y lo hablado), se cambian de día o se cancelan.
async function programarVisita(cliente, fecha) {
  const c = cliente || await new Promise(res => elegirCliente(res));
  if (!c) return;
  const manana = isoDe(new Date(Date.now() + 864e5));
  const r = await pedirTexto(`Programar con ${c.nombre}\nTipo, día, hora (opcional) y objetivo:`,
    {opciones: ['Visita', 'Reunión', 'Llamada'], fecha: true, valorFecha: fecha && fecha >= hoyISO() ? fecha : manana, texto: '', placeholder: 'Objetivo (opcional): presentar producto, cerrar oferta...'});
  if (!r) return;
  if (!r.fecha) { await appAlert('Elige el día.', {type: 'error'}); return; }
  const tipo = {Visita: 'VISITA', 'Reunión': 'REUNION', Llamada: 'LLAMADA'}[r.opcion] || 'VISITA';
  const ok = await conCarga(() => api('/programar', {method: 'POST', body: JSON.stringify({cod_cliente: c.codigo, cliente: c.nombre, poblacion: c.poblacion || '',
    fecha: r.fecha, hora: r.hora, tipo, objetivo: r.texto})}));
  if (ok) { await appAlert(`Programada para el ${fechaLarga(r.fecha)}${r.hora ? ' a las ' + r.hora : ''}. La verás en Agenda y ese día en Hoy.`, {type: 'success'}); mostrarVista(); }
}
async function confirmarProgramada(id) {
  const d = await conCarga(() => api('/actividad/' + encodeURIComponent(id)));
  if (!d) return;
  const r = {...d.registro};
  if (r.FECHA > hoyISO()) r.FECHA = hoyISO();          // se hace hoy aunque estuviera para otro día
  if (r.FECHA < hoyISO() && !(await appConfirm(`Estaba programada para el ${fechaLarga(r.FECHA)}. ¿La hiciste ese día? (Si fue hoy, pulsa «Fue hoy»)`, {okText: 'Ese día', cancelText: 'Fue hoy'}))) r.FECHA = hoyISO();
  completarVisita(r);
}
async function moverProgramada(id) {
  const d = await conCarga(() => api('/actividad/' + encodeURIComponent(id)));
  if (!d) return;
  const r = await pedirTexto(`Cambiar el día de ${d.registro.SUBTIPO || 'la visita'} con ${d.registro.CLIENTE}`,
    {fecha: true, valorFecha: d.registro.FECHA >= hoyISO() ? d.registro.FECHA : hoyISO(), valorHora: d.registro.HORA_INICIO, texto: d.registro.MOTIVO, placeholder: 'Objetivo (opcional)'});
  if (!r || !r.fecha) return;
  const ok = await conCarga(() => api('/programadas/' + encodeURIComponent(id), {method: 'PUT', body: JSON.stringify({fecha: r.fecha, hora: r.hora, objetivo: r.texto})}));
  if (ok) mostrarVista();
}
async function cancelarProgramada(id) {
  const motivo = await pedirTexto('¿Por qué se cancela? (opcional)', {estructurado: true, texto: '', placeholder: 'Ej.: el cliente no puede, se hará por teléfono...'});
  if (!motivo) return;
  const ok = await conCarga(() => api(`/programadas/${encodeURIComponent(id)}/cancelar`, {method: 'POST', body: JSON.stringify({motivo: motivo.texto})}));
  if (ok) mostrarVista();
}
function pintarProgramadasHoy(lista, hoy) {
  const deHoy = lista.filter(r => r.FECHA === hoy), atrasadas = lista.filter(r => r.FECHA < hoy);
  const prox = lista.filter(r => r.FECHA > hoy && r.FECHA <= isoDe(new Date(Date.now() + 6 * 864e5)));
  const tarjeta = r => `<div class="card borde-azul">
      <div class="row between" style="align-items:flex-start;"><span class="t-strong">${esc(r.CLIENTE)}</span><span class="badge prog">${esc(r.SUBTIPO || 'Visita')}${r.HORA_INICIO ? ' · ' + esc(r.HORA_INICIO) : ''}</span></div>
      <div class="t-small">${r.FECHA !== hoy ? fechaLarga(r.FECHA) : 'Hoy'}${YO.permisos.ver_todos ? ' · ' + esc(r.COMERCIAL) : ''}${r.MOTIVO ? ' · ' + esc(r.MOTIVO) : ''}</div>
      ${puedeEditar(r) ? `<div class="row wrap" style="gap:6px; margin-top:10px;">
        <button class="btn btn-primary btn-sm" onclick="confirmarProgramada('${esc(r.ID)}')">&#10003; Hecha</button>
        <button class="btn btn-ghost btn-sm" onclick="moverProgramada('${esc(r.ID)}')">Cambiar día</button>
        <button class="btn btn-ghost btn-sm" onclick="cancelarProgramada('${esc(r.ID)}')">Cancelar</button>
        ${r.COD_CLIENTE ? `<button class="btn btn-ghost btn-sm" onclick="abrirFicha('${esc(r.COD_CLIENTE)}')">Preparar</button>` : ''}</div>` : ''}</div>`;
  document.getElementById('hoy-programadas').innerHTML =
    (atrasadas.length ? seccion('Programadas sin confirmar', '<div class="t-small" style="margin:-4px 2px 8px;">¿Se hicieron? Confírmalas o cámbialas de día.</div>' + atrasadas.map(tarjeta).join(''), atrasadas.length) : '') +
    seccion('Programado para hoy', deHoy.length ? deHoy.map(tarjeta).join('') : '<div class="empty" style="padding:10px;">Nada programado para hoy. <a style="color:var(--accent)" onclick="programarVisita()">Programar</a></div>', deHoy.length) +
    (prox.length ? `<div class="card click" onclick="modoAgenda('semana'); irA('agenda')"><div class="row between"><span class="t-strong">Próximos días</span><span class="t-small">ver semana &rsaquo;</span></div>
      <div class="t-small">${prox.slice(0, 4).map(r => `${fechaCorta(r.FECHA)} ${esc(r.CLIENTE)}`).join(' · ')}${prox.length > 4 ? ` y ${prox.length - 4} más` : ''}</div></div>` : '');
}

// ===================================================================== SEGUIMIENTO (precios dados y ofertas)
const ESTADOS_PRECIO_TXT = {'': 'Pendiente de respuesta', PENDIENTE: 'Pendiente de respuesta', ACEPTADO: 'Aceptado (pendiente de pedido)', COMPRADO: 'Ha comprado', NO_INTERESA: 'No le interesa'};
let SEG = null, SEG_FICHA = null, SEG_FICHA_COD = '';
const TIPOS_SEG = [['todo', 'Todo'], ['precio', 'Precios dados'], ['oferta', 'Ofertas'], ['oportunidad', 'Oportunidades de venta']];
const LINEAS_SEG = [['todas', 'Todas'], ['Maquinaria', 'Maquinaria'], ['Consumibles', 'Consumibles']];
// Estados de la lista. Cada tarjeta cae en uno: precios dados, ofertas pedidas en visita, ofertas de la oficina
// (los productos comprados de una oferta van a «Compra» y el resto se queda en su estado) y oportunidades del SAT.
const GRUPOS_SEG = [['todas', 'Todas'], ['elaborar', 'Pendientes de elaborar'], ['enviadas', 'Enviadas'], ['compra', 'Compra'], ['perdida', 'Perdidas'], ['anulada', 'Anuladas']];
const TIEMPOS_SEG = [['todas', 'Todas'], ['semana', 'Esta semana'], ['mes', 'Este mes'], ['caducadas', 'Caducadas']];
const GRUPO_PRECIO = {PENDIENTE: 'enviadas', ACEPTADO: 'enviadas', COMPRADO: 'compra', NO_INTERESA: 'perdida'};
const GRUPO_OFERTA = {ELABORAR: 'elaborar', ENVIADA: 'enviadas', ENTREGADA: 'enviadas', COMPRA: 'compra', PERDIDA: 'perdida', ANULADA: 'anulada'};
const GRUPO_OPORTUNIDAD = {NUEVA: 'elaborar', CONTACTADO: 'elaborar', 'OFERTA ENVIADA': 'enviadas', GANADA: 'compra', PERDIDA: 'perdida', DESCARTADA: 'anulada'};
// Filtros de cada lista: la pantalla «Ofertas» de la barra ('seg') y la pestaña de la ficha del cliente ('fseg').
const FILTROS_SEG = {seg: {estado: 'todas', tiempo: 'todas', tipo: 'todo', linea: 'todas', q: ''}, fseg: {estado: 'todas', tiempo: 'todas', tipo: 'todo', linea: 'todas', q: ''}};
const tagSeg = t => `<div class="tag-seg">${t}</div>`;
// «pendientes» (desde Hoy): lo que haya por elaborar o, si no hay nada, lo enviado.
function irSeguimiento(estado = 'todas', tipo = 'todo') {
  if (estado === 'pendientes') estado = SEG && elementosSeguimiento(SEG).some(x => x.grupo === 'elaborar' && (tipo === 'todo' || x.tipo === tipo)) ? 'elaborar' : 'enviadas';
  Object.assign(FILTROS_SEG.seg, {estado, tiempo: 'todas', tipo, linea: 'todas', q: ''});
  const i = document.getElementById('seg-q'); if (i) i.value = '';
  if (location.hash === '#seguimiento') pintarSeg('seg'); else irA('seguimiento');
}
// Buscador, estado (con cuántos hay), tiempo (solo en Enviadas), línea y tipo.
function htmlFiltrosSeg(ctx) {
  const f = FILTROS_SEG[ctx];
  return `<div class="buscador"><svg viewBox="0 0 24 24" fill="none" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
      <input type="search" id="${ctx}-q" placeholder="Cliente, producto, referencia, nº de oferta..." value="${esc(f.q)}" oninput="FILTROS_SEG.${ctx}.q = this.value; pintarSeg('${ctx}')"></div>
    <div class="filtros-chips" id="${ctx}-estados" style="margin-top:10px;"></div>
    <div class="filtros-chips" id="${ctx}-tiempos" style="margin-top:0;"></div>
    <div class="seg" style="margin-top:6px;" id="${ctx}-lineas"></div>
    <div class="filtros-chips" id="${ctx}-filtros"></div>`;
}
async function cargarSeguimiento() {
  const cont = document.getElementById('seg-lista'), ctl = document.getElementById('seg-controles');
  if (!ctl.innerHTML) ctl.innerHTML = htmlFiltrosSeg('seg');
  if (!SEG) {
    cont.innerHTML = '<div class="empty">Cargando...</div>';
    const com = filtroComercial('seg-comercial');
    try { SEG = await api('/seguimiento' + (com ? '?comercial=' + encodeURIComponent(com) : '')); }
    catch (e) { cont.innerHTML = `<div class="aviso">${esc(e.message)}</div>`; return; }
  }
  pintarSeg('seg');
}
// Lo mismo, solo de este cliente (todos sus códigos), en la ficha.
async function cargarSegFicha() {
  const cod = FICHA.cliente.codigo, cont = document.getElementById('fseg-lista');
  if (!SEG_FICHA || SEG_FICHA_COD !== cod) {
    cont.innerHTML = '<div class="empty">Cargando...</div>';
    try { SEG_FICHA = await api('/seguimiento?cliente=' + encodeURIComponent(cod)); SEG_FICHA_COD = cod; }
    catch (e) { cont.innerHTML = `<div class="aviso">${esc(e.message)}</div>`; return; }
  }
  pintarSeg('fseg');
}
// Después de cambiar un estado: recarga la lista que esté a la vista.
function refrescarSeg() {
  SEG = null;
  if (document.getElementById('fseg-lista') && location.hash.startsWith('#ficha')) { SEG_FICHA = null; cargarSegFicha(); }
  else { SEG_FICHA = null; cargarSeguimiento(); }
}
const buscarOfertaSeg = id => (SEG_FICHA && SEG_FICHA.ofertas.find(x => x.id === id)) || (SEG && SEG.ofertas.find(x => x.id === id));
const validezSeg = () => (SEG || SEG_FICHA || {}).validez_dias || 30;
const textoSeg = partes => norm(partes.filter(Boolean).join(' '));
const diasDesde = iso => iso ? Math.floor((new Date(hoyISO()) - new Date(String(iso).slice(0, 10))) / 864e5) : 0;
function inicioSemanaISO() { const d = new Date(); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return isoDe(d); }
const inicioMesISO = () => hoyISO().slice(0, 8) + '01';
// Una sola lista con todo lo que hay que cerrar con un cliente. Cada elemento: tipo, grupo (estado de la lista),
// línea (Maquinaria / Consumibles; vacía si no se sabe), fecha, si está caducado y el texto para el buscador.
// En la ficha salen todas las ofertas del cliente.
function elementosSeguimiento(S, todasLasOfertas = false) {
  const el = [], val = (S.validez_dias || 30);
  const meter = x => { x.abierto = x.grupo === 'elaborar' || x.grupo === 'enviadas'; x.caducada = x.grupo === 'enviadas' && diasDesde(x.fecha) > val; el.push(x); };
  S.precios.forEach(p => meter({tipo: 'precio', grupo: GRUPO_PRECIO[p.estado_precio] || 'enviadas', fecha: p.FECHA, linea: p.linea || '',
    texto: textoSeg([p.CLIENTE, p.COD_CLIENTE, p.DESCRIPCION, p.PRODUCTOS, p.COMERCIAL, p.OBSERVACIONES]), html: () => htmlPrecioSeg(p)}));
  (S.pedidas || []).filter(r => !r.oferta_oficina).forEach(r => meter({tipo: 'oferta', grupo: GRUPO_OFERTA[r.estado_pedida] || 'elaborar', fecha: r.FECHA, linea: r.linea || '',
    texto: textoSeg([r.CLIENTE, r.COD_CLIENTE, r.PRODUCTOS, r.NECESIDADES, r.COMERCIAL, r.OBSERVACIONES]), html: () => htmlPedidaSeg(r)}));
  S.ofertas.filter(o => todasLasOfertas || YO.permisos.ver_todos || o.mio || o.pedida).forEach(o => {
    const base = {tipo: 'oferta', fecha: o.fecha, linea: o.tipo || '',
      texto: textoSeg([o.cliente, o.codigo, o.numero, o.tipo, o.categoria, o.comercial, (o.seguimiento || {}).nota, ...o.lineas.map(l => l.texto)])};
    const n = o.lineas.filter(l => l.comprada).length;
    if (n) meter({...base, grupo: 'compra', html: () => htmlOfertaSeg(o, 'compra')});
    if (n < o.lineas.length || !o.lineas.length) meter({...base, grupo: GRUPO_OFERTA[o.estado_resto] || 'enviadas', html: () => htmlOfertaSeg(o, 'resto')});
  });
  (S.oportunidades || []).forEach(o => meter({tipo: 'oportunidad', grupo: GRUPO_OPORTUNIDAD[o.estado] || 'elaborar', fecha: o.fecha, linea: '',
    texto: textoSeg([o.cliente_nombre, o.codigo, o.poblacion, o.maquina, o.detalle, o.tecnico, o.comercial, o.nota]), html: () => htmlOportunidad(o, tagSeg('Oportunidad de venta · SAT'))}));
  return el;
}
function enTiempo(x, t) {
  if (t === 'semana') return (x.fecha || '') >= inicioSemanaISO();
  if (t === 'mes') return (x.fecha || '') >= inicioMesISO();
  if (t === 'caducadas') return x.caducada;
  return true;
}
function pintarSeg(ctx) {
  const S = ctx === 'fseg' ? SEG_FICHA : SEG, f = FILTROS_SEG[ctx], cont = document.getElementById(ctx + '-lista');
  if (!S || !cont) return;
  const palabras = norm(f.q).split(/\s+/).filter(Boolean);
  const todos = elementosSeguimiento(S, ctx === 'fseg').filter(x => palabras.every(w => x.texto.includes(w)));
  const deLinea = todos.filter(x => f.linea === 'todas' || x.linea === f.linea);
  const deTipo = deLinea.filter(x => f.tipo === 'todo' || x.tipo === f.tipo);
  const chip = (activo, onclick, texto) => `<button class="chip ${activo ? 'on' : ''}" onclick="${onclick}">${texto}</button>`;
  document.getElementById(ctx + '-estados').innerHTML = GRUPOS_SEG.map(([k, n]) =>
    chip(f.estado === k, `FILTROS_SEG.${ctx}.estado = '${k}'; FILTROS_SEG.${ctx}.tiempo = 'todas'; pintarSeg('${ctx}')`,
      `${n} (${k === 'todas' ? deTipo.length : deTipo.filter(x => x.grupo === k).length})`)).join('');
  const delEstado = deTipo.filter(x => f.estado === 'todas' || x.grupo === f.estado);
  // Enviadas: además, por tiempo (enviadas esta semana, este mes o caducadas: más de los días de validez sin respuesta).
  const tiempos = document.getElementById(ctx + '-tiempos');
  if (f.estado !== 'enviadas') f.tiempo = 'todas';
  tiempos.innerHTML = f.estado === 'enviadas' ? '<span class="t-small" style="align-self:center; margin-right:2px;">Enviadas:</span>' + TIEMPOS_SEG.map(([k, n]) =>
    chip(f.tiempo === k, `FILTROS_SEG.${ctx}.tiempo = '${k}'; pintarSeg('${ctx}')`, `${n} (${delEstado.filter(x => enTiempo(x, k)).length})`)).join('') : '';
  const visibles = delEstado.filter(x => enTiempo(x, f.tiempo));
  document.getElementById(ctx + '-lineas').innerHTML = LINEAS_SEG.map(([k, n]) =>
    `<button class="${f.linea === k ? 'on' : ''}" onclick="FILTROS_SEG.${ctx}.linea = '${k}'; pintarSeg('${ctx}')">${n}</button>`).join('');
  const paraTipos = todos.filter(x => (f.linea === 'todas' || x.linea === f.linea) && (f.estado === 'todas' || x.grupo === f.estado) && enTiempo(x, f.tiempo));
  document.getElementById(ctx + '-filtros').innerHTML = TIPOS_SEG.map(([k, n]) =>
    chip(f.tipo === k, `FILTROS_SEG.${ctx}.tipo = '${k}'; pintarSeg('${ctx}')`, `${n} (${k === 'todo' ? paraTipos.length : paraTipos.filter(x => x.tipo === k).length})`)).join('');
  const l = visibles.slice().sort((a, b) => (b.fecha || '').localeCompare(a.fecha || ''));
  const avisos = f.tipo === 'todo' || f.tipo === 'oferta' ? (S.avisos_ofertas || []).map(a => `<div class="aviso">${esc(a)}</div>`).join('') : '';
  const sinLinea = f.linea === 'todas' ? 0 : todos.filter(x => !x.linea && (f.tipo === 'todo' || x.tipo === f.tipo) && (f.estado === 'todas' || x.grupo === f.estado)).length;
  const notaLinea = sinLinea ? `<div class="t-small" style="margin:6px 2px 10px;">${sinLinea} sin clasificar (ofertas pedidas en visita antes de indicar la línea u oportunidades del SAT): solo salen en «Todas».</div>` : '';
  const notaCaducadas = f.estado === 'enviadas' && f.tiempo === 'caducadas' ? `<div class="t-small" style="margin:6px 2px 10px;">Enviadas hace más de ${validezSeg()} días (validez de las ofertas) sin compra ni respuesta.</div>` : '';
  const MAX = 300;
  cont.innerHTML = avisos + notaLinea + notaCaducadas + (l.length ? l.slice(0, MAX).map(x => x.html()).join('') +
      (l.length > MAX ? `<div class="empty">${l.length - MAX} más: usa el buscador o los filtros.</div>` : '')
    : '<div class="empty">No hay nada con estos filtros.</div>');
}
function pintarSeguimiento() { pintarSeg('seg'); }
// Estados de una oferta pedida en visita: Pendiente de elaborar (sola, hasta que la oficina la hace; entonces pasa
// sola a Enviada), Enviada, Compra, Perdida y Anulada (pedida por error). Se pueden cambiar siempre a mano.
// Las ofertas de la oficina tienen Enviada, Perdida y Anulada, y la compra va por producto.
const ESTADOS_PEDIDA_UI = [['ELABORAR', 'Pendiente de elaborar'], ['ENVIADA', 'Enviada'], ['ENTREGADA', 'Entregada en visita'], ['COMPRA', 'Compra'], ['PERDIDA', 'Perdida'], ['ANULADA', 'Anulada']];
const ESTADOS_OFICINA_UI = [['ENVIADA', 'Enviada'], ['PERDIDA', 'Perdida'], ['ANULADA', 'Anulada']];
const ESTADOS_OFERTA_TXT = Object.fromEntries(ESTADOS_PEDIDA_UI);
const ABIERTAS_OFERTA = ['ELABORAR', 'ENVIADA'];
const COLOR_OFERTA = {ELABORAR: ['ambar', 'warn'], ENVIADA: ['azul', 'prog'], ENTREGADA: ['verde', 'ok'], COMPRA: ['verde', 'ok'], PERDIDA: ['gris', ''], ANULADA: ['gris', '']};
// Fila con los estados: el actual marcado; tocar otro lo cambia (pide una nota; para anular, obligatoria).
function chipsEstadoOferta(actual, alPulsar, estados = ESTADOS_PEDIDA_UI, titulo = 'Estado:') {
  return `<div class="t-small" style="margin-top:10px;">${titulo}</div><div class="chips" style="margin-top:4px;">${estados.map(([k, n]) =>
    `<button class="chip ${k === actual ? 'on' : ''}" ${k === actual ? 'disabled' : `onclick="${alPulsar(k)}"`}>${n}</button>`).join('')}</div>`;
}
const placeholderEstado = e => e === 'ANULADA' ? 'Obligatorio: por qué se anula (se pidió por error, duplicada...)'
  : e === 'PERDIDA' ? 'Motivo: precio, competencia, ya no lo necesita...' : 'Opcional';
async function pedirNotaEstado(estado) {
  const r = await pedirTexto(`Cambiar a «${ESTADOS_OFERTA_TXT[estado]}». ${estado === 'ANULADA' ? 'Motivo:' : 'Nota (opcional):'}`,
    {estructurado: true, texto: '', placeholder: placeholderEstado(estado)});
  if (r && estado === 'ANULADA' && !(r.texto || '').trim()) { await appAlert('Para anular hay que decir por qué (se pidió por error...).', {type: 'error'}); return null; }
  return r;
}
function htmlPedidaSeg(r) {
  const est = r.estado_pedida, [color, badge] = COLOR_OFERTA[est] || COLOR_OFERTA.ELABORAR;
  return `<div class="card borde-${color}">${tagSeg('Presupuesto solicitado en ' + (r.TIPO === 'LLAMADA' ? 'llamada' : 'visita') + (r.linea ? ' · ' + r.linea.toLowerCase() : ''))}
    <div class="row between" style="align-items:flex-start;"><span class="t-strong">${r.COD_CLIENTE ? `<a style="color:#fff" onclick="abrirFicha('${esc(r.COD_CLIENTE)}')">${esc(r.CLIENTE)}</a>` : esc(r.CLIENTE)}</span><span class="badge ${badge}">${esc(ESTADOS_OFERTA_TXT[est] || est)}</span></div>
    <div class="t-txt">${esc([productosDe(r.PRODUCTOS).join('; '), r.NECESIDADES].filter(Boolean).join(' — '))}</div>
    ${r.OFERTA_ENTREGADA ? `<div class="t-small" style="margin-top:5px;color:#86efac;">Oferta genérica entregada: ${esc(r.OFERTA_ENTREGADA)} · ${fechaCorta(r.OFERTA_ENTREGADA_FECHA || r.FECHA)}</div>` : ''}
    <div class="t-small" style="margin-top:4px;">${fechaCorta(r.FECHA)} (hace ${r.dias} días)${YO.permisos.ver_todos ? ' · ' + esc(r.COMERCIAL) : ''}</div>
    ${est === 'ELABORAR' ? '<div class="t-small" style="margin-top:4px;">Avisada a la oficina y todavía sin hacer en Generación de ofertas. Pasa sola a «Enviada» cuando la hagan.</div>' : ''}
    ${puedeEditar(r) ? chipsEstadoOferta(est, k => `estadoPedida('${esc(r.ID)}','${k}')`) : ''}
    <div class="row wrap" style="gap:6px; margin-top:10px;"><button class="btn btn-ghost btn-sm" onclick="verActividad('${esc(r.ID)}')">Ver ${r.TIPO === 'LLAMADA' ? 'llamada' : 'visita'}</button></div></div>`;
}
async function estadoPedida(id, estado) {
  const r = await pedirNotaEstado(estado);
  if (!r) return;
  const ok = await conCarga(() => api(`/actividad/${encodeURIComponent(id)}/oferta_pedida`, {method: 'POST', body: JSON.stringify({estado, nota: r.texto})}));
  if (ok) refrescarSeg();
}
function htmlPrecioSeg(p) {
  const est = p.estado_precio, color = {PENDIENTE: 'ambar', ACEPTADO: 'azul', COMPRADO: 'verde', NO_INTERESA: 'gris'}[est];
  const badge = {PENDIENTE: 'warn', ACEPTADO: 'prog', COMPRADO: 'ok', NO_INTERESA: ''}[est];
  const c = p.compra_pirineos;
  return `<div class="card borde-${color}">${tagSeg('Precio dado')}
    <div class="row between" style="align-items:flex-start;"><span class="t-strong">${esc(p.CLIENTE)}</span><span class="badge ${badge}">${esc(ESTADOS_PRECIO_TXT[est])}</span></div>
    <div class="t-txt">${esc(p.DESCRIPCION || '')} <span class="t-small">ref. ${esc(p.PRODUCTOS)}</span></div>
    <div class="t-small" style="margin-top:4px;">Precio dado <b style="color:#fff">${eur(p.IMPORTE)}</b> · ${fechaCorta(p.FECHA)} (hace ${p.dias} días)${YO.permisos.ver_todos ? ' · ' + esc(p.COMERCIAL) : ''}</div>
    ${c ? `<div class="t-small" style="margin-top:4px; color:#86efac;">Comprado el ${fechaCorta(c.fecha)} a ${eur(c.precio)} (${Number(c.cantidad).toLocaleString('es-ES')} uds., según Pirineos)</div>` : ''}
    ${p.OBSERVACIONES ? `<div class="t-small" style="margin-top:4px;">${esc(p.OBSERVACIONES)}</div>` : ''}
    ${!c && est !== 'COMPRADO' && est !== 'NO_INTERESA' && p.FECHA_SEGUIMIENTO ? `<div class="t-small" style="margin-top:4px;">Volver a preguntar: ${fechaCorta(p.FECHA_SEGUIMIENTO)}</div>` : ''}
    ${!c && puedeEditar(p) ? `<div class="row wrap" style="gap:6px; margin-top:10px;">
      ${est !== 'COMPRADO' ? `<button class="btn btn-primary btn-sm" onclick="estadoPrecio('${esc(p.ID)}','COMPRADO')">Ha comprado</button>` : ''}
      ${est === 'PENDIENTE' ? `<button class="btn btn-ghost btn-sm" onclick="estadoPrecio('${esc(p.ID)}','ACEPTADO')">Aceptado</button>` : ''}
      ${est !== 'NO_INTERESA' ? `<button class="btn btn-ghost btn-sm" onclick="estadoPrecio('${esc(p.ID)}','NO_INTERESA')">No le interesa</button>` : ''}
      ${est === 'PENDIENTE' || est === 'ACEPTADO' ? `<button class="btn btn-ghost btn-sm" onclick="estadoPrecio('${esc(p.ID)}','${est}', true)">Preguntar otro día</button>` : `<button class="btn btn-ghost btn-sm" onclick="estadoPrecio('${esc(p.ID)}','PENDIENTE')">Reabrir</button>`}
    </div>` : ''}
    ${YO.rol === 'master' ? `<div class="row wrap" style="gap:6px; margin-top:10px;"><button class="btn btn-danger btn-sm" onclick="anularPrecioSeg('${esc(p.ID)}')">Anular</button></div>` : ''}</div>`;
}
// Solo la cuenta master: anula un precio dado (p. ej. una prueba). No se borra: queda como ANULADO en el historial.
async function anularPrecioSeg(id) {
  if (YO.rol !== 'master') return;
  const motivo = await pedirTexto('Motivo de la anulación (el precio dado no se borra: deja de salir en las listas y queda en el historial):');
  if (!motivo) return;
  const d = await conCarga(() => api(`/actividad/${encodeURIComponent(id)}/anular`, {method: 'POST', body: JSON.stringify({motivo})}));
  if (d) refrescarSeg();
}
async function estadoPrecio(id, estado, otroDia = false) {
  const r = await pedirTexto(otroDia ? '¿Cuándo vuelves a preguntar?' : `${ESTADOS_PRECIO_TXT[estado]}. Nota (opcional):`,
    otroDia ? {fecha: true, sinHora: true, valorFecha: isoDe(new Date(Date.now() + 7 * 864e5)), texto: '', placeholder: 'Nota (opcional)'}
            : {estructurado: true, texto: '', placeholder: estado === 'NO_INTERESA' ? 'Motivo: precio, ya tiene proveedor...' : 'Opcional'});
  if (!r) return;
  const ok = await conCarga(() => api(`/precios_dados/${encodeURIComponent(id)}/estado`, {method: 'POST', body: JSON.stringify({estado, nota: r.texto, fecha_seguimiento: r.fecha || ''})}));
  if (ok) refrescarSeg();
}
// Tarjeta de una oferta de la oficina. parte = 'compra' (solo los productos comprados) o 'resto' (los demás, con
// el estado de la oferta). Si la compra es parcial, la misma oferta sale en las dos listas.
function htmlOfertaSeg(o, parte = 'resto') {
  const idx = seguirIdx(o.id);
  const total = o.lineas.length, compradas = o.lineas.filter(l => l.comprada).length, parcial = compradas > 0 && compradas < total;
  const est = parte === 'compra' ? 'COMPRA' : o.estado_resto || 'ENVIADA';
  const caducada = est === 'ENVIADA' && o.dias > validezSeg();
  const [color0, badge0] = COLOR_OFERTA[est] || COLOR_OFERTA.ENVIADA;
  const sg = o.seguimiento || {}, pd = o.pedida;
  const lineas = o.lineas.map((l, i) => ({l, i})).filter(({l}) => parte === 'compra' ? l.comprada : !l.comprada);
  const htmlLinea = ({l, i}) => {
    const c = l.compra_pirineos, m = l.marca || {};
    const precio = l.precio ? ' — ' + eur(l.precio) + (l.unidad ? ' ' + esc(l.unidad.replace('€', '')) : '') : '';
    const detalle = parte === 'compra'
      ? (m.estado === 'COMPRA' ? `marcado como comprado por ${esc(m.por || '')} el ${fechaCorta(m.fecha)}`
        : c ? `comprado el ${fechaCorta(c.fecha)} (${esc(c.documento)}, según Pirineos)` : 'comprado (marcado como ganada antes del cambio)')
      : (m.estado === 'NO' && c ? `en Pirineos parecía comprado, pero ${esc(m.por || '')} lo marcó como no comprado` : '');
    const boton = parte === 'compra'
      ? `<button class="btn btn-ghost btn-sm" onclick="marcarProductoOferta(${idx}, [${i}], '${m.estado === 'COMPRA' ? '' : 'NO'}')">Deshacer</button>`
      : `<button class="btn btn-ghost btn-sm" onclick="marcarProductoOferta(${idx}, [${i}], 'COMPRA')">&#10003; Comprado</button>`;
    return `<div class="row between" style="gap:8px; align-items:center; margin-top:6px;">
      <div style="flex:1; min-width:0;"><div class="t-small" style="color:#fff;">${parte === 'compra' ? '&#10003; ' : '• '}${esc(l.texto)}${precio}</div>
        ${detalle ? `<div class="t-small" style="${parte === 'compra' ? 'color:#86efac;' : ''}">${detalle}</div>` : ''}</div>${boton}</div>`;
  };
  return `<div class="card borde-${caducada ? 'rojo' : color0}">${tagSeg('Oferta ' + (o.tipo || '').toLowerCase() + ' de la oficina' + (parcial ? ' · compra parcial' : ''))}
    <div class="row between" style="align-items:flex-start;"><span class="t-strong">${o.codigo ? `<a style="color:#fff" onclick="abrirFicha('${esc(o.codigo)}')">${esc(o.cliente)}</a>` : esc(o.cliente)}</span>
      <span class="badge ${caducada ? 'bad' : badge0}">${esc(ESTADOS_OFERTA_TXT[est] || est)}${caducada ? ' · caducada' : ''}</span></div>
    <div class="t-small">${esc(o.tipo)}${o.categoria ? ' · ' + esc(o.categoria) : ''} · Oferta ${esc(o.numero)} del ${fechaCorta(o.fecha)} (hace ${o.dias} días)${o.comercial ? ' · ' + esc(o.comercial) : o.codigo ? '' : ' · cliente no identificado en Pirineos'}</div>
    ${parcial ? `<div class="t-small" style="margin-top:4px; color:#fde68a;">Ha comprado ${compradas} de ${total} productos. ${parte === 'compra' ? `El resto sigue en «${esc(ESTADOS_OFERTA_TXT[o.estado_resto] || o.estado_resto)}».` : 'Los comprados están en «Compra».'}</div>` : ''}
    ${lineas.map(htmlLinea).join('')}
    ${pd ? `<div class="t-small" style="margin-top:6px;">Pedida por ${esc(pd.comercial)} en la ${pd.tipo === 'LLAMADA' ? 'llamada' : 'visita'} del ${fechaCorta(pd.fecha)}${pd.que ? ': ' + esc(pd.que) : ''}</div>` : ''}
    ${sg.nota || sg.proximo ? `<div class="t-small" style="margin-top:6px;">${sg.nota ? esc(sg.nota) : ''}${sg.proximo ? ` · próximo seguimiento ${fechaCorta(sg.proximo)}` : ''} <span style="opacity:.7">(${esc(sg.por || '')})</span></div>` : ''}
    ${parte === 'resto' ? chipsEstadoOferta(est, k => `seguirOferta(${idx},'${k}')`, ESTADOS_OFICINA_UI, parcial ? 'Estado del resto de productos:' : 'Estado:') : ''}
    <div class="row wrap" style="gap:6px; margin-top:10px;">
      ${parte === 'resto' && lineas.length > 1 ? `<button class="btn btn-ghost btn-sm" onclick="marcarProductoOferta(${idx}, [${lineas.map(x => x.i).join(',')}], 'COMPRA')">&#10003; Todo comprado</button>` : ''}
      ${parte === 'resto' && est === 'ENVIADA' ? `<button class="btn btn-ghost btn-sm" onclick="seguirOferta(${idx}, null, true)">Nota / próximo seguimiento</button>` : ''}
      ${o.codigo ? `<button class="btn btn-ghost btn-sm" onclick="programarVisita({codigo:'${esc(o.codigo)}', nombre:${esc(JSON.stringify(o.cliente))}, poblacion:''})">Programar visita</button>` : ''}
    </div></div>`;
}
// Los id de las ofertas de consumibles llevan el nombre del cliente (comillas, espacios...): se pasan por posición.
const _idsOferta = [];
function seguirIdx(id) {
  let i = _idsOferta.indexOf(id);
  if (i < 0) i = _idsOferta.push(id) - 1;
  return i;
}
async function seguirOferta(idx, estado, conFecha = false) {
  const id = _idsOferta[idx];
  const o = buscarOfertaSeg(id), sg = (o && o.seguimiento) || {};
  if (!estado) estado = o ? o.estado_resto : 'ENVIADA';      // la nota no cambia el estado
  const r = conFecha
    ? await pedirTexto('Nota y fecha del próximo seguimiento:', {fecha: true, sinHora: true, valorFecha: sg.proximo || isoDe(new Date(Date.now() + 7 * 864e5)), texto: sg.nota || '', placeholder: 'Qué ha dicho, qué falta...'})
    : await pedirNotaEstado(estado);
  if (!r) return;
  const ok = await conCarga(() => api(`/ofertas/${encodeURIComponent(id)}/seguimiento`, {method: 'POST', body: JSON.stringify({estado, nota: r.texto, proximo: r.fecha || ''})}));
  if (ok) refrescarSeg();
}
// Marca productos de una oferta: 'COMPRA' (comprado), 'NO' (no comprado aunque Pirineos parezca decir que sí) o
// '' (quitar la marca a mano).
async function marcarProductoOferta(idx, indices, estado) {
  const o = buscarOfertaSeg(_idsOferta[idx]); if (!o) return;
  const claves = indices.map(i => (o.lineas[i] || {}).clave).filter(Boolean);
  if (!claves.length) return;
  const ok = await conCarga(() => api(`/ofertas/${encodeURIComponent(o.id)}/productos`, {method: 'POST', body: JSON.stringify({claves, estado})}));
  if (ok) refrescarSeg();
}
async function cargarSeguimientoHoy(com) {
  const el = document.getElementById('hoy-seguimiento');
  try {
    SEG = await api('/seguimiento' + (com ? '?comercial=' + encodeURIComponent(com) : ''));
    const pend = elementosSeguimiento(SEG).filter(x => x.abierto);
    const n = k => pend.filter(x => x.tipo === k).length, pl = (c, s, p) => `${c} ${c === 1 ? s : p}`;
    const revisar = SEG.ofertas.filter(o => ABIERTAS_OFERTA.includes(o.estado) && (o.seguimiento || {}).proximo && o.seguimiento.proximo <= hoyISO()).length;
    el.innerHTML = pend.length ? `<div class="card click borde-ambar" style="margin-top:14px;" onclick="irSeguimiento('pendientes')">
      <div class="row between"><span class="t-strong">Seguimiento: ${pend.length} pendiente${pend.length === 1 ? '' : 's'}</span><span class="t-small">ver &rsaquo;</span></div>
      <div class="t-small">${[pl(n('precio'), 'precio dado', 'precios dados'), pl(n('oferta'), 'oferta', 'ofertas'), pl(n('oportunidad'), 'oportunidad de venta', 'oportunidades de venta')].filter(x => !x.startsWith('0 ')).join(' · ')}${revisar ? ` · <b style="color:#fde68a">${revisar} para revisar hoy</b>` : ''}</div></div>` : '';
  } catch (e) { el.innerHTML = ''; }
}

// ===================================================================== AGENDA
let modoAg = 'semana', tiposAg = new Set(['VISITA','LLAMADA','PRECIO']), diaMes = '';
function modoAgenda(m) { modoAg = m; ['dia','semana','mes'].forEach(x => document.getElementById('ag-' + x).classList.toggle('on', x === m)); cargarAgenda(); }
function moverAgenda(n) {
  const el = document.getElementById('ag-fecha'); const [y,m,d] = (el.value || hoyISO()).split('-').map(Number);
  const f = new Date(y, m-1, d);
  if (modoAg === 'dia') f.setDate(f.getDate() + n); else if (modoAg === 'semana') f.setDate(f.getDate() + 7*n); else f.setMonth(f.getMonth() + n);
  el.value = isoDe(f); cargarAgenda();
}
function rangoAgenda() {
  const [y,m,d] = (document.getElementById('ag-fecha').value || hoyISO()).split('-').map(Number);
  const f = new Date(y, m-1, d);
  if (modoAg === 'dia') return [isoDe(f), isoDe(f)];
  if (modoAg === 'semana') { const lunes = new Date(f); lunes.setDate(f.getDate() - ((f.getDay() + 6) % 7)); const dom = new Date(lunes); dom.setDate(lunes.getDate() + 6); return [isoDe(lunes), isoDe(dom)]; }
  return [isoDe(new Date(y, m-1, 1)), isoDe(new Date(y, m, 0))];
}
function pintarTiposAgenda() {
  document.getElementById('ag-tipos').innerHTML = [['VISITA','Visitas'],['LLAMADA','Llamadas'],['PRECIO','Precios dados']].map(([k,t]) =>
    `<button class="chip ${tiposAg.has(k) ? 'on' : ''}" onclick="tiposAg.has('${k}') ? tiposAg.delete('${k}') : tiposAg.add('${k}'); pintarTiposAgenda(); cargarAgenda();">${t}</button>`).join('');
}
async function cargarAgenda() {
  if (!YO) return;
  const el = document.getElementById('ag-fecha'); if (!el.value) el.value = hoyISO();
  const [desde, hasta] = rangoAgenda();
  const com = filtroComercial('ag-comercial');
  const cont = document.getElementById('ag-contenido');
  cont.innerHTML = '<div class="empty">Cargando...</div>';
  let d;
  try { d = await api(`/actividad?desde=${desde}&hasta=${hasta}${com ? '&comercial=' + encodeURIComponent(com) : ''}`); }
  catch (e) { cont.innerHTML = `<div class="aviso">${esc(e.message)}</div>`; return; }
  const regs = d.registros.filter(r => r.FECHA >= desde && r.FECHA <= hasta && tiposAg.has(r.TIPO));
  AGENDA_REGS = regs;
  const titulo = modoAg === 'dia' ? fechaLarga(desde) : modoAg === 'mes'
    ? new Date(desde + 'T12:00').toLocaleDateString('es-ES', {month: 'long', year: 'numeric'}) : `${fechaCorta(desde)} – ${fechaCorta(hasta)}`;
  let html = `<h3 style="margin-top:14px;">${esc(titulo)}</h3>` + (modoAg === 'mes' ? htmlCalendario(regs, desde, hasta) : '') +
    `<div class="stats dos" style="margin-top:14px;">${resumenJornada(regs)}</div>`;
  // Visitas diarias y tiempos (visitas cerradas), por comercial y día
  try {
    const R = await api(`/resumen?desde=${desde}&hasta=${hasta}${com ? '&comercial=' + encodeURIComponent(com) : ''}`);
    if (R.dias.length) {
      const varios = YO.permisos.ver_todos;
      html += `<h3>Visitas por día y tiempos</h3>
        ${R.totales.length && modoAg !== 'dia' ? `<div class="card scroll-x"><table class="tabla"><tr><th></th><th>Días</th><th>Visitas</th><th>Por día</th><th>Media</th><th>Total</th></tr>
          ${R.totales.map(t => `<tr><td><b>${esc(t.comercial)}</b></td><td class="n">${t.dias}</td><td class="n">${t.visitas}</td><td class="n">${String(t.visitas_por_dia).replace('.', ',')}</td><td class="n">${dur(t.media) || '—'}</td><td class="n">${dur(t.minutos) || '—'}</td></tr>`).join('')}</table></div>` : ''}
        <div class="card scroll-x"><table class="tabla"><tr><th>Día</th>${varios ? '<th></th>' : ''}<th>Visitas</th><th>Horario</th><th>Media</th><th>Total</th></tr>
          ${R.dias.map(f => `<tr><td>${fechaCorta(f.fecha)}</td>${varios ? `<td>${esc(f.comercial)}</td>` : ''}<td class="n">${f.visitas}</td><td class="n">${esc(f.entrada)}–${esc(f.salida)}</td><td class="n">${dur(f.media) || '—'}</td><td class="n">${dur(f.minutos) || '—'}</td></tr>`).join('')}</table></div>
        <div class="t-small">Horario = primera entrada y última salida del día. Media = tiempo medio por visita.</div>`;
    }
  } catch (e) {}
  if (!regs.length && modoAg === 'dia') { cont.innerHTML = html + '<div class="empty">Sin actividad registrada.</div>'; return; }
  html += '<h3>Detalle</h3>';
  if (modoAg === 'dia') {
    html += '<h3>Cronología</h3>' + regs.map(r => `<div class="timeline-item"><div class="timeline-hora">${esc(r.HORA_INICIO || '—')}<small>${esc(r.HORA_FIN || '')}</small></div>${itemActividad(r)}</div>`).join('');
  } else {
    const porDia = {}; regs.forEach(r => (porDia[r.FECHA] = porDia[r.FECHA] || []).push(r));
    if (modoAg === 'semana') {
      // Planificación de la semana: cada día con lo hecho y lo programado, y «+» para programar ese día.
      const dias = []; for (let f = new Date(desde + 'T12:00'); isoDe(f) <= hasta; f.setDate(f.getDate() + 1)) dias.push(isoDe(f));
      cont.innerHTML = html.replace('<h3>Detalle</h3>', '') + dias.map(f => `<div class="dia-plan ${f === hoyISO() ? 'hoy' : ''}"><span class="t-strong">${esc(fechaLarga(f))}</span>
        ${f >= hoyISO() ? `<button class="btn btn-ghost btn-sm" onclick="programarVisita(null, '${f}')">+ Programar</button>` : ''}</div>` +
        ((porDia[f] || []).map(itemActividad).join('') || '<div class="t-small" style="padding:0 2px 6px;">Nada.</div>')).join('');
      return;
    }
    if (modoAg === 'mes') { cont.innerHTML = html.replace('<h3>Detalle</h3>', ''); pintarDiaMes(); return; }
    html += Object.keys(porDia).sort().map(f => {
      const lista = porDia[f]; const mins = lista.filter(r => r.TIPO === 'VISITA').reduce((s, r) => s + (+r.DURACION_MIN || 0), 0);
      return `<div class="dia-cab"><span style="text-transform:capitalize;">${esc(fechaLarga(f))}</span><span class="t-small">${lista.length} act.${mins ? ' · ' + dur(mins) + ' en visitas' : ''}</span></div>` + lista.map(itemActividad).join('');
    }).join('');
  }
  cont.innerHTML = html;
}

// ---- vista Mes: calendario con los días que tienen algo «encendidos»; al tocar un día se ve su detalle debajo.
const COLOR_TIPO = {VISITA: '#8fc4ec', LLAMADA: '#3b82f6', PRECIO: '#a855f7', PROGRAMADA: '#fcd34d'};
function htmlCalendario(regs, desde, hasta) {
  const porDia = {}; regs.forEach(r => (porDia[r.FECHA] = porDia[r.FECHA] || []).push(r));
  if (!diaMes || diaMes < desde || diaMes > hasta) diaMes = hoyISO() >= desde && hoyISO() <= hasta ? hoyISO() : '';
  const primero = new Date(desde + 'T12:00'), huecos = (primero.getDay() + 6) % 7;
  let celdas = Array(huecos).fill('<div class="d vacio"></div>');
  for (let f = new Date(primero); isoDe(f) <= hasta; f.setDate(f.getDate() + 1)) {
    const iso = isoDe(f), lista = porDia[iso] || [];
    const hechas = lista.filter(r => r.ESTADO !== 'PROGRAMADA'), prog = lista.filter(r => r.ESTADO === 'PROGRAMADA');
    const tipos = [...new Set(lista.map(r => r.ESTADO === 'PROGRAMADA' ? 'PROGRAMADA' : r.TIPO))];
    const cls = ['d', hechas.length ? 'con' : '', hechas.length >= 4 ? 'mucho' : '', !hechas.length && prog.length ? 'prog' : '',
                 iso === hoyISO() ? 'hoy' : '', iso === diaMes ? 'sel' : ''].filter(Boolean).join(' ');
    celdas.push(`<div class="${cls}" onclick="diaMes='${iso}'; document.querySelectorAll('.cal .d').forEach(x => x.classList.remove('sel')); this.classList.add('sel'); pintarDiaMes()"
      title="${lista.length} anotación(es)"><span>${f.getDate()}</span><span class="pts">${tipos.map(t => `<i class="pt" style="background:${COLOR_TIPO[t]}"></i>`).join('')}</span></div>`);
  }
  return `<div class="cal-cab">${['L', 'M', 'X', 'J', 'V', 'S', 'D'].map(x => `<span>${x}</span>`).join('')}</div><div class="cal">${celdas.join('')}</div>
    <div class="cal-ley"><span><i style="background:${COLOR_TIPO.VISITA}"></i>Visita</span><span><i style="background:${COLOR_TIPO.LLAMADA}"></i>Llamada</span>
      <span><i style="background:${COLOR_TIPO.PRECIO}"></i>Precio dado</span><span><i style="background:${COLOR_TIPO.PROGRAMADA}"></i>Programada</span></div>
    <div id="ag-dia-mes"></div>`;
}
function pintarDiaMes() {
  const el = document.getElementById('ag-dia-mes');
  if (!el) return;
  if (!diaMes) { el.innerHTML = '<div class="t-small" style="margin:12px 2px;">Toca un día para ver lo que hay.</div>'; return; }
  const lista = AGENDA_REGS.filter(r => r.FECHA === diaMes);
  el.innerHTML = `<div class="dia-plan ${diaMes === hoyISO() ? 'hoy' : ''}"><span class="t-strong">${esc(fechaLarga(diaMes))}</span>
      ${diaMes >= hoyISO() ? `<button class="btn btn-ghost btn-sm" onclick="programarVisita(null, '${diaMes}')">+ Programar</button>` : ''}</div>` +
    (lista.map(itemActividad).join('') || '<div class="t-small" style="padding:0 2px 6px;">Nada anotado este día.</div>');
}

// ===================================================================== DOCUMENTOS
// Tarifas, ofertas especiales y catálogos: carpeta de Drive SAT-App/Comerciales/Documentos (cada carpeta, una sección).
// Ver: visor de Drive (funciona en cualquier móvil). Descargar y enviar: siempre el PDF en sí (se manda como adjunto por
// WhatsApp, correo...). Nunca se comparte un enlace. Los de más de 4 MB se bajan por trozos y se juntan en el móvil.
let DOCS = null, DOCS_MAX = 4 * 1024 * 1024;
const _docsIdx = {}, _docsBlobs = {};
async function cargarDocumentos(recargar = false) {
  const cont = document.getElementById('doc-lista');
  if (DOCS && !recargar) { pintarDocumentos(); return; }
  cont.innerHTML = '<div class="empty">Cargando documentos...</div>';
  try {
    const d = await api('/documentos' + (recargar ? '?recargar=true' : ''));
    DOCS = d.arbol; DOCS_MAX = d.max_directo || DOCS_MAX;
  } catch (e) { cont.innerHTML = `<div class="aviso">${esc(e.message)}</div>`; return; }
  pintarDocumentos();
}
const pesoDoc = b => !b ? '' : b < 1024 * 1024 ? Math.max(1, Math.round(b / 1024)) + ' KB' : (b / 1024 / 1024).toLocaleString('es-ES', {maximumFractionDigits: 1}) + ' MB';
function contarDocs(c) { return c.documentos.length + c.carpetas.reduce((n, x) => n + contarDocs(x), 0); }
function htmlDoc(d, conRuta = false) {
  _docsIdx[d.id] = d;
  const etiq = (d.tipo || 'pdf').toUpperCase().slice(0, 4);
  const vig = d.hasta ? (d.caducado ? `<span class="badge bad">Caducada ${fechaCorta(d.hasta)}</span>` : `<span class="badge ok">Válida hasta ${fechaCorta(d.hasta)}</span>`) : '';
  return `<div class="card" style="padding:12px 14px;${d.caducado ? ' opacity:.6;' : ''}">
    <div class="doc-fila" onclick="verDocumento('${esc(d.id)}')" style="cursor:pointer;">
      <div class="doc-ico">${esc(etiq)}</div>
      <div style="flex:1; min-width:0;"><div class="t-strong" style="font-size:0.9rem;">${esc(d.nombre)}</div>
        <div class="t-small">${conRuta && d.ruta.length ? esc(d.ruta.join(' › ')) + ' · ' : ''}${pesoDoc(d.tamano)}${d.modificado ? ' · ' + fechaCorta(d.modificado) : ''}</div>
        ${vig ? `<div style="margin-top:4px;">${vig}</div>` : ''}</div>
    </div>
    <div class="doc-acc">
      <button class="btn btn-ghost btn-sm" onclick="verDocumento('${esc(d.id)}')">&#128065; Ver</button>
      <button class="btn btn-ghost btn-sm" onclick="descargarDocumento('${esc(d.id)}')">&#11015; Descargar</button>
      <button class="btn btn-primary btn-sm" onclick="enviarDocumento('${esc(d.id)}')">&#10148; Enviar</button>
    </div></div>`;
}
function htmlCarpetaDocs(c, nivel) {
  const n = contarDocs(c);
  return `<details class="doc-sec" ${nivel === 0 ? 'open' : ''}><summary><span class="flecha">&#9656;</span><span style="flex:1;">${esc(c.nombre)}</span><span class="cuenta">${n}</span></summary>
    ${c.documentos.map(d => htmlDoc(d)).join('')}${c.carpetas.map(x => htmlCarpetaDocs(x, nivel + 1)).join('')}</details>`;
}
function pintarDocumentos() {
  const cont = document.getElementById('doc-lista');
  if (!DOCS) return;
  const palabras = norm(document.getElementById('doc-q').value).split(/\s+/).filter(Boolean);
  if (palabras.length) {
    const todos = [];
    (function recorrer(c) { c.documentos.forEach(d => todos.push(d)); c.carpetas.forEach(recorrer); })(DOCS);
    const l = todos.filter(d => palabras.every(w => norm(d.nombre + ' ' + d.ruta.join(' ') + ' ' + d.fichero).includes(w)));
    cont.innerHTML = l.length ? l.map(d => htmlDoc(d, true)).join('') : '<div class="empty">Ningún documento coincide con la búsqueda.</div>';
    return;
  }
  cont.innerHTML = (DOCS.documentos.map(d => htmlDoc(d)).join('') + DOCS.carpetas.map(c => htmlCarpetaDocs(c, 0)).join(''))
    || '<div class="empty">Todavía no hay documentos. Se suben en Drive, en la carpeta SAT-App › Comerciales › Documentos.</div>';
}
// El fichero en sí (con la sesión), para descargarlo o enviarlo como adjunto. Los grandes no caben en una respuesta del
// servidor: se piden por trozos (?parte=0, 1, 2...) y se juntan aquí.
async function blobDocumento(d) {
  if (_docsBlobs[d.id]) return _docsBlobs[d.id];
  const url = '/api/comercial/documentos/' + encodeURIComponent(d.id) + '/archivo';
  const pedir = async q => {
    const r = await fetch(url + q, {headers: {'Authorization': 'Bearer ' + TOKEN}});
    if (!r.ok && r.status !== 413) { const e = await r.json().catch(() => ({})); throw new Error(e.detail || 'No se ha podido descargar el documento.'); }
    return r;
  };
  let blob = null;
  if (!(d.tamano > DOCS_MAX)) {
    const r = await pedir('');
    if (r.ok) blob = await r.blob();
  }
  if (!blob) {
    const r0 = await pedir('?parte=0');
    const total = +r0.headers.get('X-Total') || 0, trozo = +r0.headers.get('X-Trozo') || 1, tipo = r0.headers.get('X-Tipo') || 'application/pdf';
    const partes = [await r0.blob()];
    for (let i = 1; i * trozo < total; i++) partes.push(await (await pedir('?parte=' + i)).blob());
    blob = new Blob(partes, {type: tipo});
  }
  _docsBlobs[d.id] = blob;
  return blob;
}
async function enlacesDocumento(d) {
  if (!d._enlaces) d._enlaces = await api('/documentos/' + encodeURIComponent(d.id) + '/enlace', {method: 'POST'});
  return d._enlaces;
}
let _docUrlObjeto = null;
function cerrarDocumento() {
  cerrarHoja('sh-doc');
  document.getElementById('doc-cuerpo').innerHTML = '';
  if (_docUrlObjeto) { URL.revokeObjectURL(_docUrlObjeto); _docUrlObjeto = null; }
}
function abrirHojaDoc(d, cuerpo, pie) {
  document.getElementById('doc-titulo').textContent = d.nombre;
  document.getElementById('doc-cuerpo').innerHTML = cuerpo;
  document.getElementById('doc-pie').innerHTML = pie;
  abrirHoja('sh-doc');
}
async function verDocumento(id) {
  const d = _docsIdx[id]; if (!d) return;
  const pie = `<button class="btn btn-ghost" onclick="descargarDocumento('${esc(id)}')">&#11015; Descargar</button><button class="btn btn-primary" onclick="enviarDocumento('${esc(id)}')">&#10148; Enviar</button>`;
  abrirHojaDoc(d, '<div class="empty">Abriendo...</div>', pie);
  let en = null;
  try { en = await enlacesDocumento(d); } catch (e) { en = null; }
  if (en && en.publico) {
    document.getElementById('doc-cuerpo').innerHTML = `<iframe class="doc-visor" src="${esc(en.ver)}" allow="autoplay" title="${esc(d.nombre)}"></iframe>
      <div class="t-small" style="padding:8px 14px;">¿No se ve bien? <a href="#" onclick="descargarDocumento('${esc(id)}'); return false;">Descarga el PDF</a></div>`;
    return;
  }
  // Sin enlace público: el PDF desde la app.
  try {
    const blob = await blobDocumento(d);
    if (_docUrlObjeto) URL.revokeObjectURL(_docUrlObjeto);
    _docUrlObjeto = URL.createObjectURL(blob);
    document.getElementById('doc-cuerpo').innerHTML = `<iframe class="doc-visor" src="${_docUrlObjeto}" title="${esc(d.nombre)}"></iframe>
      <div class="t-small" style="padding:8px 14px;"><a href="${_docUrlObjeto}" target="_blank" rel="noopener">Abrir en otra pestaña</a></div>`;
  } catch (e) { document.getElementById('doc-cuerpo').innerHTML = `<div class="aviso" style="margin:14px;">${esc(e.message)}</div>`; }
}
async function descargarDocumento(id) {
  const d = _docsIdx[id]; if (!d) return;
  showLoading();
  try {
    const blob = await blobDocumento(d);
    const a = document.createElement('a'), url = URL.createObjectURL(blob);
    a.href = url; a.download = d.fichero; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch (e) { await appAlert(e.message, {type: 'error'}); }
  finally { hideLoading(); }
}
// Enviar: se prepara el PDF y luego se pulsa «Compartir el PDF» (los móviles piden que el compartir salga de una
// pulsación). Nunca se envía un enlace: si el navegador no sabe compartir ficheros, se descarga para adjuntarlo a mano.
async function enviarDocumento(id) {
  const d = _docsIdx[id]; if (!d) return;
  showLoading();
  let blob = null;
  try { blob = await blobDocumento(d); }
  catch (e) { hideLoading(); await appAlert(e.message || 'No se ha podido preparar el documento.', {type: 'error'}); return; }
  hideLoading();
  const fichero = new File([blob], d.fichero, {type: blob.type || 'application/pdf'});
  const puedeFichero = !!(navigator.canShare && navigator.canShare({files: [fichero]}));
  window._docEnvio = {d, fichero};
  const opciones = [
    puedeFichero ? `<button class="btn btn-primary btn-block" onclick="compartirDocumento()">&#10148; Compartir el PDF (WhatsApp, correo...)</button>` : '',
    `<button class="btn ${puedeFichero ? 'btn-ghost' : 'btn-primary'} btn-block" onclick="descargarDocumento('${esc(d.id)}')">&#11015; Descargar el PDF</button>`,
  ].filter(Boolean);
  abrirHojaDoc(d, `<div class="interior" style="padding:16px;">
      <div class="t-small" style="margin-bottom:12px;">${esc(d.fichero)} · ${pesoDoc(d.tamano || blob.size)}${!puedeFichero ? '<br>Este navegador no permite compartir ficheros: descárgalo y adjúntalo a mano.' : ''}</div>
      <div style="display:grid; gap:8px;">${opciones.join('')}</div></div>`,
    `<button class="btn btn-ghost" onclick="cerrarDocumento()">Cerrar</button>`);
}
async function compartirDocumento() {
  const {d, fichero} = window._docEnvio || {};
  if (!d) return;
  try {
    await navigator.share({files: [fichero], title: d.nombre, text: d.nombre + ' - SUGRAF'});
    cerrarDocumento();
  } catch (e) { if (e.name !== 'AbortError') await appAlert('No se ha podido compartir: ' + e.message, {type: 'error'}); }
}

// ===================================================================== arranque
(async function init() {
  if (!TOKEN) { mostrarLogin(); return; }
  document.getElementById('user-name-text').textContent = leer(NOMBRE_KEY) || '';
  try { YO = await api('/yo'); }
  catch (e) { if (e.message !== '401') document.getElementById('view-hoy').innerHTML = `<div class="aviso" style="margin-top:20px;">${esc(e.message)}</div>`; document.getElementById('view-hoy').classList.add('active'); return; }
  document.getElementById('user-name-text').textContent = YO.nombre;
  if (YO.permisos.ver_todos) {
    const opts = '<option value="">Todos</option>' + YO.comerciales.map(c => `<option value="${esc(c.nombre)}">${esc(c.nombre)}</option>`).join('');
    document.querySelectorAll('.solo-todos').forEach(s => s.innerHTML = opts);
    // «Otros»: clientes sin comercial o de comerciales que ya no están (solo en las pantallas de clientes).
    document.querySelectorAll('.con-otros').forEach(s => s.insertAdjacentHTML('beforeend', '<option value="Otros">Otros (sin asignar)</option>'));
  } else document.querySelectorAll('.solo-todos').forEach(s => s.style.display = 'none');
  document.querySelectorAll('.solo-master').forEach(el => el.style.display = YO.rol === 'master' ? '' : 'none');
  pintarLeyenda(); pintarClientePrecios(); pintarTiposAgenda();
  if (YO.rol === 'master') filtroClientes = 'todos';   // Master entra buscando en todos los clientes
  definirAccionesRobot();
  mostrarVista();
  cargarClientes();  // en segundo plano, para que el buscador vaya rápido
})();
