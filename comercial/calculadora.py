# comercial/calculadora.py
"""Calculadora de ofertas de máquinas y consumibles.

Regla de precio: precio = coste / (1 - margen). Todo en base imponible, sin IVA y sin comisiones.
Los portes y la instalación, si se repercuten, se suman al coste y el margen se aplica sobre el total.

Ficheros (la cuenta de la app los ve compartidos; NO puede crearlos, solo modificarlos):
  Generacion Ofertas Maquinaria/Datos/Datos_maquinas.xlsx   hoja «Formulario»: una fila por oferta; «Equipos»: máquinas
  Generacion Ofertas Consumibles/Datos/Ofertas_*.xlsx       una fila por producto
  costos_ofertas/costos_ofertas.xlsx                        registro del desglose de costes de cada oferta
  costos_ofertas/ajustes_calculadora.json                   tarifas de instalación y márgenes por defecto
Hay que compartir esas tres carpetas con la cuenta de la app como EDITOR.
En pruebas locales (COMERCIAL_LOCAL_DIR) todos ellos van en <dir>/Ofertas/, como el resto de ofertas.
"""
import copy
import io
import json
import os
import re
import threading
import time
import warnings
import zipfile
from copy import copy as copiar
from datetime import date, datetime
from decimal import ROUND_HALF_UP, Decimal

from openpyxl import load_workbook
from openpyxl.formula.translate import Translator

from comercial import almacen, ofertas, pirineos
from comercial.usuarios import normalizar

# openpyxl no entiende las listas desplegables «modernas» (x14) y las quitaría: se recuperan en _conservar_extensiones().
warnings.filterwarnings('ignore', message='Data Validation extension is not supported')

FICHERO_AJUSTES = 'ajustes_calculadora.json'
FICHERO_COSTES = 'costos_ofertas.xlsx'
HOJA_MAQUINAS = 'Formulario'
COLUMNAS_PRECIO_MAQUINA = ('Precio especial', 'Precio tarifa')

AJUSTES_DEFECTO = {
    'margen_maquinas': 25,
    'margen_consumibles': 30,
    'margen_minimo': 15,
    'zaragoza': {'desplazamiento': 40, 'mano_obra_hora': 40},
    'fuera': {'km': 0.20, 'hora_viaje': 40, 'mano_obra_hora': 40},
    'columna_precio_maquinas': 'Precio especial',
}

COSTES_CAB = ['Fecha registro', 'Comercial', 'Nº Oferta', 'Tipo', 'Archivo', 'Cliente', 'Código cliente', 'Producto / máquina',
              'Formato', 'Coste producto', 'Portes', 'Portes repercutidos', 'Reparto portes (uds)', 'Instalación',
              'Detalle instalación', 'Coste instalación', 'Coste total', 'Margen %', 'Precio (base imponible)', 'Beneficio',
              'Precio fijado a mano']

_lock = threading.RLock()       # una escritura de Excel cada vez (reentrante: guardar también limpia la caché)
_cache = {}


# ====================================================================== números
def r2(x):
    return float(Decimal(str(x)).quantize(Decimal('0.01'), ROUND_HALF_UP))


def num(v, defecto=0.0):
    """Número desde texto en formato español o inglés ('1.234,5', '1234.5', '12,5')."""
    if v is None or v == '':
        return defecto
    if isinstance(v, (int, float)):
        return float(v)
    s = str(v).strip().replace(' ', '').replace('€', '').replace('%', '')
    if ',' in s or re.fullmatch(r'-?\d{1,3}(\.\d{3})+', s):     # '1.234,5' o '18.500' (punto de miles)
        s = s.replace('.', '').replace(',', '.')
    try:
        return float(s)
    except ValueError:
        raise ValueError(f'«{v}» no es un número.')


def _fmt(x):
    return f'{x:g}'.replace('.', ',')


def _texto(v):
    if v is None:
        return ''
    if isinstance(v, float) and v.is_integer():
        v = int(v)
    return ' '.join(str(v).split())


# ====================================================================== cálculo
def precio_desde_margen(coste, margen_pct):
    m = margen_pct / 100
    if not 0 <= m < 1:
        raise ValueError('El margen tiene que estar entre 0 % y 99,99 %.')
    return coste / (1 - m)


def instalacion(datos, aj):
    """Coste de instalación: sin instalación, importe del proveedor, o nuestros técnicos (Zaragoza o fuera)."""
    datos = datos or {}
    tipo = datos.get('tipo') or 'ninguna'
    horas = num(datos.get('horas'))
    if tipo == 'ninguna':
        partidas = []
    elif tipo == 'proveedor':
        partidas = [{'concepto': 'Instalación por el proveedor', 'importe': num(datos.get('importe'))}]
    elif tipo == 'zaragoza':
        z = aj['zaragoza']
        partidas = [{'concepto': 'Desplazamiento en Zaragoza', 'importe': num(z['desplazamiento'])},
                    {'concepto': f"Mano de obra {_fmt(horas)} h × {_fmt(num(z['mano_obra_hora']))} €/h",
                     'importe': horas * num(z['mano_obra_hora'])}]
    elif tipo == 'fuera':
        f = aj['fuera']
        km, hv = num(datos.get('km')), num(datos.get('horas_viaje'))
        partidas = [{'concepto': f"Kilómetros {_fmt(km)} km × {_fmt(num(f['km']))} €/km", 'importe': km * num(f['km'])},
                    {'concepto': f"Horas de viaje {_fmt(hv)} h × {_fmt(num(f['hora_viaje']))} €/h", 'importe': hv * num(f['hora_viaje'])},
                    {'concepto': f"Mano de obra {_fmt(horas)} h × {_fmt(num(f['mano_obra_hora']))} €/h",
                     'importe': horas * num(f['mano_obra_hora'])}]
    else:
        raise ValueError(f'Tipo de instalación desconocido: {tipo}')
    if any(p['importe'] < 0 for p in partidas):
        raise ValueError('La instalación no puede tener importes negativos.')
    for p in partidas:
        p['importe'] = r2(p['importe'])
    return {'tipo': tipo, 'partidas': partidas, 'coste': r2(sum(p['importe'] for p in partidas))}


