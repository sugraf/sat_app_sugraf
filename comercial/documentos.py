# comercial/documentos.py
"""Sección «Documentos» de la app comercial: tarifas, ofertas especiales, catálogos...

Todo sale de la carpeta de Drive  Mi unidad/SAT-App/Comerciales/Documentos  (en el ordenador:
H:\\Mi unidad\\SAT-App\\Comerciales\\Documentos). Cada subcarpeta es una sección de la app y cada
fichero (PDF, imagen u Office) un documento. Para cambiar algo basta con subir, mover o borrar
ficheros en Drive: la app vuelve a leer la carpeta cada pocos minutos.

- Arriba salen primero Tarifas, Ofertas especiales y Catálogos; el resto por orden alfabético.
- Si el nombre de un fichero lleva «hasta DD-MM-AAAA» (o AAAA-MM-DD), es una oferta con fecha de
  fin: la app enseña hasta cuándo vale y, cuando caduca, la oculta a los comerciales (master la
  sigue viendo, marcada como caducada).
- Para poder verlos en el móvil (visor de Drive) y descargar los grandes, la app da a cada
  documento acceso de lectura «cualquiera con el enlace» la primera vez que alguien lo abre.
  Solo a ficheros de esta carpeta: nunca a otros de Drive.
"""
import io
import os
import re
import threading
import time
import unicodedata
from datetime import date

from comercial import almacen

