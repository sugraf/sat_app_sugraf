# comercial/control.py
"""Control de visitas por cliente: cuáles no se visitan y cuáles se ven demasiado.

Cada cliente de la cartera de un comercial tiene una frecuencia de visita (cada cuántos días):
- la que haya fijado Master (Comerciales/Cadencias.json en Drive), o
- una propuesta automática según lo que compra (últimos 12 meses), para no tener que
  configurar uno a uno los ~100 clientes de cada cartera:
      15.000 € o más  -> cada 30 días (mensual)
      5.000 - 15.000  -> cada 60 días (bimestral)
      1.000 - 5.000   -> cada 90 días (trimestral)
      menos de 1.000  -> cada 180 días (semestral)
      sin compras     -> sin frecuencia (no se exige visitarlo)

Estados:
- «Toca visitar»: han pasado más días que su frecuencia desde la última visita.
- «Pronto»: faltan pocos días (una cuarta parte de su frecuencia, como mucho 10).
- «Visitado de más»: en los últimos 90 días tiene muchas más visitas de las previstas
  (más del doble y al menos 2 de más), o 3 o más visitas sin que compre nada.
- Clientes sin ninguna visita registrada: se cuentan desde el día en que el comercial
  empezó a usar la app (su primera visita), para no marcar a todos en rojo el primer día.

Seguimiento TELEFÓNICO (casilla de la ficha): en esos clientes la frecuencia se cumple con
visitas o con llamadas (cada llamada registrada cuenta como un contacto). Marcarlo no cambia
la frecuencia.

Cadencias.json guarda, por código principal del cliente: 'dias' (frecuencia fijada), 'no_visitar',
'motivo', 'telefonico'... y además:
  - '_historial': cada cambio (antes / después, quién y cuándo), para poder deshacerlo.
  - '_copias': copia completa de los datos antes de cada ajuste masivo (las últimas 5).
Las claves que empiezan por «_» no son clientes.
"""
import threading
from datetime import date, timedelta

from comercial import almacen, pirineos
from comercial.usuarios import normalizar

FICHERO = 'Cadencias.json'
OPCIONES_FRECUENCIA = [(7, 'Semanal'), (15, 'Quincenal'), (30, 'Mensual'), (60, 'Bimestral'), (90, 'Trimestral'),
                       (180, 'Semestral'), (0, 'No visitar / sin frecuencia')]
VENTANA_DIAS = 90
AVISO_PRONTO_DIAS = 10

_lock = threading.Lock()
_cache = {'datos': None, 'leido': 0.0}


def _dmy(f):
    f = str(f or '')[:10]
    return f'{f[8:10]}/{f[5:7]}/{f[:4]}' if len(f) == 10 and f[4] == '-' else f


def nombre_frecuencia(dias):
    for d, n in OPCIONES_FRECUENCIA:
        if d == dias:
            return n
    return f'Cada {dias} días' if dias else 'Sin frecuencia'


CACHE_SEGUNDOS = 15  # la app corre en varias instancias: si una guarda, las demás lo ven en unos segundos


def cadencias(refrescar=False):
    import time
    if refrescar or _cache['datos'] is None or time.time() - _cache['leido'] > CACHE_SEGUNDOS:
        _, datos = almacen.leer_json_propio(FICHERO, {})
        _cache.update(datos=datos or {}, leido=time.time())
    return _cache['datos']


def _leer_para_escribir():
    """Lectura estricta antes de guardar: si el fichero existe pero no se puede leer, error
    (nunca se escribe encima un fichero vacío y se pierden las frecuencias)."""
    import json
    meta = almacen.buscar_propio(FICHERO)
    if meta is None:
        return None, {}
    datos = json.loads(almacen.descargar(meta).decode('utf-8') or '{}')
    if not isinstance(datos, dict):
        raise RuntimeError(f'{FICHERO} no tiene el formato esperado.')
    return meta, datos


MAX_HISTORIAL = 3000
MAX_COPIAS = 5
_CAMPOS_FRECUENCIA = ('dias', 'no_visitar', 'motivo', 'por', 'fecha', 'dias_antes_ajuste')


def entrada(cad, codigo):
    """Lo guardado para un cliente: por su código principal o, si no, por cualquiera de sus otros
    códigos (así no se pierde nada si cambia el código principal de un grupo de equivalencias)."""
    codigo = str(codigo or '')
    if not codigo:
        return {}
    pr = pirineos.principal(codigo)
    for c in [pr, codigo] + [h for h in pirineos.codigos_hermanos(pr) if h not in (pr, codigo)]:
        e = cad.get(c)
        if isinstance(e, dict) and e:
            return e
    return {}