def _cerrar(coste_total, margen, precio_manual, aj):
    """Precio y margen finales. Si se fija un precio a mano, el margen sale de él."""
    if coste_total < 0:
        raise ValueError('El coste no puede ser negativo.')
    if precio_manual not in (None, ''):
        precio = num(precio_manual)
        if precio <= 0:
            raise ValueError('El precio tiene que ser mayor que 0.')
        margen = (precio - coste_total) / precio * 100
    else:
        precio = precio_desde_margen(coste_total, margen)
    minimo = num(aj.get('margen_minimo'), 0)
    return {'coste_total': r2(coste_total), 'margen': round(margen, 2), 'precio': r2(precio),
            'beneficio': r2(r2(precio) - coste_total), 'precio_manual': precio_manual not in (None, ''),
            'aviso': f'Margen por debajo del mínimo ({_fmt(minimo)} %).' if margen < minimo else ''}


def calcular_maquina(d, aj):
    coste_equipo, portes = num(d.get('coste_equipo')), num(d.get('portes'))
    repercutir = bool(d.get('repercutir_portes', True))
    if coste_equipo < 0 or portes < 0:
        raise ValueError('Los costes no pueden ser negativos.')
    inst = instalacion(d.get('instalacion'), aj)
    margen = num(d.get('margen'), num(aj['margen_maquinas']))
    res = _cerrar(coste_equipo + (portes if repercutir else 0) + inst['coste'], margen, d.get('precio_manual'), aj)
    return {'coste_equipo': r2(coste_equipo), 'portes': r2(portes), 'portes_repercutidos': repercutir, 'instalacion': inst, **res}


def calcular_formato(f, aj):
    """Un formato de un consumible: coste por unidad + portes repartidos (si se repercuten) y margen."""
    coste, portes = num(f.get('coste')), num(f.get('portes'))
    reparto = num(f.get('reparto'), 1) or 1
    repercutir = bool(f.get('repercutir_portes', True))
    if coste < 0 or portes < 0 or reparto <= 0:
        raise ValueError('Coste, portes y unidades de reparto tienen que ser positivos.')
    portes_ud = portes / reparto if repercutir else 0
    margen = num(f.get('margen'), num(aj['margen_consumibles']))
    res = _cerrar(coste + portes_ud, margen, f.get('precio_manual'), aj)
    return {'coste': r2(coste), 'portes': r2(portes), 'reparto': reparto, 'portes_repercutidos': repercutir,
            'portes_unidad': round(portes_ud, 4), **res}


# ====================================================================== ficheros
def _meta(nombre):
    meta = almacen.buscar_compartido(nombre)
    if meta is None:
        correo = almacen.correo_cuenta_servicio()
        raise FileNotFoundError(f'No se ve {nombre}. Comparte su carpeta con la cuenta de la app'
                                + (f' ({correo})' if correo else '') + ' como editor.')
    return meta


def _guardar(meta, contenido, mimetype=almacen.MIME_XLSX):
    """Reemplaza el contenido de un fichero que ya existe (la app no puede crear ficheros)."""
    if meta.get('local'):
        tmp = meta['id'] + f'.{time.time_ns()}.tmp'
        with open(tmp, 'wb') as f:
            f.write(contenido)
        try:
            os.replace(tmp, meta['id'])
        except PermissionError:
            os.remove(tmp)
            raise RuntimeError(f"No se puede escribir {meta['name']}: ciérralo en Excel y vuelve a intentarlo.")
        return
    from googleapiclient.http import MediaIoBaseUpload
    media = MediaIoBaseUpload(io.BytesIO(contenido), mimetype=mimetype, resumable=False)
    almacen._drive().files().update(fileId=meta['id'], media_body=media, supportsAllDrives=True).execute()


def _cargado(nombre, procesar, segundos=600):
    """Lee y procesa un fichero compartido; solo lo vuelve a descargar si ha cambiado (se mira cada 10 minutos)."""
    with _lock:
        e = _cache.get(nombre)
        if e and time.time() - e['visto'] < segundos:
            return e['datos']
    meta = _meta(nombre)
    clave = f"{meta['id']}:{meta.get('modifiedTime')}"
    datos = e['datos'] if e and e['clave'] == clave else procesar(almacen.descargar(meta))
    with _lock:
        _cache[nombre] = {'clave': clave, 'datos': datos, 'visto': time.time()}
    return datos


def _olvidar(nombre):
    with _lock:
        _cache.pop(nombre, None)
    ofertas._cache.pop(nombre, None)      # que el seguimiento de ofertas vea enseguida la nueva


