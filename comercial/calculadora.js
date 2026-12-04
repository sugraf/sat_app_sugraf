// comercial/calculadora.js
// Calculadora de ofertas (vista «Nueva oferta», desde Ofertas). Precio = coste / (1 − margen), base imponible sin IVA.
// El cálculo de esta pantalla es solo para verlo al momento: el servidor lo vuelve a hacer al preparar y guardar.
// Usa utilidades de comercial.html: api, conCarga, esc, eur, hoyISO, abrirHoja, cerrarHoja, elegirCliente, appAlert, appConfirm.

let CALC = null;            // borrador de la oferta en curso
let CALC_AJ = null;         // {ajustes, puede_editar, columnas_precio_maquinas}
let CALC_MAQ = null;        // {equipos, ultimos, siguiente}
let CALC_CONS = null;       // [{archivo, familia, columnas, siguiente}]
let CALC_VISTA = null;      // última vista previa (para guardar exactamente lo revisado)
const CALC_FIJAS = ['no oferta', 'fecha', 'cliente', 'producto', 'margen', 'origen (archivo)', 'observaciones'];

// ------------------------------------------------------------------ números y cálculo (espejo de calculadora.py)
function cNum(v, def = 0) {
  if (v == null || v === '') return def;
  if (typeof v === 'number') return v;
  let s = String(v).replace(/[\s€%]/g, '');
  if (s.includes(',') || /^-?\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');   // '1.234,5' o '18.500'
  const n = Number(s);
  return isNaN(n) ? NaN : n;
}
function cR2(x) { return Math.round((x + Number.EPSILON) * 100) / 100; }
function cPct(n) { return isNaN(n) ? '—' : n.toLocaleString('es-ES', {maximumFractionDigits: 2}) + ' %'; }
function cFmt(n) { return String(n).replace('.', ','); }

function cInstalacion(d) {
  const aj = CALC_AJ.ajustes, h = cNum(d.horas);
  let p = [];
  if (d.tipo === 'proveedor') p = [['Instalación por el proveedor', cNum(d.importe)]];
  if (d.tipo === 'zaragoza') p = [['Desplazamiento en Zaragoza', cNum(aj.zaragoza.desplazamiento)],
    [`Mano de obra ${cFmt(h)} h × ${cFmt(aj.zaragoza.mano_obra_hora)} €/h`, h * cNum(aj.zaragoza.mano_obra_hora)]];
  if (d.tipo === 'fuera') {
    const km = cNum(d.km), hv = cNum(d.horas_viaje);
    p = [[`Kilómetros ${cFmt(km)} km × ${cFmt(aj.fuera.km)} €/km`, km * cNum(aj.fuera.km)],
      [`Horas de viaje ${cFmt(hv)} h × ${cFmt(aj.fuera.hora_viaje)} €/h`, hv * cNum(aj.fuera.hora_viaje)],
      [`Mano de obra ${cFmt(h)} h × ${cFmt(aj.fuera.mano_obra_hora)} €/h`, h * cNum(aj.fuera.mano_obra_hora)]];
  }
  p = p.map(([c, i]) => ({concepto: c, importe: cR2(i)}));
  return {partidas: p, coste: cR2(p.reduce((a, x) => a + x.importe, 0))};
}
function cCerrar(coste, margen, precioManual) {
  let precio;
  if (precioManual !== '' && precioManual != null) {
    precio = cNum(precioManual);
    margen = precio > 0 ? (precio - coste) / precio * 100 : NaN;
  } else {
    precio = (margen >= 0 && margen < 100) ? coste / (1 - margen / 100) : NaN;
  }
  const ok = !isNaN(precio) && !isNaN(margen) && precio > 0 && coste >= 0;
  return {ok, coste_total: cR2(coste), margen, precio: cR2(precio), beneficio: cR2(cR2(precio) - coste),
          bajo: ok && margen < cNum(CALC_AJ.ajustes.margen_minimo)};
}
function cMaquina(m) {
  const inst = cInstalacion(m.instalacion);
  const coste = cNum(m.coste_equipo) + (m.repercutir_portes ? cNum(m.portes) : 0) + inst.coste;
  return {...cCerrar(coste, cNum(m.margen, NaN), m.precio_manual), instalacion: inst};
}
function cFormato(f) {
  const rep = cNum(f.reparto, 1) || 1;
  const pu = f.repercutir_portes ? cNum(f.portes) / rep : 0;
  return {...cCerrar(cNum(f.coste) + pu, cNum(f.margen, NaN), f.precio_manual), portes_unidad: pu};
}

// ------------------------------------------------------------------ entrada
async function nuevaOferta() {
  irA('calculadora');
}
async function abrirCalculadora() {
  const cont = document.getElementById('calc-cuerpo');
  if (!CALC_AJ || !CALC_MAQ || !CALC_CONS) {
    cont.innerHTML = '<div class="empty">Cargando datos de ofertas...</div>';
    try {
      const [aj, maq, cons] = await Promise.all([
        api('/calculadora/ajustes'),
        api('/calculadora/maquinas').catch(e => ({error: e.message, equipos: [], ultimos: {}, siguiente: ''})),
        api('/calculadora/consumibles').catch(e => ({archivos: [], error: e.message})),
      ]);
      CALC_AJ = aj; CALC_MAQ = maq; CALC_CONS = cons.archivos;
      if (cons.error) CALC_CONS.error = cons.error;
    } catch (e) {
      cont.innerHTML = `<div class="aviso">${esc(e.message)}</div>`;
      return;
    }
  }
  if (!CALC) CALC = calcVacia('maquina');
  pintarCalculadora();
}
function calcVacia(tipo, cliente) {
  const aj = CALC_AJ.ajustes, u = CALC_MAQ.ultimos || {};
  return {
    tipo, cliente: cliente || null, fecha: hoyISO(),
    maquina: {equipo: {maquina: '', descripcion: '', caracteristicas: '', proveedor: ''}, coste_equipo: '', portes: '', repercutir_portes: true,
      instalacion: {tipo: 'ninguna', importe: '', horas: '', km: '', horas_viaje: ''}, margen: String(aj.margen_maquinas), precio_manual: '',
      columna_precio: aj.columna_precio_maquinas, condiciones: u['Condiciones'] || '', validez: u['Validez oferta'] || '',
      forma_pago: u['Forma de pago'] || '', garantia: u['Garantia'] || '', clausula: u['Clausula extra'] || ''},
    cons: {archivo: '', numero: '', productos: [calcProducto()]},
  };
}
function calcProducto() { return {producto: '', observaciones: '', anadir_lista: true, formatos: [calcFormatoVacio()]}; }
function calcFormatoVacio() {
  return {formato: '', columna_precio: '', columna_formato: '', columna_coste: '', coste: '', portes: '', reparto: '1',
          repercutir_portes: true, margen: String(CALC_AJ.ajustes.margen_consumibles), precio_manual: ''};
}

// ------------------------------------------------------------------ pintar
function cCampo(etq, id, valor, extra = '') {
  return `<div><label for="${id}">${etq}</label><input id="${id}" value="${esc(valor)}" ${extra}></div>`;
}
function cDec(etq, id, valor, ph = '') {
  return cCampo(etq, id, valor, `inputmode="decimal" autocomplete="off" placeholder="${ph}" data-calc`);
}
function pintarCalculadora() {
  const c = CALC;
  const cli = c.cliente
    ? `<span><b>${esc(c.cliente.nombre)}</b>${c.cliente.codigo ? ` <span class="t-small">· ${esc(c.cliente.codigo)}</span>` : ''}</span>`
    : '<span class="vacio">Elegir cliente...</span>';
  let h = `
    <div class="seg" style="margin-top:4px;">
      <button class="${c.tipo === 'maquina' ? 'on' : ''}" onclick="calcTipo('maquina')">Máquina</button>
      <button class="${c.tipo === 'cons' ? 'on' : ''}" onclick="calcTipo('cons')">Consumibles</button>
    </div>
    <label>Cliente</label>
    <div class="campo-cliente" onclick="calcElegirCliente()">${cli}<span style="color:var(--muted)">&rsaquo;</span></div>
    <div class="grid2">
      ${cCampo('Fecha', 'calc-fecha', c.fecha, 'type="date"')}
      <div id="calc-num-box"></div>
    </div>`;
  h += c.tipo === 'maquina' ? htmlMaquina() : htmlConsumibles();
  document.getElementById('calc-cuerpo').innerHTML = h;
  pintarNumero();
  recalcular();
}
function pintarNumero() {
  const box = document.getElementById('calc-num-box');
  if (!box) return;
  if (CALC.tipo === 'maquina') {
    box.innerHTML = `<label>Nº oferta</label><input value="${esc(CALC_MAQ.siguiente || '')}" disabled title="Se asigna al guardar: el siguiente del Excel">`;
  } else {
    box.innerHTML = cCampo('Nº oferta', 'calc-c-numero', CALC.cons.numero, 'autocomplete="off"');
  }
}

function htmlMaquina() {
  const m = CALC.maquina, aj = CALC_AJ;
  const it = m.instalacion;
  const segInst = [['ninguna', 'Sin instalación'], ['proveedor', 'Proveedor'], ['zaragoza', 'Zaragoza'], ['fuera', 'Fuera']]
    .map(([k, t]) => `<button class="${it.tipo === k ? 'on' : ''}" onclick="calcInstalacion('${k}')">${t}</button>`).join('');
  let inst = '';
  if (it.tipo === 'proveedor') inst = cDec('Importe del proveedor (€)', 'calc-i-importe', it.importe, '0,00');
  if (it.tipo === 'zaragoza') inst = `<div class="t-small" style="margin-top:8px;">Desplazamiento ${eur(aj.ajustes.zaragoza.desplazamiento)} + mano de obra ${eur(aj.ajustes.zaragoza.mano_obra_hora)}/h</div>`
    + cDec('Horas de trabajo', 'calc-i-horas', it.horas, '0');
  if (it.tipo === 'fuera') inst = `<div class="t-small" style="margin-top:8px;">${cFmt(aj.ajustes.fuera.km)} €/km · viaje ${eur(aj.ajustes.fuera.hora_viaje)}/h · mano de obra ${eur(aj.ajustes.fuera.mano_obra_hora)}/h</div>
    <div class="grid3">${cDec('Km (ida y vuelta)', 'calc-i-km', it.km, '0')}${cDec('Horas de viaje', 'calc-i-horas_viaje', it.horas_viaje, '0')}${cDec('Horas trabajo', 'calc-i-horas', it.horas, '0')}</div>`;
  const cols = aj.columnas_precio_maquinas.map(x => `<option ${x === m.columna_precio ? 'selected' : ''}>${esc(x)}</option>`).join('');
  return `
    ${CALC_MAQ.error ? `<div class="aviso">${esc(CALC_MAQ.error)}</div>` : ''}
    <label for="calc-dir">Dirección para la oferta</label>
    <textarea id="calc-dir" style="min-height:60px">${esc(CALC.cliente ? CALC.cliente.direccion_oferta || '' : '')}</textarea>
    <div class="card" style="margin-top:14px;">
      <div class="tag-seg">Equipo</div>
      <label for="calc-m-proveedor" style="margin-top:4px;">Proveedor</label>
      <input id="calc-m-proveedor" list="calc-proveedores" value="${esc(m.equipo.proveedor)}" placeholder="Elige de la lista o escribe uno nuevo" autocomplete="off">
      <datalist id="calc-proveedores">${(CALC_MAQ.proveedores || []).map(o => `<option value="${esc(o.proveedor)}"></option>`).join('')}</datalist>
      <label for="calc-m-maquina">Máquina</label>
      <input id="calc-m-maquina" list="calc-equipos" value="${esc(m.equipo.maquina)}" placeholder="Elige de la lista o escribe una nueva" autocomplete="off">
      <datalist id="calc-equipos">${opcionesMaquina(m.equipo.proveedor)}</datalist>
      <div id="calc-m-nuevo"></div>
      <label for="calc-m-descripcion">Descripción</label><textarea id="calc-m-descripcion" style="min-height:60px">${esc(m.equipo.descripcion)}</textarea>
      <label for="calc-m-caracteristicas">Características</label><textarea id="calc-m-caracteristicas">${esc(m.equipo.caracteristicas)}</textarea>
    </div>
    <div class="card">
      <div class="tag-seg">Costes (sin IVA)</div>
      <div class="grid2">${cDec('Coste del equipo (€)', 'calc-m-coste_equipo', m.coste_equipo, '0,00')}${cDec('Portes (€)', 'calc-m-portes', m.portes, '0,00')}</div>
      <label class="toggle"><input type="checkbox" id="calc-m-repercutir" ${m.repercutir_portes ? 'checked' : ''} data-calc> Repercutir portes al coste</label>
      <label>Instalación</label>
      <div class="seg">${segInst}</div>
      ${inst}
    </div>
    <div class="card">
      <div class="tag-seg">Precio</div>
      <div class="grid2">${cDec('Margen %', 'calc-m-margen', m.margen)}${cDec('Precio a mano (€)', 'calc-m-precio_manual', m.precio_manual, 'opcional')}</div>
      <label for="calc-m-columna">Columna del Excel</label><select id="calc-m-columna">${cols}</select>
      <div id="calc-res-maquina" style="margin-top:12px;"></div>
    </div>
    <details class="card"><summary class="t-strong" style="cursor:pointer;">Condiciones de la oferta</summary>
      ${cCampo('Condiciones', 'calc-m-condiciones', m.condiciones)}
      ${cCampo('Validez', 'calc-m-validez', m.validez)}
      ${cCampo('Forma de pago', 'calc-m-forma_pago', m.forma_pago)}
      ${cCampo('Garantía', 'calc-m-garantia', m.garantia)}
      <label for="calc-m-clausula">Cláusula extra</label><textarea id="calc-m-clausula">${esc(m.clausula)}</textarea>
    </details>`;
}

// ------------------------------------------------------------------ listas desplegables (las mismas que en el Excel)
function calcListaProveedor(prov) {
  return (CALC_MAQ.proveedores || []).find(o => o.proveedor.toUpperCase() === String(prov || '').trim().toUpperCase());
}
function opcionesMaquina(prov) {
  const l = calcListaProveedor(prov);
  const todas = l ? l.maquinas.map(m => [m, l.proveedor])
    : (CALC_MAQ.proveedores || []).flatMap(o => o.maquinas.map(m => [m, o.proveedor]));
  return todas.map(([m, p]) => `<option value="${esc(m)}">${esc(p)}</option>`).join('');
}
function calcProductosArchivo() {
  const a = (CALC_CONS || []).find(x => x.archivo === CALC.cons.archivo);
  return a ? (a.productos || []) : [];
}
function cAviso(texto, idCheck, marcado) {
  return `<div class="aviso info" style="margin:8px 0 0;">${texto}
    <label class="toggle" style="margin:6px 0 0;"><input type="checkbox" id="${idCheck}" ${marcado ? 'checked' : ''} data-calc> Añadirlo a la lista del Excel al guardar</label></div>`;
}
// Avisa cuando lo escrito no está en la lista: se podrá añadir al guardar.
function pintarNuevos() {
  if (CALC.tipo === 'maquina') {
    const box = document.getElementById('calc-m-nuevo');
    if (!box) return;
    const m = CALC.maquina, prov = (m.equipo.proveedor || '').trim(), maq = (m.equipo.maquina || '').trim();
    const l = calcListaProveedor(prov);
    let t = '';
    if (prov && !l) t = `El proveedor <b>${esc(prov)}</b> no está en la lista${maq ? ` y la máquina <b>${esc(maq)}</b> tampoco` : ''}.`;
    else if (maq && l && !l.maquinas.some(x => x.toUpperCase() === maq.toUpperCase())) t = `<b>${esc(maq)}</b> no está en la lista de ${esc(l.proveedor)}.`;
    else if (maq && !prov) t = 'Elige el proveedor para que la máquina quede en su lista.';
    const html = t ? (prov ? cAviso(t, 'calc-m-anadir_lista', m.anadir_lista !== false) : `<div class="aviso" style="margin:8px 0 0;">${t}</div>`) : '';
    if (box.dataset.html !== html) { box.innerHTML = html; box.dataset.html = html; }
  } else {
    const lista = calcProductosArchivo().map(x => x.toUpperCase());
    CALC.cons.productos.forEach((p, i) => {
      const box = document.getElementById(`calc-p-${i}-nuevo`);
      if (!box) return;
      const n = (p.producto || '').trim();
      const html = n && !lista.includes(n.toUpperCase())
        ? cAviso(`<b>${esc(n)}</b> no está en la lista de productos de este archivo.`, `calc-p-${i}-anadir_lista`, p.anadir_lista !== false) : '';
      if (box.dataset.html !== html) { box.innerHTML = html; box.dataset.html = html; }
    });
  }
}

function htmlConsumibles() {
  const k = CALC.cons;
  const ops = (CALC_CONS || []).map(a => `<option value="${esc(a.archivo)}" ${a.archivo === k.archivo ? 'selected' : ''} ${a.error ? 'disabled' : ''}>${esc(a.familia)} · ${esc(a.archivo)}${a.error ? ' (no accesible)' : ''}</option>`).join('');
  let h = `${CALC_CONS && CALC_CONS.error ? `<div class="aviso">${esc(CALC_CONS.error)}</div>` : ''}
    <label for="calc-c-archivo">Archivo de ofertas</label>
    <select id="calc-c-archivo" onchange="calcArchivo(this.value)"><option value="">Elegir...</option>${ops}</select>`;
  if (!k.archivo) return h + '<div class="empty">Elige el archivo para ver sus columnas de precio.</div>';
  h += `<datalist id="calc-prod-lista">${calcProductosArchivo().map(x => `<option value="${esc(x)}"></option>`).join('')}</datalist>`;
  h += k.productos.map((p, i) => htmlProducto(p, i)).join('');
  h += `<button class="btn btn-ghost btn-block" style="margin-top:6px;" onclick="calcAnadirProducto()">+ Añadir producto</button>`;
  return h;
}
function calcColumnas() {
  const a = (CALC_CONS || []).find(x => x.archivo === CALC.cons.archivo);
  return a ? a.columnas : [];
}
function htmlProducto(p, i) {
  const libres = calcColumnas().filter(c => !CALC_FIJAS.includes(calcNormCol(c)));
  const opt = (sel, vacio) => `<option value="">${vacio}</option>` + libres.map(c => `<option ${c === sel ? 'selected' : ''}>${esc(c)}</option>`).join('');
  const formatos = p.formatos.map((f, j) => `
    <div style="border-top:1px solid var(--line); margin-top:12px; padding-top:4px;">
      <div class="row between"><div class="tag-seg" style="margin-top:8px;">Formato ${j + 1}</div>
        ${p.formatos.length > 1 ? `<button class="btn btn-ghost btn-sm" onclick="calcQuitarFormato(${i},${j})">Quitar</button>` : ''}</div>
      <div class="grid2">
        ${cCampo('Formato / medida', `calc-f-${i}-${j}-formato`, f.formato, 'autocomplete="off" placeholder="p. ej. 1,37 × 50 m"')}
        <div><label>Columna del precio</label><select id="calc-f-${i}-${j}-columna_precio">${opt(f.columna_precio, 'Elegir...')}</select></div>
      </div>
      <div class="grid3">${cDec('Coste ud. (€)', `calc-f-${i}-${j}-coste`, f.coste, '0,00')}${cDec('Portes (€)', `calc-f-${i}-${j}-portes`, f.portes, '0,00')}${cDec('Reparto (uds)', `calc-f-${i}-${j}-reparto`, f.reparto, '1')}</div>
      <label class="toggle"><input type="checkbox" id="calc-f-${i}-${j}-repercutir_portes" ${f.repercutir_portes ? 'checked' : ''} data-calc> Repercutir portes</label>
      <div class="grid2">${cDec('Margen %', `calc-f-${i}-${j}-margen`, f.margen)}${cDec('Precio a mano (€)', `calc-f-${i}-${j}-precio_manual`, f.precio_manual, 'opcional')}</div>
      <details class="interno-det"><summary>Más columnas (formato y coste en el Excel)</summary>
        <div class="grid2">
          <div><label>Columna del formato</label><select id="calc-f-${i}-${j}-columna_formato">${opt(f.columna_formato, 'No escribir')}</select></div>
          <div><label>Columna del coste</label><select id="calc-f-${i}-${j}-columna_coste">${opt(f.columna_coste, 'No escribir')}</select></div>
        </div>
      </details>
      <div id="calc-res-${i}-${j}" style="margin-top:8px;"></div>
    </div>`).join('');
  return `<div class="card" style="margin-top:14px;">
    <div class="row between"><div class="tag-seg">Producto ${i + 1}</div>
      <div style="display:flex; gap:6px;">
        <button class="btn btn-ghost btn-sm" onclick="calcBuscarArticulo(${i})">&#128269; Artículo</button>
        ${CALC.cons.productos.length > 1 ? `<button class="btn btn-ghost btn-sm" onclick="calcQuitarProducto(${i})">Quitar</button>` : ''}
      </div></div>
    ${cCampo('Producto', `calc-p-${i}-producto`, p.producto, 'autocomplete="off" list="calc-prod-lista" placeholder="Elige de la lista o escribe uno nuevo"')}
    <div id="calc-p-${i}-nuevo"></div>
    ${formatos}
    <button class="btn btn-ghost btn-sm" style="margin-top:10px;" onclick="calcAnadirFormato(${i})">+ Formato</button>
    ${cCampo('Observaciones', `calc-p-${i}-observaciones`, p.observaciones, 'autocomplete="off"')}
  </div>`;
}
function calcNormCol(t) { return String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/º/g, 'o').replace(/ª/g, 'a').toLowerCase().replace(/\s+/g, ' ').trim(); }