def _clave_guardada(datos, codigo):
    """Clave con la que está guardado el cliente (la principal si aún no hay nada)."""
    pr = pirineos.principal(codigo) or str(codigo)
    for c in [pr, str(codigo)] + pirineos.codigos_hermanos(pr):
        if isinstance(datos.get(c), dict) and datos.get(c):
            return c
    return pr


def _cambiar(codigo, funcion, usuario, momento, accion):
    """Lee Cadencias.json, aplica funcion(entrada_actual) -> entrada_nueva (dict, vacío = quitar),
    anota el cambio en _historial y guarda."""
    with _lock:
        meta, datos = _leer_para_escribir()
        clave = _clave_guardada(datos, codigo)
        antes = dict(datos.get(clave) or {})
        nueva = {k: v for k, v in (funcion(dict(antes)) or {}).items() if v not in (None, '') or k == 'dias'}
        if nueva:
            datos[clave] = nueva
        else:
            datos.pop(clave, None)
        _anotar(datos, clave, accion, antes, nueva, usuario, momento)
        almacen.guardar_json_propio(FICHERO, datos, meta)
        _cache.update(datos=datos, leido=0.0)


def _anotar(datos, clave, accion, antes, despues, usuario, momento):
    h = datos.setdefault('_historial', [])
    h.append({'codigo': clave, 'accion': accion, 'antes': antes or None, 'despues': despues or None,
              'por': usuario, 'fecha': momento})
    del h[:-MAX_HISTORIAL]


def _sin_frecuencia(e):
    return {k: v for k, v in e.items() if k not in _CAMPOS_FRECUENCIA}


def fijar_cadencia(codigo, dias, usuario, momento):
    """dias=None vuelve a la frecuencia automática (se conserva la marca de telefónico)."""
    def f(e):
        e = _sin_frecuencia(e)
        if dias is not None:
            e.update({'dias': int(dias), 'por': usuario, 'fecha': momento})
        return e
    _cambiar(codigo, f, usuario, momento, 'frecuencia')


def marcar_no_visitar(codigo, si, motivo, usuario, momento):
    """«No visitar» (lo puede marcar el comercial o Master). Al quitarlo vuelve la frecuencia automática."""
    def f(e):
        e = _sin_frecuencia(e)
        if si:
            e.update({'dias': 0, 'no_visitar': True, 'motivo': ' '.join(str(motivo or '').split())[:300],
                      'por': usuario, 'fecha': momento})
        return e
    _cambiar(codigo, f, usuario, momento, 'no_visitar')


def marcar_telefonico(codigo, si, usuario, momento):
    """Seguimiento telefónico: la frecuencia se puede cumplir con visitas o llamadas. No cambia la frecuencia."""
    def f(e):
        for k in ('telefonico', 'telefonico_por', 'telefonico_fecha'):
            e.pop(k, None)
        if si:
            e.update({'telefonico': True, 'telefonico_por': usuario, 'telefonico_fecha': momento})
        return e
    _cambiar(codigo, f, usuario, momento, 'telefonico')


def aplicar_lote(cambios, usuario, momento, motivo_lote):
    """Ajuste masivo (pantalla de Master). cambios: [{'codigo', 'accion', 'dias'?, 'motivo'?}] con accion en
    'telefonico' | 'no_visitar' | 'frecuencia'. Antes de escribir guarda una copia completa en '_copias'."""
    with _lock:
        meta, datos = _leer_para_escribir()
        copia = {k: v for k, v in datos.items() if not k.startswith('_')}
        copias = datos.setdefault('_copias', [])
        copias.append({'fecha': momento, 'por': usuario, 'motivo': motivo_lote, 'datos': copia})
        esperado = {}
        del copias[:-MAX_COPIAS]
        for c in cambios:
            clave = _clave_guardada(datos, c['codigo'])
            antes = dict(datos.get(clave) or {})
            e = dict(antes)
            if c['accion'] == 'telefonico':
                e.update({'telefonico': True, 'telefonico_por': usuario, 'telefonico_fecha': momento})
            elif c['accion'] == 'no_visitar':
                e = _sin_frecuencia(e)
                e.update({'dias': 0, 'no_visitar': True, 'motivo': str(c.get('motivo') or motivo_lote)[:300],
                          'por': usuario, 'fecha': momento})
            elif c['accion'] == 'frecuencia':
                e = _sin_frecuencia(e)
                e.update({'dias': int(c['dias']), 'por': usuario, 'fecha': momento})
                if c.get('dias_antes') is not None:  # frecuencia intermedia: de qué frecuencia se partió
                    e['dias_antes_ajuste'] = int(c['dias_antes'])
            else:
                continue
            datos[clave] = e
            _anotar(datos, clave, 'lote: ' + c['accion'], antes, e, usuario, momento)
            esperado[clave] = e
        almacen.guardar_json_propio(FICHERO, datos, meta)
        # Comprobación: se vuelve a leer de Drive y se mira que cada cambio está guardado.
        _, leidos = _leer_para_escribir()
        _cache.update(datos=leidos, leido=__import__('time').time())
    fallan = [k for k, v in esperado.items() if leidos.get(k) != v]
    if fallan:
        raise RuntimeError(f'Se ha intentado guardar, pero al volver a leer {FICHERO} no están los cambios de: {", ".join(fallan)}.')
    return sorted(esperado)