# ====================================================================== ajustes
def _mezclar(base, extra):
    for k, v in (extra or {}).items():
        if isinstance(v, dict) and isinstance(base.get(k), dict):
            _mezclar(base[k], v)
        elif k in base:
            base[k] = v
    return base


def ajustes():
    try:
        _, guardado = _leer_ajustes()
    except Exception:
        guardado = {}
    return _mezclar(copy.deepcopy(AJUSTES_DEFECTO), guardado)


def _leer_ajustes():
    meta = _meta(FICHERO_AJUSTES)
    try:
        return meta, json.loads(almacen.descargar(meta).decode('utf-8'))
    except ValueError:
        return meta, {}


def guardar_ajustes(nuevos):
    a = _mezclar(copy.deepcopy(AJUSTES_DEFECTO), nuevos)
    for k in ('margen_maquinas', 'margen_consumibles', 'margen_minimo'):
        a[k] = num(a[k])
        if not 0 <= a[k] < 100:
            raise ValueError('Los márgenes tienen que estar entre 0 y 99,99 %.')
    for grupo in ('zaragoza', 'fuera'):
        for k in list(a[grupo]):
            a[grupo][k] = num(a[grupo][k])
            if a[grupo][k] < 0:
                raise ValueError('Las tarifas de instalación no pueden ser negativas.')
    if a['columna_precio_maquinas'] not in COLUMNAS_PRECIO_MAQUINA:
        raise ValueError('La columna de precio tiene que ser «Precio especial» o «Precio tarifa».')
    meta, _ = _leer_ajustes()
    _guardar(meta, json.dumps(a, ensure_ascii=False, indent=2).encode('utf-8'), 'application/json')
    return a


# ====================================================================== Excel
def _norm_col(t):
    """Cabecera comparable: sin tildes ni mayúsculas ('Nº Oferta' == 'no oferta')."""
    return normalizar(str(t or '').replace('º', 'o').replace('ª', 'a')).lower()


def _tabla(contenido, hoja=None):
    wb = load_workbook(io.BytesIO(contenido), read_only=True, data_only=True)
    try:
        ws = wb[hoja] if hoja and hoja in wb.sheetnames else wb.worksheets[0]
        it = ws.iter_rows(values_only=True)
        cab = [_texto(c) for c in next(it, ())]
        filas = [dict(zip(cab, f)) for f in it if any(v not in (None, '') for v in f)]
        return [c for c in cab if c], filas
    finally:
        wb.close()


def _ultima_fila(ws):
    """Última fila con algo en la columna A (las hojas traen miles de filas vacías con formato)."""
    for r in range(ws.max_row, 1, -1):
        if ws.cell(r, 1).value not in (None, ''):
            return r
    return 1


class Formula(str):
    """Valor que, si la fila de encima tiene una fórmula en esa columna, se escribe copiando esa fórmula
    (p. ej. la dirección, que el libro busca en su hoja Clientes). Si no la tiene, se escribe el texto."""


def _anadir_filas(contenido, hoja, filas, crear_columnas=False, extra=None):
    """Añade filas (cabecera -> valor) tras la última con datos. Cada celda copia el formato de la fila de encima.
    Con crear_columnas (solo el registro de costes), las columnas que falten se añaden al final de la cabecera.
    extra(wb), si se da, hace más cambios en el mismo libro antes de guardarlo (p. ej. añadir a las listas)."""
    wb = load_workbook(io.BytesIO(contenido))
    if extra:
        extra(wb)
    ws = wb[hoja] if hoja else wb.worksheets[0]
    cols = {_norm_col(c.value): c.column for c in ws[1] if c.value not in (None, '')}
    if crear_columnas:
        ultima = max(cols.values(), default=0)
        for f in filas:
            for k in f:
                if _norm_col(k) not in cols:
                    ultima += 1
                    cab = ws.cell(1, ultima, k)
                    if ultima > 1 and ws.cell(1, ultima - 1).has_style:
                        cab._style = copiar(ws.cell(1, ultima - 1)._style)
                    cols[_norm_col(k)] = ultima
    for f in filas:
        malas = [k for k in f if _norm_col(k) not in cols]
        if malas:
            raise ValueError(f"La hoja «{ws.title}» no tiene las columnas: {', '.join(malas)}.")
    r = _ultima_fila(ws)
    usadas = []
    for f in filas:
        r += 1
        for col in range(1, ws.max_column + 1):
            arriba, celda = ws.cell(r - 1, col), ws.cell(r, col)
            if r > 2 and arriba.has_style and not celda.has_style:
                celda._style = copiar(arriba._style)
        for k, v in f.items():
            if v in (None, ''):
                continue
            celda = ws.cell(r, cols[_norm_col(k)])
            if isinstance(v, Formula):
                arriba = ws.cell(r - 1, celda.column).value
                if isinstance(arriba, str) and arriba.startswith('='):
                    celda.value = Translator(arriba, origin=ws.cell(r - 1, celda.column).coordinate).translate_formula(celda.coordinate)
                    continue
                v = str(v)
            celda.value = v
            if isinstance(v, (date, datetime)) and 'd' not in (celda.number_format or '').lower():
                celda.number_format = 'DD/MM/YYYY'
        usadas.append(r)
    out = io.BytesIO()
    wb.save(out)
    return _conservar_extensiones(contenido, out.getvalue()), usadas