function htmlResultado(r, desglose) {
  if (!r.ok) return '<div class="t-small">Rellena el coste y el margen (o un precio).</div>';
  const filas = desglose.map(([t, v]) => `<div class="dato"><span>${esc(t)}</span><span>${eur(v)}</span></div>`).join('');
  return `${filas}
    <div class="dato"><span>Coste total</span><span><b>${eur(r.coste_total)}</b></span></div>
    <div class="dato"><span>Margen</span><span>${cPct(r.margen)}</span></div>
    <div class="dato"><span>Beneficio</span><span>${eur(r.beneficio)}</span></div>
    <div class="row between" style="margin-top:10px;"><span class="t-small">Precio · base imponible, sin IVA</span><span class="precio grande" style="white-space:nowrap">${eur(r.precio)}</span></div>
    ${r.bajo ? `<div class="aviso">Margen por debajo del mínimo (${cPct(cNum(CALC_AJ.ajustes.margen_minimo))}).</div>` : ''}`;
}

// ------------------------------------------------------------------ leer campos y recalcular
function cVal(id) { const el = document.getElementById(id); return el ? (el.type === 'checkbox' ? el.checked : el.value) : undefined; }
function leerCalculadora() {
  const c = CALC;
  if (cVal('calc-fecha') !== undefined) c.fecha = cVal('calc-fecha');
  if (c.tipo === 'maquina') {
    const m = c.maquina;
    if (cVal('calc-m-maquina') === undefined) return;
    if (c.cliente && cVal('calc-dir') !== undefined) c.cliente.direccion_oferta = cVal('calc-dir');
    for (const k of ['maquina', 'descripcion', 'caracteristicas', 'proveedor']) m.equipo[k] = cVal('calc-m-' + k);
    for (const k of ['coste_equipo', 'portes', 'margen', 'precio_manual', 'condiciones', 'validez', 'forma_pago', 'garantia', 'clausula']) m[k] = cVal('calc-m-' + k);
    m.repercutir_portes = cVal('calc-m-repercutir');
    if (cVal('calc-m-anadir_lista') !== undefined) m.anadir_lista = cVal('calc-m-anadir_lista');
    m.columna_precio = cVal('calc-m-columna');
    for (const k of ['importe', 'horas', 'km', 'horas_viaje']) { const v = cVal('calc-i-' + k); if (v !== undefined) m.instalacion[k] = v; }
  } else {
    const k = c.cons;
    if (cVal('calc-c-numero') !== undefined) k.numero = cVal('calc-c-numero');
    k.productos.forEach((p, i) => {
      if (cVal(`calc-p-${i}-producto`) === undefined) return;
      p.producto = cVal(`calc-p-${i}-producto`); p.observaciones = cVal(`calc-p-${i}-observaciones`);
      if (cVal(`calc-p-${i}-anadir_lista`) !== undefined) p.anadir_lista = cVal(`calc-p-${i}-anadir_lista`);
      p.formatos.forEach((f, j) => {
        for (const key of Object.keys(f)) { const v = cVal(`calc-f-${i}-${j}-${key}`); if (v !== undefined) f[key] = v; }
      });
    });
  }
}
function recalcular() {
  leerCalculadora();
  pintarNuevos();
  if (CALC.tipo === 'maquina') {
    const box = document.getElementById('calc-res-maquina');
    if (!box) return;
    const m = CALC.maquina, r = cMaquina(m);
    const des = [['Coste del equipo', cNum(m.coste_equipo) || 0]];
    if (cNum(m.portes)) des.push([m.repercutir_portes ? 'Portes' : 'Portes (no repercutidos)', m.repercutir_portes ? cNum(m.portes) : 0]);
    r.instalacion.partidas.forEach(p => des.push([p.concepto, p.importe]));
    box.innerHTML = htmlResultado(r, des);
  } else {
    CALC.cons.productos.forEach((p, i) => p.formatos.forEach((f, j) => {
      const box = document.getElementById(`calc-res-${i}-${j}`);
      if (!box) return;
      const r = cFormato(f);
      const des = [['Coste unidad', cNum(f.coste) || 0]];
      if (f.repercutir_portes && cNum(f.portes)) des.push([`Portes repartidos (÷ ${cFmt(cNum(f.reparto, 1) || 1)})`, r.portes_unidad]);
      box.innerHTML = htmlResultado(r, des);
    }));
  }
}