def copias():
    _, datos = _leer_para_escribir()
    return [{'indice': i, 'fecha': c.get('fecha'), 'por': c.get('por'), 'motivo': c.get('motivo')}
            for i, c in enumerate((datos or {}).get('_copias', []))]


def restaurar_copia(indice, usuario, momento):
    """Vuelve a los datos de una copia (deshace un ajuste masivo). Conserva historial y copias."""
    with _lock:
        meta, datos = _leer_para_escribir()
        lista = datos.get('_copias', [])
        if not (0 <= indice < len(lista)):
            raise ValueError('Esa copia no existe.')
        actual = {k: v for k, v in datos.items() if not k.startswith('_')}
        nuevos = {k: v for k, v in datos.items() if k.startswith('_')}
        nuevos['_copias'].append({'fecha': momento, 'por': usuario, 'motivo': 'antes de restaurar la copia del '
                                  + str(lista[indice].get('fecha')), 'datos': actual})
        restaurada = lista[indice]['datos']
        nuevos.update(restaurada)
        del nuevos['_copias'][:-MAX_COPIAS]
        _anotar(nuevos, '*', 'restaurar copia', None, {'copia': lista[indice].get('fecha')}, usuario, momento)
        almacen.guardar_json_propio(FICHERO, nuevos, meta)
        _cache.update(datos=nuevos, leido=0.0)


def compras_12_meses():
    """{codigo: importe facturado en los últimos 365 días}."""
    ventas, _ = pirineos.todas_las_ventas()
    corte = (date.today() - timedelta(days=365)).isoformat()
    excluir = {'CONTABILIDAD', 'SERVICIO TECNICO', 'SERVICIOS'}
    return {cod: round(sum(l['importe'] for l in lineas if l['fecha'] > corte and l['tipo'] != 'SAT'
                           and l['grupo'].upper() not in excluir), 2)
            for cod, lineas in ventas.items()}


def propuesta(importe):
    if importe >= 15000:
        return 30, f'compra {importe:,.0f} € al año'.replace(',', '.')
    if importe >= 5000:
        return 60, f'compra {importe:,.0f} € al año'.replace(',', '.')
    if importe >= 1000:
        return 90, f'compra {importe:,.0f} € al año'.replace(',', '.')
    if importe > 0:
        return 180, f'compra {importe:,.0f} € al año'.replace(',', '.')
    return 0, 'no ha comprado en el último año'


def frecuencia_vigente(c, compras, cad_fijadas):
    """(dias, origen, entrada_fijada_o_None, entrada) de un cliente."""
    e = entrada(cad_fijadas, c['codigo'])
    fijada = e if ('dias' in e or e.get('no_visitar')) else None
    if fijada:
        return int(fijada.get('dias') or 0), f"fijada por {fijada.get('por', 'Master')}", fijada, e
    dias, motivo = propuesta(compras.get(c['codigo'], 0.0))
    return dias, f'propuesta: {motivo}', None, e