_NS_MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
_NS_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'


def _hojas_xml(z):
    import xml.etree.ElementTree as ET
    wb = ET.fromstring(z.read('xl/workbook.xml'))
    rels = {r.get('Id'): r.get('Target') for r in ET.fromstring(z.read('xl/_rels/workbook.xml.rels'))}
    out = {}
    for s in wb.iter(f'{{{_NS_MAIN}}}sheet'):
        t = rels.get(s.get(f'{{{_NS_REL}}}id'), '')
        out[s.get('name')] = t.lstrip('/') if t.startswith('/') else 'xl/' + t
    return out


def _extlst_hoja(xml):
    """El <extLst> hijo directo de <worksheet> (siempre es su último elemento), o None."""
    fin = xml.rfind(b'</worksheet>')
    cierre = xml.rfind(b'</extLst>', 0, fin)
    if cierre < 0 or xml[cierre + 9:fin].strip():
        return None
    cierre += 9
    pos = cierre
    while True:
        ini = xml.rfind(b'<extLst', 0, pos)
        if ini < 0:
            return None
        trozo = xml[ini:cierre]
        if trozo.count(b'<extLst') == trozo.count(b'</extLst>'):
            return trozo
        pos = ini


def _ns_raiz(xml):
    m = re.search(rb'<worksheet\b[^>]*>', xml)
    return m, (dict(re.findall(rb'xmlns:(\w+)="([^"]+)"', m.group(0))) if m else {})


def _conservar_extensiones(original, nuevo):
    """openpyxl borra las extensiones de cada hoja (p. ej. las listas desplegables de los Ofertas_*.xlsx):
    se vuelven a copiar del fichero original."""
    zo, zn = zipfile.ZipFile(io.BytesIO(original)), zipfile.ZipFile(io.BytesIO(nuevo))
    ho, hn = _hojas_xml(zo), _hojas_xml(zn)
    cambios = {}
    for nombre, ruta_o in ho.items():
        ruta_n = hn.get(nombre)
        if not ruta_n or ruta_o not in zo.namelist():
            continue
        ext = _extlst_hoja(zo.read(ruta_o))
        xml = zn.read(ruta_n)
        if not ext or _extlst_hoja(xml):
            continue
        _, ns_o = _ns_raiz(zo.read(ruta_o))
        m, ns_n = _ns_raiz(xml)
        faltan = b''.join(b' xmlns:%s="%s"' % (p, u) for p, u in ns_o.items() if p not in ns_n and p != b'mc')
        raiz = m.group(0)
        xml = xml.replace(raiz, (raiz[:-2] + faltan + b'/>') if raiz.endswith(b'/>') else (raiz[:-1] + faltan + b'>'), 1)
        fin = xml.rfind(b'</worksheet>')
        cambios[ruta_n] = xml[:fin] + ext + xml[fin:]
    if not cambios:
        return nuevo
    out = io.BytesIO()
    with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as z:
        for item in zn.infolist():
            z.writestr(item, cambios.get(item.filename, zn.read(item.filename)))
    return out.getvalue()


# ====================================================================== maestros
def clientes(q, limite=25):
    palabras = normalizar(q).split()
    out = []
    for c in pirineos.clientes().values():
        if palabras and not all(p in normalizar(f"{c['codigo']} {c['nombre']} {c['nombre_comercial']} {c['poblacion']} {c['nif']}")
                                for p in palabras):
            continue
        out.append(_cliente(c))
        if len(out) >= limite:
            break
    return out


def _direccion(c):
    lugar = ' '.join(x for x in (c.get('cp'), c.get('poblacion')) if x)
    if c.get('provincia') and normalizar(c['provincia']) not in normalizar(c.get('poblacion')):
        lugar += f" ({c['provincia']})"
    return ' · '.join(x for x in (c.get('direccion'), lugar.strip()) if x)


def _cliente(c):
    try:
        dirs = libro_maquinas()['direcciones']
    except Exception:
        dirs = {}
    return {'codigo': c['codigo'], 'nombre': c['nombre'], 'nombre_comercial': c['nombre_comercial'],
            'poblacion': c['poblacion'], 'direccion_oferta': dirs.get(c['codigo']) or _direccion(c)}


def cliente(codigo):
    c = pirineos.clientes().get(str(codigo))
    return _cliente(c) if c else None


def articulos(q, limite=25):
    palabras = normalizar(q).split()
    if not palabras:
        return []
    out = []
    for a in pirineos.articulos().values():
        if all(p in a['_buscar'] for p in palabras):
            out.append({'referencia': a['referencia'], 'descripcion': a['descripcion'], 'familia': a['familia'],
                        'marca': a['marca'], 'coste': a['coste'], 'tarifa1': a['tarifas']['1']})
            if len(out) >= limite:
                break
    return out