// ------------------------------------------------------------------ acciones
function calcTipo(t) { leerCalculadora(); CALC.tipo = t; pintarCalculadora(); }
function calcInstalacion(t) { leerCalculadora(); CALC.maquina.instalacion.tipo = t; pintarCalculadora(); }
function calcArchivo(a) {
  leerCalculadora();
  const info = (CALC_CONS || []).find(x => x.archivo === a);
  CALC.cons.archivo = a;
  if (info && (!CALC.cons.numero || CALC.cons.numero === CALC.cons._sugerido)) CALC.cons.numero = CALC.cons._sugerido = String(info.siguiente || '');
  // Las columnas cambian de un archivo a otro: se olvidan las elegidas que ya no existen.
  const cols = info ? info.columnas : [];
  CALC.cons.productos.forEach(p => p.formatos.forEach(f => {
    for (const k of ['columna_precio', 'columna_formato', 'columna_coste']) if (!cols.includes(f[k])) f[k] = '';
  }));
  pintarCalculadora();
}
function calcAnadirProducto() { leerCalculadora(); CALC.cons.productos.push(calcProducto()); pintarCalculadora(); }
function calcQuitarProducto(i) { leerCalculadora(); CALC.cons.productos.splice(i, 1); pintarCalculadora(); }
function calcAnadirFormato(i) {
  leerCalculadora();
  const p = CALC.cons.productos[i], ant = p.formatos[p.formatos.length - 1];
  p.formatos.push({...calcFormatoVacio(), margen: ant.margen, repercutir_portes: ant.repercutir_portes});
  pintarCalculadora();
}
function calcQuitarFormato(i, j) { leerCalculadora(); CALC.cons.productos[i].formatos.splice(j, 1); pintarCalculadora(); }