def estado_cliente(c, visitas_cliente, compras, cad_fijadas, inicio_uso, hoy=None, llamadas_cliente=None):
    """Situación de visitas de un cliente. visitas_cliente / llamadas_cliente: fechas (AAAA-MM-DD) de visitas
    y llamadas registradas. Las llamadas solo cuentan si el cliente es de seguimiento telefónico."""
    hoy = hoy or date.today()
    importe = compras.get(c['codigo'], 0.0)
    dias_freq, origen, fijada, e = frecuencia_vigente(c, compras, cad_fijadas)
    telefonico = bool(e.get('telefonico'))
    llamadas = sorted(llamadas_cliente or []) if telefonico else []
    corte = (hoy - timedelta(days=VENTANA_DIAS)).isoformat()
    visitas_90 = sum(1 for f in visitas_cliente if f > corte)
    llamadas_90 = sum(1 for f in llamadas if f > corte)
    fechas = sorted(list(visitas_cliente) + llamadas)
    ultima = fechas[-1] if fechas else ''
    recientes = visitas_90 + llamadas_90
    desde = date.fromisoformat(ultima) if ultima else inicio_uso
    dias = (hoy - desde).days if desde else None
    que, sin = ('contactos', 'contacto') if telefonico else ('visitas', 'visita')

    estado, texto = 'ok', ''
    if fijada and fijada.get('no_visitar'):
        estado = 'no_visitar'
        texto = 'No visitar' + (f": {fijada['motivo']}" if fijada.get('motivo') else '') + f" (lo marcó {fijada.get('por', '')} el {_dmy(fijada.get('fecha', ''))})"
    elif dias_freq:
        previstas = VENTANA_DIAS / dias_freq
        if recientes > max(2 * previstas, previstas + 2):
            estado, texto = 'demasiado', f'{recientes} {que} en 90 días (lo previsto son unos {round(previstas) or 1})'
        elif dias is not None and dias > dias_freq:
            estado = 'toca'
            texto = f'{dias} días sin {sin} (frecuencia: cada {dias_freq})' if ultima else f'Sin {que} registrados (frecuencia: cada {dias_freq} días)'
        elif dias is not None and dias > dias_freq - min(AVISO_PRONTO_DIAS, max(1, round(dias_freq / 4))):
            estado, texto = 'pronto', f'Toca contactar en {max(dias_freq - dias, 0)} días' if telefonico else f'Toca visitar en {max(dias_freq - dias, 0)} días'
    elif recientes >= 3:
        estado, texto = 'demasiado', f'{recientes} {que} en 90 días y no ha comprado en el último año'
    ultima_visita = max(visitas_cliente, default='')
    return {
        'frecuencia_dias': dias_freq, 'frecuencia_origen': origen,
        'frecuencia': nombre_frecuencia(dias_freq) if (dias_freq or fijada) else 'Sin frecuencia',
        'fijada': bool(fijada), 'compras_12m': importe,
        'ultima_visita': ultima_visita, 'dias_sin_visita': (hoy - date.fromisoformat(ultima_visita)).days if ultima_visita else None,
        'ultimo_contacto': ultima, 'dias_sin_contacto': dias if ultima else None,
        'visitas_90d': visitas_90, 'llamadas_90d': llamadas_90, 'contactos_90d': recientes,
        'telefonico': telefonico, 'estado': estado, 'texto': texto,
        'no_visitar': bool(fijada and fijada.get('no_visitar')), 'motivo_no_visitar': (fijada or {}).get('motivo', ''),
    }


def fechas_por_cliente(registros):
    """{codigo_principal: [fechas]} de una lista de registros de actividad."""
    res = {}
    for r in registros:
        if r['COD_CLIENTE']:
            res.setdefault(pirineos.principal(r['COD_CLIENTE']), []).append(r['FECHA'])
    return res


def control_cartera(nombre_pirineos_comercial, visitas, inicio_uso=None, hoy=None, llamadas=None, excluir=None):
    """Situación de todos los clientes de la cartera de un comercial.
    visitas / llamadas: registros cerrados (de cualquiera) · inicio_uso: primera visita del comercial.
    Las llamadas solo cuentan en los clientes de seguimiento telefónico.
    excluir: si se da (conjunto de nombres de Pirineos normalizados), en vez de la cartera de un
    comercial se devuelven los clientes que NO son de ninguno de esos («Otros»: sin comercial o
    de comerciales antiguos)."""
    hoy = hoy or date.today()
    inicio_uso = inicio_uso or hoy
    objetivo = normalizar(nombre_pirineos_comercial)
    compras = compras_12_meses()
    cad = cadencias()
    # Un cliente con varios códigos de Pirineos cuenta una vez (con su código principal) y
    # suma las visitas hechas a cualquiera de sus códigos.
    por_cliente = fechas_por_cliente(visitas)
    llamadas_cli = fechas_por_cliente(llamadas or [])
    cl = pirineos.clientes()
    lista, vistos = [], set()
    es_cliente = pirineos.filtro_clientes()
    for c in cl.values():
        fuera = (c['comercial_norm'] in excluir) if excluir is not None else (c['comercial_norm'] != objetivo)
        if fuera or not es_cliente(c):
            continue
        pr = pirineos.principal(c['codigo'])
        if pr in vistos:
            continue
        vistos.add(pr)
        c = cl.get(pr, c)
        e = estado_cliente(c, por_cliente.get(pr, []), compras, cad, inicio_uso, hoy, llamadas_cli.get(pr, []))
        lista.append({'codigo': c['codigo'], 'nombre': c['nombre'], 'poblacion': c['poblacion'],
                      'comercial': c['comercial'], 'otros_codigos': [h for h in pirineos.codigos_hermanos(pr) if h != pr], **e})
    orden = {'toca': 0, 'demasiado': 1, 'pronto': 2, 'ok': 3, 'no_visitar': 4}
    lista.sort(key=lambda x: (orden[x['estado']], -(x['dias_sin_contacto'] or 0), -x['compras_12m']))
    return lista