def _procesar_maquinas(contenido):
    _, eq = _tabla(contenido, 'Equipos')
    equipos = [{'maquina': _texto(f.get('Equipo')), 'proveedor': _texto(f.get('Proveedor')),
                'descripcion': str(f.get('Descripción') or '').strip(),'caracteristicas': str(f.get('Características') or '').strip()}
               for f in eq if _texto(f.get('Equipo'))]
    _, cl = _tabla(contenido, 'Clientes')
    direcciones = {_texto(f.get('Código cliente')): str(f.get('Dirección para oferta') or '').strip()
                   for f in cl if _texto(f.get('Código cliente')) and f.get('Dirección para oferta')}
    # Lo que darían las fórmulas de la hoja Formulario: Dirección = Clientes!G buscando el nombre en Clientes!F;
    # Descripción y Características = Equipos!C y D buscando la máquina en Equipos!A.
    dir_formula = {_clave_excel(f.get('Nombre seleccionable')): str(f.get('Dirección vinculada') or '')
                   for f in cl if _texto(f.get('Nombre seleccionable'))}
    eq_formula = {_clave_excel(e['maquina']): e for e in equipos}
    _, form = _tabla(contenido, HOJA_MAQUINAS)
    ult = next((f for f in reversed(form) if _texto(f.get('Cliente'))), {})
    ultimos = {k: str(ult.get(k) or '') for k in ('Condiciones', 'Validez oferta', 'Forma de pago', 'Garantia', 'Clausula extra')}
    return {'equipos': equipos, 'direcciones': direcciones, 'ultimos': ultimos, 'siguiente': _siguiente_maquina(form),
            'dir_formula': dir_formula, 'eq_formula': eq_formula, 'proveedores': _listas_proveedores(contenido, equipos)}


# ---------------------------------------------------------------- listas desplegables del Excel
# Datos_maquinas.xlsx: hoja «Listas». Columna A = proveedores (nombre «Proveedores»); cada proveedor tiene su columna de
# máquinas, con el nombre «ListaProveedorN» (N = su posición en Proveedores). En Formulario, la Máquina (E) se elige
# de INDIRECT("ListaProveedor"&MATCH(Proveedor,...)). Ofertas_*.xlsx: hoja «Lista», columna A = productos.
HOJA_LISTAS, HOJA_LISTA_PRODUCTOS = 'Listas', 'Lista'


def _nombres(wb):
    """{nombre: texto de la referencia} de los nombres definidos del libro (openpyxl 3.0 y 3.1)."""
    dn = wb.defined_names
    if hasattr(dn, 'items'):
        return {k: v.attr_text for k, v in dn.items()}
    return {d.name: d.attr_text for d in dn.definedName}


def _poner_nombre(wb, nombre, ref):
    from openpyxl.workbook.defined_name import DefinedName
    dn = wb.defined_names
    if hasattr(dn, 'items'):
        if nombre in dn:
            dn[nombre].attr_text = ref
        else:
            dn[nombre] = DefinedName(nombre, attr_text=ref)
    else:
        d = dn.get(nombre)
        if d:
            d.attr_text = ref
        else:
            dn.append(DefinedName(nombre, attr_text=ref))


def _rango(ref):
    """'Listas!$C$2:$C$217' -> ('C', 2, 217)."""
    m = re.search(r'\$?([A-Z]+)\$?(\d+)(?::\$?[A-Z]+\$?(\d+))?$', ref or '')
    return (m.group(1), int(m.group(2)), int(m.group(3) or m.group(2))) if m else None


def _columna_proveedores(wb):
    """[(proveedor, letra de su columna en Listas)] en el orden de la lista Proveedores."""
    ws, nombres = wb[HOJA_LISTAS], _nombres(wb)
    r = _rango(nombres.get('Proveedores'))
    if not r:
        return []
    out = []
    for i, fila in enumerate(range(r[1], r[2] + 1), start=1):
        prov = _texto(ws[f'{r[0]}{fila}'].value)
        lista = _rango(nombres.get(f'ListaProveedor{i}'))
        if prov:
            out.append((prov, lista[0] if lista else None))
    return out


def _listas_proveedores(contenido, equipos):
    """[{proveedor, maquinas}] con las máquinas de la hoja Listas y las de la hoja Equipos de ese proveedor."""
    try:
        wb = load_workbook(io.BytesIO(contenido), data_only=True)
        ws, out = wb[HOJA_LISTAS], []
        for prov, col in _columna_proveedores(wb):
            maquinas = []
            if col:
                maquinas = [_texto(c.value) for c in ws[col][1:] if _texto(c.value)]
            out.append({'proveedor': prov, 'maquinas': maquinas})
        wb.close()
    except Exception:
        out = []
    vistos = {o['proveedor'].upper(): o for o in out}
    for e in equipos:
        o = vistos.get(e['proveedor'].upper())
        if o is None and e['proveedor']:
            o = vistos[e['proveedor'].upper()] = {'proveedor': e['proveedor'], 'maquinas': []}
            out.append(o)
        if o is not None and e['maquina'] not in o['maquinas']:
            o['maquinas'].append(e['maquina'])
    return out