function calcElegirCliente() {
  leerCalculadora();
  elegirCliente(async c => {
    CALC.cliente = {codigo: c.codigo, nombre: c.nombre, direccion_oferta: ''};
    if (c.codigo) {
      try { const d = await api('/calculadora/clientes/' + encodeURIComponent(c.codigo)); CALC.cliente.direccion_oferta = d.direccion_oferta || ''; }
      catch (e) { /* sin dirección: se escribe a mano */ }
    }
    pintarCalculadora();
  }, true);
}

// Al elegir una máquina de la hoja Equipos se rellenan descripción, características y proveedor (si están vacíos o eran de otra).
// Al cambiar el proveedor, el desplegable de máquinas enseña solo las suyas (como en el Excel).
document.addEventListener('change', e => {
  if (e.target.id === 'calc-m-proveedor' || (e.target.id === 'calc-m-maquina')) {
    const prov = document.getElementById('calc-m-proveedor'), maq = document.getElementById('calc-m-maquina');
    if (e.target.id === 'calc-m-maquina') {
      const eq = (CALC_MAQ.equipos || []).find(x => x.maquina === maq.value);
      if (eq) for (const k of ['descripcion', 'caracteristicas']) document.getElementById('calc-m-' + k).value = eq[k] || '';
      if (!prov.value.trim()) {
        const l = (CALC_MAQ.proveedores || []).find(o => o.maquinas.includes(maq.value));
        if (l || eq) prov.value = l ? l.proveedor : eq.proveedor;
      }
    }
    document.getElementById('calc-equipos').innerHTML = opcionesMaquina(prov.value);
    leerCalculadora();
    pintarNuevos();
  }
});
document.addEventListener('input', e => { if (e.target.closest && e.target.closest('#view-calculadora')) recalcular(); });
document.addEventListener('change', e => { if (e.target.closest && e.target.closest('#view-calculadora')) recalcular(); });