NOMBRE_CARPETA = 'Documentos'
ORDEN_SECCIONES = ['tarifas', 'ofertas especiales', 'catalogos']
CARPETAS_EXCLUIDAS = {'precios_no aparecer en documentos'}
ARCHIVOS_EXCLUIDOS = {'catalogo_ofertas_genericas.xlsx'}
EXTENSIONES = ('.pdf', '.jpg', '.jpeg', '.png', '.webp', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx')
MIME_GOOGLE = {   # Documentos, hojas y presentaciones de Google: se exportan a PDF
    'application/vnd.google-apps.document', 'application/vnd.google-apps.spreadsheet', 'application/vnd.google-apps.presentation'}
MAX_DIRECTO = 4 * 1024 * 1024    # más que esto no cabe en una respuesta de Vercel: se baja por trozos
TROZO = 3 * 1024 * 1024          # tamaño de cada trozo de los documentos grandes (cabe holgado en una respuesta de Vercel)
CACHE_SEG = 300

_lock = threading.Lock()
_cache = {'t': 0, 'arbol': None, 'ficheros': {}}
_publicos = set()


def _sin_tildes(t):
    return ''.join(c for c in unicodedata.normalize('NFD', t) if unicodedata.category(c) != 'Mn').lower().strip()


def _titulo(nombre):
    """Nombre que se enseña: sin extensión ni números de orden delante («1. Tarifas» -> «Tarifas»)."""
    base = re.sub(r'\.[A-Za-z0-9]{2,5}$', '', nombre)
    return re.sub(r'^\s*\d{1,2}\s*[.\-_)]\s*', '', base).strip() or base


def _hasta(nombre):
    """Fecha de fin («hasta 31-12-2026», «hasta 31/12/26» o «hasta 2026-12-31») o None."""
    m = re.search(r'hasta\s+(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})', nombre, re.I)
    try:
        if m:
            d, mes, a = int(m.group(1)), int(m.group(2)), int(m.group(3))
            return date(a + 2000 if a < 100 else a, mes, d)
        m = re.search(r'hasta\s+(\d{4})-(\d{1,2})-(\d{1,2})', nombre, re.I)
        if m:
            return date(int(m.group(1)), int(m.group(2)), int(m.group(3)))
    except ValueError:
        return None
    return None


def _orden(carpeta):
    k = _sin_tildes(_titulo(carpeta['nombre']))
    return (ORDEN_SECCIONES.index(k) if k in ORDEN_SECCIONES else len(ORDEN_SECCIONES), k)


def _hijos(drive, id_carpeta):
    salida, token = [], None
    while True:
        r = drive.files().list(q=f"'{id_carpeta}' in parents and trashed = false",
                               fields='nextPageToken, files(id, name, mimeType, size, modifiedTime)', pageSize=200, pageToken=token,
                               supportsAllDrives=True, includeItemsFromAllDrives=True).execute()
        salida += r.get('files', [])
        token = r.get('nextPageToken')
        if not token:
            return salida


def _carpeta_documentos(drive):
    comercial = almacen._carpeta_comercial(drive)
    r = drive.files().list(q=f"'{comercial}' in parents and name = '{NOMBRE_CARPETA}' and mimeType = '{almacen.MIME_CARPETA}' and trashed = false",
                           fields='files(id)', orderBy='createdTime', supportsAllDrives=True, includeItemsFromAllDrives=True).execute().get('files', [])
    if not r:
        raise RuntimeError('No existe la carpeta SAT-App/Comerciales/Documentos en Drive.')
    return r[0]['id']


def _leer(drive, id_carpeta, nombre, ruta, ficheros, profundidad=0):
    carpeta = {'id': id_carpeta, 'nombre': _titulo(nombre), 'carpetas': [], 'documentos': []}
    for f in _hijos(drive, id_carpeta):
        if f['mimeType'] == almacen.MIME_CARPETA:
            if _sin_tildes(f['name']) in CARPETAS_EXCLUIDAS:
                continue
            if profundidad < 6:
                carpeta['carpetas'].append(_leer(drive, f['id'], f['name'], ruta + [_titulo(f['name'])], ficheros, profundidad + 1))
            continue
        if _sin_tildes(f['name']) in ARCHIVOS_EXCLUIDOS:
            continue
        google = f['mimeType'] in MIME_GOOGLE
        if not google and not f['name'].lower().endswith(EXTENSIONES):
            continue      # .txt de ayuda, desktop.ini...
        hasta = _hasta(f['name'])
        doc = {'id': f['id'], 'nombre': _titulo(f['name']), 'fichero': f['name'] + ('.pdf' if google else ''),
               'tipo': 'pdf' if google or f['name'].lower().endswith('.pdf') else f['name'].rsplit('.', 1)[-1].lower(),
               'tamano': int(f.get('size') or 0), 'modificado': (f.get('modifiedTime') or '')[:10],
               'hasta': hasta.isoformat() if hasta else '', 'ruta': ruta, 'google': google, 'mime': f['mimeType']}
        carpeta['documentos'].append(doc)
        ficheros[f['id']] = doc
    carpeta['carpetas'].sort(key=_orden)
    carpeta['documentos'].sort(key=lambda d: _sin_tildes(d['nombre']))
    return carpeta


def arbol(forzar=False):
    """(árbol, {id: documento}). Se vuelve a leer de Drive cada CACHE_SEG segundos."""
    with _lock:
        if not forzar and _cache['arbol'] and time.time() - _cache['t'] < CACHE_SEG:
            return _cache['arbol'], _cache['ficheros']
        drive = almacen._drive()
        ficheros = {}
        raiz = _leer(drive, _carpeta_documentos(drive), NOMBRE_CARPETA, [], ficheros)
        _cache.update(t=time.time(), arbol=raiz, ficheros=ficheros)
        return raiz, ficheros


def para_usuario(raiz, ver_caducadas):
    """Copia del árbol sin las ofertas caducadas (salvo para master) y sin carpetas vacías."""
    hoy = date.today().isoformat()

    def filtrar(c):
        docs = []
        for d in c['documentos']:
            d = dict(d, caducado=bool(d['hasta'] and d['hasta'] < hoy))
            if d['caducado'] and not ver_caducadas:
                continue
            docs.append(d)
        subs = [x for x in (filtrar(s) for s in c['carpetas']) if x['documentos'] or x['carpetas']]
        return dict(c, documentos=docs, carpetas=subs)
    return filtrar(raiz)


def documento(id_doc):
    """El documento con ese id si está en la carpeta Documentos; si no, None (no se sirve nada más de Drive)."""
    _, ficheros = arbol()
    if id_doc not in ficheros:
        _, ficheros = arbol(forzar=True)
    return ficheros.get(id_doc)


def contenido(doc):
    """Bytes del documento (los de Google, exportados a PDF)."""
    from googleapiclient.http import MediaIoBaseDownload
    drive = almacen._drive()
    if doc['google']:
        peticion = drive.files().export_media(fileId=doc['id'], mimeType='application/pdf')
    else:
        peticion = drive.files().get_media(fileId=doc['id'], supportsAllDrives=True)
    fh = io.BytesIO()
    descarga = MediaIoBaseDownload(fh, peticion, chunksize=8 * 1024 * 1024)
    terminado = False
    while not terminado:
        _, terminado = descarga.next_chunk()
    return fh.getvalue()


def contenido_interno(partes):
    """Lee un fichero bajo Documentos sin publicarlo en el listado comercial.

    `partes` incluye subcarpetas y nombre del fichero, por ejemplo
    ['Precios_no aparecer en documentos', 'Precios_vinilo_corte.xlsx'].
    """
    partes = list(partes)
    if not partes:
        return None
    base = almacen._local_dir()
    if base:
        ruta = os.path.join(base, NOMBRE_CARPETA, *partes)
        return open(ruta, 'rb').read() if os.path.isfile(ruta) else None
    drive = almacen._drive()
    padre = _carpeta_documentos(drive)
    for sub in partes[:-1]:
        encontrado = next((f for f in _hijos(drive, padre) if f['name'] == sub and f['mimeType'] == almacen.MIME_CARPETA), None)
        if not encontrado:
            return None
        padre = encontrado['id']
    f = next((x for x in _hijos(drive, padre) if x['name'] == partes[-1]), None)
    if not f:
        return None
    doc = {'id': f['id'], 'google': f['mimeType'] in MIME_GOOGLE, 'tamano': int(f.get('size') or 0)}
    return contenido(doc)


def trozo(doc, parte):
    """Trozo número `parte` (desde 0) del documento y su tamaño total, para bajar por partes los que no caben en una
    sola respuesta de Vercel. Los ficheros normales se piden a Drive por rango; los de Google se exportan y se cortan."""
    inicio = parte * TROZO
    if doc['google'] or not doc['tamano']:
        datos = contenido(doc)
        return datos[inicio:inicio + TROZO], len(datos)
    total = doc['tamano']
    if inicio >= total:
        return b'', total
    peticion = almacen._drive().files().get_media(fileId=doc['id'], supportsAllDrives=True)
    peticion.headers['Range'] = f'bytes={inicio}-{min(inicio + TROZO, total) - 1}'
    return peticion.execute(), total


def enlaces(doc):
    """Enlaces de Drive del documento (ver, descargar y compartir). Le da acceso «cualquiera con el enlace» la
    primera vez. Devuelve también si ha podido hacerlo (si no, solo lo pueden abrir quienes tengan acceso)."""
    publico = doc['id'] in _publicos
    error = ''
    if not publico:
        try:
            almacen._drive().permissions().create(fileId=doc['id'], body={'type': 'anyone', 'role': 'reader'},
                                                  supportsAllDrives=True, fields='id').execute()
            _publicos.add(doc['id'])
            publico = True
        except Exception as e:
            error = str(e)
    base = f"https://drive.google.com/file/d/{doc['id']}"
    descargar = (f"https://docs.google.com/document/d/{doc['id']}/export?format=pdf" if doc['mime'] == 'application/vnd.google-apps.document'
                 else f"https://drive.google.com/uc?export=download&id={doc['id']}")
    return {'ver': f'{base}/preview', 'abrir': f'{base}/view', 'descargar': descargar, 'publico': publico, 'error': error}