def _anadir_maquina_a_listas(wb, proveedor, maquina, descripcion, caracteristicas):
    """Añade la máquina (y si hace falta el proveedor) a la hoja Listas, ampliando sus nombres, y a la hoja Equipos para
    que las fórmulas de Formulario encuentren su descripción. Devuelve lo que se ha añadido."""
    hecho = []
    if not proveedor or HOJA_LISTAS not in wb.sheetnames:
        return hecho
    ws, nombres = wb[HOJA_LISTAS], _nombres(wb)
    provs = _columna_proveedores(wb)
    pos = next((i for i, (p, _) in enumerate(provs, start=1) if p.upper() == proveedor.upper()), None)
    if pos is None:
        r = _rango(nombres.get('Proveedores'))
        if not r:
            return hecho
        fila = r[2] + 1
        ws[f'{r[0]}{fila}'] = proveedor
        _poner_nombre(wb, 'Proveedores', f"{HOJA_LISTAS}!${r[0]}${r[1]}:${r[0]}${fila}")
        provs.append((proveedor, None))
        pos = len(provs)
        hecho.append(f'proveedor «{proveedor}»')
    col = provs[pos - 1][1]
    if not col:
        from openpyxl.utils import column_index_from_string, get_column_letter
        usadas = [_rango(v)[0] for k, v in _nombres(wb).items() if k.startswith('ListaProveedor') and _rango(v)]
        col = get_column_letter(max([column_index_from_string(c) for c in usadas] + [2]) + 1)
        ws[f'{col}1'] = proveedor
        _poner_nombre(wb, f'ListaProveedor{pos}', f"{HOJA_LISTAS}!${col}$2:${col}$2")
    actuales = [_texto(c.value).upper() for c in ws[col][1:]]
    if maquina.upper() not in actuales:
        ultima = max([i for i, v in enumerate(actuales, start=2) if v] + [1])
        ws[f'{col}{ultima + 1}'] = maquina
        antes = _rango(_nombres(wb).get(f'ListaProveedor{pos}'))
        fin = max(ultima + 1, antes[2] if antes else 2)       # sin acortar rangos que ya dejaban sitio libre
        _poner_nombre(wb, f'ListaProveedor{pos}', f"{HOJA_LISTAS}!${col}$2:${col}${fin}")
        hecho.append(f'máquina «{maquina}» en la lista de {proveedor}')
    if 'Equipos' in wb.sheetnames:
        eq = wb['Equipos']
        if maquina.upper() not in {_texto(c.value).upper() for c in eq['A'][1:]}:
            r = _ultima_fila(eq) + 1
            for col_i in range(1, eq.max_column + 1):
                if eq.cell(r - 1, col_i).has_style:
                    eq.cell(r, col_i)._style = copiar(eq.cell(r - 1, col_i)._style)
            for col_i, v in enumerate((maquina, proveedor, descripcion, caracteristicas), start=1):
                eq.cell(r, col_i).value = v or None
            hecho.append(f'equipo «{maquina}» en la hoja Equipos')
    return hecho


def _productos_lista(contenido):
    try:
        wb = load_workbook(io.BytesIO(contenido), read_only=True, data_only=True)
        try:
            if HOJA_LISTA_PRODUCTOS not in wb.sheetnames:
                return []
            vistos, out = set(), []
            for (v,) in wb[HOJA_LISTA_PRODUCTOS].iter_rows(max_col=1, values_only=True):
                t = _texto(v)
                if t and t.upper() not in vistos:
                    vistos.add(t.upper())
                    out.append(t)
            return out
        finally:
            wb.close()
    except Exception:
        return []


def _anadir_productos_a_lista(wb, nombres):
    """Añade a la hoja Lista (columna A, la del desplegable de Producto) los productos que no estén."""
    if HOJA_LISTA_PRODUCTOS not in wb.sheetnames:
        return []
    ws = wb[HOJA_LISTA_PRODUCTOS]
    actuales = {_texto(c.value).upper() for c in ws['A']}
    hecho = []
    for n in nombres:
        if n.upper() in actuales:
            continue
        r = _ultima_fila(ws) + 1 if ws['A1'].value not in (None, '') else 1
        if r > 1 and ws.cell(r - 1, 1).has_style:
            ws.cell(r, 1)._style = copiar(ws.cell(r - 1, 1)._style)
        ws.cell(r, 1).value = n
        actuales.add(n.upper())
        hecho.append(f'producto «{n}» en la hoja Lista')
    return hecho


def _clave_excel(t):
    """Nombre tal como lo busca el generador de PDF de máquinas (que resuelve las fórmulas sin calcular): exacto, sin
    espacios en los extremos. Excel es más permisivo; así la fórmula solo se deja cuando funciona en los dos."""
    return str(t or '').strip()


def _igual(a, b):
    return ' '.join(str(a or '').split()) == ' '.join(str(b or '').split())


def _siguiente_maquina(filas):
    """Nº de oferta de máquina: año en dos cifras + correlativo (260334). Si no hay ninguna del año, AA0001."""
    yy = date.today().strftime('%y')
    nums = [int(n) for n in (_texto(f.get('Nº Oferta')) for f in filas) if n.isdigit() and len(n) == 6 and n.startswith(yy)]
    return max(nums) + 1 if nums else int(yy + '0001')


def libro_maquinas():
    return _cargado(ofertas.FICHERO_MAQUINARIA, _procesar_maquinas)


def _procesar_consumibles(contenido):
    cab, filas = _tabla(contenido)
    textos = [_texto(f.get(cab[0])) for f in filas] if cab else []
    ultimo = next((t for t in reversed(textos) if t and not t.isdigit()), '')
    return {'columnas': cab, 'siguiente': ultimo or 'OFERTA ESPECIAL', 'productos': _productos_lista(contenido)}


def archivos_consumibles():
    out = []
    for nombre, familia in ofertas.FICHEROS_CONSUMIBLES.items():
        try:
            info = _cargado(nombre, _procesar_consumibles)
            out.append({'archivo': nombre, 'familia': familia, **info})
        except Exception as e:
            out.append({'archivo': nombre, 'familia': familia, 'columnas': [], 'siguiente': '', 'error': str(e)})
    return out