// ------------------------------------------------------------------ buscar artículo (Pirineos) para un producto
let _calcArtProd = 0, _tCalcArt = null;
function calcBuscarArticulo(i) {
  leerCalculadora();
  _calcArtProd = i;
  document.getElementById('calc-art-q').value = CALC.cons.productos[i].producto || '';
  document.getElementById('calc-art-lista').innerHTML = '';
  abrirHoja('sh-calc-art');
  calcArtBuscar();
  setTimeout(() => document.getElementById('calc-art-q').focus(), 80);
}
function calcArtBuscar() {
  clearTimeout(_tCalcArt);
  _tCalcArt = setTimeout(async () => {
    const q = document.getElementById('calc-art-q').value.trim(), lista = document.getElementById('calc-art-lista');
    if (q.length < 2) { lista.innerHTML = '<div class="empty">Escribe la referencia o la descripción.</div>'; return; }
    lista.innerHTML = '<div class="empty">Buscando...</div>';
    try {
      const d = await api('/calculadora/articulos?q=' + encodeURIComponent(q));
      window._calcArts = d.articulos;
      lista.innerHTML = d.articulos.length ? d.articulos.map((a, k) => `
        <div class="card click" onclick="calcArtElegir(${k})">
          <div class="t-strong">${esc(a.descripcion)}</div>
          <div class="row between"><span class="t-small">${esc(a.referencia)}${a.marca ? ' · ' + esc(a.marca) : ''}</span>
            <span class="t-small">Coste ${eur(a.coste)}</span></div>
        </div>`).join('') : '<div class="empty">Sin resultados.</div>';
    } catch (e) { lista.innerHTML = `<div class="aviso">${esc(e.message)}</div>`; }
  }, 250);
}
function calcArtElegir(k) {
  const a = window._calcArts[k], p = CALC.cons.productos[_calcArtProd];
  p.producto = a.descripcion;
  const f = p.formatos.find(x => !x.coste) || p.formatos[0];
  if (a.coste != null && !f.coste) f.coste = String(a.coste).replace('.', ',');
  cerrarHoja('sh-calc-art');
  pintarCalculadora();
}