# ====================================================================== preparar y guardar ofertas
def _fecha(v):
    return datetime.strptime(str(v)[:10], '%Y-%m-%d').date() if v else date.today()


def _cliente_oferta(c):
    c = c or {}
    if not _texto(c.get('nombre')):
        raise ValueError('Elige un cliente.')
    return {'codigo': _texto(c.get('codigo')), 'nombre': _texto(c.get('nombre')),
            'direccion_oferta': str(c.get('direccion_oferta') or '').strip()}


def _fila_costes(usuario, numero, tipo, archivo, cli, producto, formato, calc):
    inst = calc.get('instalacion') or {}
    nombres = {'ninguna': 'Sin instalación', 'proveedor': 'Proveedor', 'zaragoza': 'Técnicos Sugraf · Zaragoza',
               'fuera': 'Técnicos Sugraf · fuera de Zaragoza'}
    return {'Fecha registro': datetime.now().replace(microsecond=0), 'Comercial': usuario, 'Nº Oferta': numero, 'Tipo': tipo,
            'Archivo': archivo, 'Cliente': cli['nombre'], 'Código cliente': cli['codigo'], 'Producto / máquina': producto,
            'Formato': formato, 'Coste producto': calc.get('coste_equipo', calc.get('coste')), 'Portes': calc['portes'],
            'Portes repercutidos': 'Sí' if calc['portes_repercutidos'] else 'No', 'Reparto portes (uds)': calc.get('reparto'),
            'Instalación': nombres.get(inst.get('tipo'), '') if inst else '',
            'Detalle instalación': ' + '.join(p['concepto'] for p in inst.get('partidas', [])),
            'Coste instalación': inst.get('coste') if inst else None, 'Coste total': calc['coste_total'],
            'Margen %': calc['margen'], 'Precio (base imponible)': calc['precio'], 'Beneficio': calc['beneficio'],
            'Precio fijado a mano': 'Sí' if calc['precio_manual'] else 'No'}


def oferta_maquina(p, usuario, libro=None):
    """Calcula y prepara la fila de Datos_maquinas.xlsx, sin escribir nada."""
    libro = libro or libro_maquinas()
    a = ajustes()
    calc = calcular_maquina(p, a)
    cli = _cliente_oferta(p.get('cliente'))
    eq = p.get('equipo') or {}
    if not _texto(eq.get('maquina')):
        raise ValueError('Elige o escribe la máquina.')
    col = p.get('columna_precio') or a['columna_precio_maquinas']
    if col not in COLUMNAS_PRECIO_MAQUINA:
        raise ValueError('La columna de precio tiene que ser «Precio especial» o «Precio tarifa».')
    numero = libro['siguiente']
    # Si el texto es justo el que daría la fórmula del libro, se deja la fórmula (como en las filas hechas a mano).
    direccion = cli['direccion_oferta']
    if _clave_excel(cli['nombre']) in libro['dir_formula'] and _igual(direccion, libro['dir_formula'][_clave_excel(cli['nombre'])]):
        direccion = Formula(direccion)
    descripcion, caract = str(eq.get('descripcion') or '').strip(), str(eq.get('caracteristicas') or '').strip()
    base = libro['eq_formula'].get(_clave_excel(eq['maquina']))
    if base and _igual(descripcion, base['descripcion']):
        descripcion = Formula(descripcion)
    if base and _igual(caract, base['caracteristicas']):
        caract = Formula(caract)
    fila = {'Nº Oferta': numero, 'Fecha': _fecha(p.get('fecha')), 'Cliente': cli['nombre'], 'Direccion': direccion,
            'Maquina': _texto(eq['maquina']), 'Descripcion': descripcion, 'Caracteristicas': caract, col: calc['precio'],
            'Condiciones': p.get('condiciones', ''), 'Validez oferta': p.get('validez', ''), 'Forma de pago': p.get('forma_pago', ''),
            'Garantia': p.get('garantia', ''), 'Clausula extra': p.get('clausula', ''),
            'Categoria': _texto(eq.get('categoria') or eq.get('proveedor'))}
    costes = [_fila_costes(usuario, numero, 'Máquina', ofertas.FICHERO_MAQUINARIA, cli, fila['Maquina'], '', calc)]
    # Máquina o proveedor que no están en los desplegables del libro: se añaden al guardar (si no se ha desmarcado).
    proveedor, maquina = fila['Categoria'], fila['Maquina']
    nuevos, extra = [], None
    if p.get('anadir_lista', True) and proveedor:
        lista = next((o for o in libro.get('proveedores', []) if o['proveedor'].upper() == proveedor.upper()), None)
        if lista is None:
            nuevos.append(f'Proveedor nuevo «{proveedor}» en la hoja Listas')
        if lista is None or maquina.upper() not in {m.upper() for m in lista['maquinas']}:
            nuevos.append(f'Máquina «{maquina}» en la lista de {proveedor} y en la hoja Equipos')
        if nuevos:
            d, c = str(descripcion), str(caract)
            extra = lambda wb: _anadir_maquina_a_listas(wb, proveedor, maquina, d, c)  # noqa: E731
    return {'archivo': ofertas.FICHERO_MAQUINARIA, 'hoja': HOJA_MAQUINAS, 'numero': numero, 'filas': [fila], 'calculo': calc,
            'costes': costes, 'nuevos': nuevos, 'extra': extra}