// ------------------------------------------------------------------ vista previa y guardar
function calcCuerpo() {
  leerCalculadora();
  const c = CALC;
  if (c.tipo === 'maquina') {
    const m = c.maquina;
    return {cliente: c.cliente, fecha: c.fecha, equipo: {...m.equipo, categoria: m.equipo.proveedor},
      coste_equipo: m.coste_equipo, portes: m.portes, repercutir_portes: m.repercutir_portes, instalacion: m.instalacion,
      margen: m.margen, precio_manual: m.precio_manual || null, columna_precio: m.columna_precio, anadir_lista: m.anadir_lista !== false,
      condiciones: m.condiciones, validez: m.validez, forma_pago: m.forma_pago, garantia: m.garantia, clausula: m.clausula};
  }
  return {cliente: c.cliente, fecha: c.fecha, archivo: c.cons.archivo, numero: c.cons.numero,
    productos: c.cons.productos.map(p => ({...p, formatos: p.formatos.map(f => ({...f, precio_manual: f.precio_manual || null}))}))};
}
async function calcVistaPrevia() {
  const cuerpo = calcCuerpo(), ruta = CALC.tipo === 'maquina' ? '/calculadora/maquina/vista' : '/calculadora/consumibles/vista';
  const v = await conCarga(() => api(ruta, {method: 'POST', body: JSON.stringify(cuerpo)}));
  if (!v) return;
  CALC_VISTA = {cuerpo, tipo: CALC.tipo};
  const filas = v.filas.map((f, i) => `
    <div class="card">${v.filas.length > 1 ? `<div class="tag-seg">Fila ${i + 1}</div>` : ''}
      ${Object.entries(f).map(([k, x]) => `<div class="dato"><span>${esc(k)}</span><span style="white-space:pre-line">${esc(typeof x === 'number' && !Number.isInteger(x) ? x.toLocaleString('es-ES', {minimumFractionDigits: 2, maximumFractionDigits: 4}) : x)}</span></div>`).join('')}
    </div>`).join('');
  const avisos = (CALC.tipo === 'maquina' ? [v.calculo] : v.calculo.flatMap(p => p.formatos)).map(r => r.aviso).filter(Boolean);
  document.getElementById('calc-vista-cuerpo').innerHTML = `
    <div class="aviso info">Se añadirá ${v.filas.length === 1 ? 'esta fila' : `estas ${v.filas.length} filas`} al final de <b>${esc(v.archivo)}</b>${v.hoja ? ` (hoja «${esc(v.hoja)}»)` : ''},
      y el desglose de costes a <b>costos_ofertas.xlsx</b>. Precios en base imponible, sin IVA.
      ${CALC.tipo === 'maquina' ? '<br>El nº de oferta definitivo se toma del Excel justo al guardar.' : ''}</div>
    ${(v.nuevos || []).length ? `<div class="aviso info"><b>Se añadirá a las listas del Excel:</b><br>${v.nuevos.map(esc).join('<br>')}</div>` : ''}
    ${[...new Set(avisos)].map(a => `<div class="aviso">${esc(a)}</div>`).join('')}
    <div class="aviso">No tengas el Excel abierto mientras se guarda.</div>
    ${filas}`;
  abrirHoja('sh-calc-vista');
}
async function calcGuardar() {
  if (!CALC_VISTA) return;
  const ruta = CALC_VISTA.tipo === 'maquina' ? '/calculadora/maquina' : '/calculadora/consumibles';
  const r = await conCarga(() => api(ruta, {method: 'POST', body: JSON.stringify(CALC_VISTA.cuerpo)}));
  if (!r) return;
  cerrarHoja('sh-calc-vista');
  await appAlert(`Oferta ${r.numero} guardada en ${r.archivo}.${r.aviso ? '\n\n' + r.aviso : ''}`, {type: r.aviso ? 'warning' : 'success'});
  // Siguiente oferta en blanco (se vuelve a leer el siguiente nº) y a la lista de ofertas.
  CALC_MAQ = null; CALC_CONS = null; CALC = null; CALC_VISTA = null;
  if (typeof SEG !== 'undefined') SEG = null;
  irA('seguimiento');
}