FIJAS = {'no oferta', 'fecha', 'cliente', 'producto', 'margen', 'origen (archivo)', 'observaciones'}


def oferta_consumibles(p, usuario):
    """Calcula cada formato y prepara una fila por producto en el Ofertas_*.xlsx elegido, sin escribir nada."""
    a = ajustes()
    archivo = p.get('archivo') or ''
    if archivo not in ofertas.FICHEROS_CONSUMIBLES:
        raise ValueError('Elige el archivo de ofertas de consumibles.')
    info = _cargado(archivo, _procesar_consumibles)
    cols = {_norm_col(c): c for c in info['columnas']}
    cli = _cliente_oferta(p.get('cliente'))
    productos = p.get('productos') or []
    if not productos:
        raise ValueError('Añade al menos un producto.')
    numero = _texto(p.get('numero')) or info['siguiente']
    numero = int(numero) if numero.isdigit() else numero
    fecha = _fecha(p.get('fecha'))
    filas, costes, calculos, nuevos_prod = [], [], [], []
    for prod in productos:
        nombre = _texto(prod.get('producto'))
        if not nombre:
            raise ValueError('Hay un producto sin nombre.')
        formatos = prod.get('formatos') or []
        if not formatos:
            raise ValueError(f'«{nombre}» no tiene formatos.')
        fila = {'Nº Oferta': numero, 'Fecha': fecha, 'Cliente': cli['nombre'], 'Producto': nombre}
        calc_prod = []
        for f in formatos:
            c = calcular_formato(f, a)
            calc_prod.append(c)
            cp = cols.get(_norm_col(f.get('columna_precio')))
            if not cp or _norm_col(cp) in FIJAS:
                raise ValueError(f'«{nombre}»: elige en qué columna va el precio de cada formato.')
            if cp in fila:
                raise ValueError(f'«{nombre}»: dos formatos van a la misma columna «{cp}».')
            fila[cp] = c['precio']
            cf = cols.get(_norm_col(f.get('columna_formato')))
            if cf and _texto(f.get('formato')):
                fila[cf] = _texto(f['formato'])
            cc = cols.get(_norm_col(f.get('columna_coste')))
            if cc:
                fila[cc] = c['coste_total']
            costes.append(_fila_costes(usuario, numero, 'Consumible', archivo, cli, nombre, _texto(f.get('formato')) or cp, c))
        if 'margen' in cols:
            fila[cols['margen']] = round(calc_prod[0]['margen'] / 100, 4)
        if 'origen (archivo)' in cols:
            fila[cols['origen (archivo)']] = f'Calculadora SAT ({usuario})'
        if 'observaciones' in cols and _texto(prod.get('observaciones')):
            fila[cols['observaciones']] = _texto(prod['observaciones'])
        filas.append(fila)
        calculos.append({'producto': nombre, 'formatos': calc_prod})
        if prod.get('anadir_lista', True) and nombre.upper() not in {x.upper() for x in info.get('productos', [])} \
                and nombre not in nuevos_prod:
            nuevos_prod.append(nombre)
    extra = (lambda wb: _anadir_productos_a_lista(wb, nuevos_prod)) if nuevos_prod else None
    return {'archivo': archivo, 'hoja': None, 'numero': numero, 'filas': filas, 'calculo': calculos, 'costes': costes,
            'nuevos': [f'Producto «{n}» en la lista de productos (hoja Lista)' for n in nuevos_prod], 'extra': extra}


def guardar_maquina(p, usuario):
    with _lock:
        meta = _meta(ofertas.FICHERO_MAQUINARIA)
        contenido = almacen.descargar(meta)
        # El nº se calcula con el libro recién descargado, por si alguien ha añadido otra oferta mientras tanto.
        prep = oferta_maquina(p, usuario, _procesar_maquinas(contenido))
        return _escribir(prep, meta, contenido)


def guardar_consumibles(p, usuario):
    prep = oferta_consumibles(p, usuario)
    with _lock:
        meta = _meta(prep['archivo'])
        return _escribir(prep, meta, almacen.descargar(meta))


def _escribir(prep, meta, contenido):
    """Escribe las filas de la oferta y después su desglose en el registro de costes."""
    nuevo, filas = _anadir_filas(contenido, prep['hoja'], prep['filas'], extra=prep.get('extra'))
    _guardar(meta, nuevo)
    _olvidar(prep['archivo'])
    aviso = ''
    try:
        mc = _meta(FICHERO_COSTES)
        reg, _ = _anadir_filas(almacen.descargar(mc), None, prep['costes'], crear_columnas=True)
        _guardar(mc, reg)
    except Exception as e:
        aviso = f'La oferta se ha guardado, pero no el desglose de costes en {FICHERO_COSTES}: {e}'
    return {'numero': prep['numero'], 'archivo': prep['archivo'], 'filas_excel': filas, 'aviso': aviso}


def estado():
    out = {}
    for nombre in (ofertas.FICHERO_MAQUINARIA, *ofertas.FICHEROS_CONSUMIBLES, FICHERO_COSTES, FICHERO_AJUSTES):
        try:
            out[nombre] = almacen.buscar_compartido(nombre) is not None
        except Exception:
            out[nombre] = False
    return {'archivos': out, 'cuenta': almacen.correo_cuenta_servicio()}