// ------------------------------------------------------------------ ajustes (solo Master los cambia)
async function calcAjustes() {
  if (!CALC_AJ) CALC_AJ = await conCarga(() => api('/calculadora/ajustes'));
  if (!CALC_AJ) return;
  const a = CALC_AJ.ajustes, ed = CALC_AJ.puede_editar, dis = ed ? '' : 'disabled';
  const f = (etq, id, v) => `<label for="${id}">${etq}</label><input id="${id}" value="${esc(cFmt(v))}" inputmode="decimal" ${dis}>`;
  document.getElementById('calc-aj-cuerpo').innerHTML = `
    ${ed ? '' : '<div class="aviso info">Solo Master puede cambiar estos valores.</div>'}
    <div class="card"><div class="tag-seg">Márgenes por defecto</div>
      <div class="grid3">${f('Máquinas %', 'aj-mm', a.margen_maquinas)}${f('Consumibles %', 'aj-mc', a.margen_consumibles)}${f('Mínimo %', 'aj-min', a.margen_minimo)}</div>
      <label for="aj-col">Columna de precio de máquinas</label>
      <select id="aj-col" ${dis}>${CALC_AJ.columnas_precio_maquinas.map(c => `<option ${c === a.columna_precio_maquinas ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
    </div>
    <div class="card"><div class="tag-seg">Técnicos en Zaragoza</div>
      <div class="grid2">${f('Desplazamiento (€)', 'aj-z-d', a.zaragoza.desplazamiento)}${f('Mano de obra (€/h)', 'aj-z-h', a.zaragoza.mano_obra_hora)}</div>
    </div>
    <div class="card"><div class="tag-seg">Técnicos fuera de Zaragoza</div>
      <div class="grid3">${f('€/km', 'aj-f-km', a.fuera.km)}${f('Viaje (€/h)', 'aj-f-v', a.fuera.hora_viaje)}${f('Mano obra (€/h)', 'aj-f-h', a.fuera.mano_obra_hora)}</div>
    </div>
    <div class="card"><div class="tag-seg">Archivos</div><div id="calc-aj-estado" class="t-small">Comprobando...</div></div>`;
  document.getElementById('calc-aj-pie').innerHTML = ed
    ? `<button class="btn btn-ghost" onclick="cerrarHoja('sh-calc-aj')">Cancelar</button><button class="btn btn-primary" onclick="calcGuardarAjustes()">Guardar</button>`
    : `<button class="btn btn-ghost" onclick="cerrarHoja('sh-calc-aj')">Cerrar</button>`;
  abrirHoja('sh-calc-aj');
  try {
    const e = await api('/calculadora/estado');
    document.getElementById('calc-aj-estado').innerHTML = Object.entries(e.archivos).map(([n, ok]) =>
      `<div class="dato"><span style="text-transform:none; letter-spacing:0;">${esc(n)}</span><span>${ok ? '<span class="badge ok">Accesible</span>' : '<span class="badge bad">No se ve</span>'}</span></div>`).join('')
      + (Object.values(e.archivos).some(x => !x) && e.cuenta ? `<div style="margin-top:8px;">Comparte su carpeta como editor con ${esc(e.cuenta)}.</div>` : '');
  } catch (err) { document.getElementById('calc-aj-estado').textContent = err.message; }
}
async function calcGuardarAjustes() {
  const v = id => document.getElementById(id).value;
  const datos = {margen_maquinas: v('aj-mm'), margen_consumibles: v('aj-mc'), margen_minimo: v('aj-min'), columna_precio_maquinas: v('aj-col'),
    zaragoza: {desplazamiento: v('aj-z-d'), mano_obra_hora: v('aj-z-h')}, fuera: {km: v('aj-f-km'), hora_viaje: v('aj-f-v'), mano_obra_hora: v('aj-f-h')}};
  const r = await conCarga(() => api('/calculadora/ajustes', {method: 'PUT', body: JSON.stringify(datos)}));
  if (!r) return;
  CALC_AJ.ajustes = r.ajustes;
  cerrarHoja('sh-calc-aj');
  if (CALC && document.getElementById('view-calculadora').classList.contains('active')) { leerCalculadora(); pintarCalculadora(); }
}
async function calcNueva() {
  if (CALC && !(await appConfirm('¿Empezar una oferta nueva? Se borra lo que llevas escrito.'))) return;
  CALC = null;
  abrirCalculadora();
}
