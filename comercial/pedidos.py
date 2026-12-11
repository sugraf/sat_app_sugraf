# comercial/pedidos.py
"""Pedidos que mandan los comerciales desde la app (pestaña «Pedidos»): consumibles o maquinaria para un cliente.

Al enviarlo se manda un correo a la oficina (correo.DESTINOS_PEDIDOS: carolina@sugraf.es) con todo el detalle.
Si pasadas 24 h no aparece en Pirineos ningún albarán, venta ni pedido de cliente que lo demuestre tramitado, se manda un
segundo correo para que lo compruebe (revisar(), que llama Vercel una vez al día: ver vercel.json). Para no avisar de lo
que ya está gestionado: se busca por todos los códigos del cliente y también por su nombre en los pedidos pendientes,
desde unos días antes del pedido, y si los Excel de Pirineos no están al día no se manda nada.
Además, si existe SAT-App/Comerciales/Pedidos_comerciales.json (creado a mano: la cuenta de servicio no puede
crear ficheros, solo actualizarlos; contenido inicial {"pedidos": []}), se guarda ahí para la lista de
«Pedidos enviados». Si no existe, el pedido se envía igual por correo, pero no queda en la lista.
"""
import secrets
import threading
from datetime import date, datetime, timedelta

from comercial import almacen, pirineos

FICHERO = 'Pedidos_comerciales.json'
TIPOS = ('Consumibles', 'Maquinaria')
# Tipos de antes: los pedidos de piezas pasan a consumibles y los de máquinas a maquinaria (al leer y al guardar).
TIPOS_ANTIGUOS = {'Piezas': 'Consumibles', 'Máquinas': 'Maquinaria'}
MAX_GUARDADOS = 1500
HORAS_RECORDATORIO = 24      # tiempo que se da a la oficina para tramitarlo antes del segundo correo
DIAS_MAX_RECORDATORIO = 15   # los pedidos más antiguos ya no se revisan
DIAS_ANTES = 3               # si la oficina ya lo había metido en Pirineos (pedido por teléfono...) unos días antes, cuenta
DIAS_OTRA_REFERENCIA = 7     # albarán o pedido del cliente con otra referencia (sustituta, equivalente) en estos días: cuenta
HORAS_DATOS_VIEJOS = 36      # si los Excel de Pirineos llevan más sin actualizarse, no se avisa (podría estar ya tramitado)
_lock = threading.Lock()


def nuevo_id(momento):
    return f"PED-{momento.strftime('%y%m%d%H%M%S')}-{secrets.token_hex(2)}"


def tipo_actual(tipo):
    return TIPOS_ANTIGUOS.get(tipo, tipo)


def _al_dia(lista):
    """Pasa los tipos antiguos a los nuevos (Piezas -> Consumibles, Máquinas -> Maquinaria)."""
    for p in lista:
        if p.get('tipo') in TIPOS_ANTIGUOS:
            p['tipo'] = TIPOS_ANTIGUOS[p['tipo']]
    return lista


def _leer():
    meta, d = almacen.leer_json_propio(FICHERO, {})
    lista = (d or {}).get('pedidos', []) if isinstance(d, dict) else []
    return meta, _al_dia([p for p in lista if isinstance(p, dict)])


def guardar(pedido):
    """True si ha quedado guardado en el histórico; False si falta el fichero. Al guardar se reescribe la lista
    con los tipos ya al día, así que los pedidos antiguos de piezas quedan guardados como consumibles."""
    with _lock:
        meta, lista = _leer()
        if meta is None:
            return False
        lista.append(pedido)
        almacen.guardar_json_propio(FICHERO, {'pedidos': lista[-MAX_GUARDADOS:]}, meta)
        return True


def actualizar(cambios_por_id):
    """Aplica {id: {campo: valor}} a los pedidos guardados (p. ej. marcar el recordatorio ya enviado)."""
    with _lock:
        meta, lista = _leer()
        if meta is None:
            return False
        for p in lista:
            if p.get('id') in cambios_por_id:
                p.update(cambios_por_id[p['id']])
        almacen.guardar_json_propio(FICHERO, {'pedidos': lista[-MAX_GUARDADOS:]}, meta)
        return True


def listar(nombres_comerciales=None):
    """Pedidos guardados (los más nuevos primero); con nombres, solo los de esos comerciales. (lista, hay_fichero)."""
    meta, lista = _leer()
    if meta is None:
        return [], False
    if nombres_comerciales is not None:
        lista = [p for p in lista if p.get('comercial') in nombres_comerciales]
    return sorted(lista, key=lambda p: p.get('creado', ''), reverse=True), True


# ---------------------------------------------------------------- ¿se ha tramitado?
def _mas_dias(fecha, dias):
    try:
        return (date.fromisoformat(fecha) + timedelta(days=dias)).isoformat()
    except ValueError:
        return fecha


def movimiento(p):
    """Primer albarán/venta o pedido de cliente de Pirineos que demuestra que el pedido se ha tramitado: del mismo
    cliente (cualquiera de sus códigos y, en pedidos pendientes, también por nombre, por si allí no se reconoce el
    código), desde DIAS_ANTES días antes del pedido. Primero se busca alguna de sus referencias (si no lleva ninguna,
    vale cualquier producto); si no aparece, vale también cualquier albarán o pedido de ese cliente en los
    DIAS_OTRA_REFERENCIA días siguientes (la oficina puede haber servido una referencia sustituta o equivalente).
    None si no aparece nada o el cliente no tiene código."""
    cod = p.get('cod_cliente')
    if not cod:
        return None
    creado = (p.get('creado') or '')[:10]
    desde, hasta_otra = _mas_dias(creado, -DIAS_ANTES), _mas_dias(creado, DIAS_OTRA_REFERENCIA)
    codigos = set(pirineos.codigos_hermanos(cod)) | {cod}
    cl = pirineos.clientes()
    nombres = {pirineos.clave_nombre(n) for n in [p.get('cliente', '')] + [cl[c]['nombre'] for c in codigos if c in cl]} - {''}
    refs = {l['referencia'] for l in p.get('lineas', []) if l.get('referencia')}

    candidatos = []
    ventas, _ = pirineos.todas_las_ventas()
    lineas = next((ventas[c] for c in codigos if c in ventas), [])   # los códigos hermanos comparten la lista
    for l in lineas:
        if l['fecha'] >= desde and (l['cantidad'] or 0) > 0:
            candidatos.append({'tipo': (l.get('tipo') or 'venta').lower(), 'fecha': l['fecha'], 'documento': l['documento'],
                               'referencia': l['referencia'], 'descripcion': l['descripcion']})
    for x in pirineos.pedidos_pendientes():
        if x['fecha'] >= desde and (x.get('codigo') in codigos or pirineos.clave_nombre(x['cliente_nombre']) in nombres):
            candidatos.append({'tipo': 'pedido de cliente', 'fecha': x['fecha'], 'documento': x['pedido'],
                               'referencia': x['referencia'], 'descripcion': x['descripcion']})
    candidatos.sort(key=lambda c: c['fecha'])
    for c in candidatos:
        if not refs or c['referencia'] in refs:
            return c
    for c in candidatos:
        if c['fecha'] <= hasta_otra:
            return dict(c, otra_referencia=True)
    return None


def datos_viejos():
    """Texto si los Excel de Pirineos que se usan para comprobarlo (ventas del año y pedidos pendientes) llevan más de
    HORAS_DATOS_VIEJOS sin actualizarse: entonces no se avisa, porque puede que ya esté tramitado."""
    viejos = []
    for nombre in ('ventas:MovimientosVentaActual.xlsx', 'pedidos'):
        h = pirineos.horas_sin_actualizar(nombre)
        if h is not None and h > HORAS_DATOS_VIEJOS:
            viejos.append(f'{nombre.split(":")[-1]} ({h:.0f} h)')
    return ('Datos de Pirineos sin actualizar: ' + ', '.join(viejos)) if viejos else ''


def revisar(momento):
    """Revisa los pedidos enviados hace más de 24 h (y menos de 15 días) que aún no se han dado por tramitados ni
    tienen recordatorio: si en Pirineos ya hay movimiento se apunta como tramitado; si no, se manda el segundo correo
    a la oficina (una sola vez por pedido). Si no se pueden leer los datos de Pirineos no se manda nada."""
    from comercial import correo
    meta, lista = _leer()
    if meta is None:
        return {'ok': False, 'error': f'Falta {FICHERO}', 'tramitados': [], 'avisados': []}
    ahora = momento.replace(tzinfo=None)
    sello = momento.strftime('%Y-%m-%d %H:%M')
    cambios, tramitados, avisados, errores = {}, [], [], []
    viejos = None    # se mira una sola vez, después de leer los Excel de Pirineos (al buscar el primer movimiento)
    for p in lista:
        if p.get('recordatorio') or p.get('tramitado'):
            continue
        try:
            horas = (ahora - datetime.strptime(p.get('creado', ''), '%Y-%m-%d %H:%M')).total_seconds() / 3600
        except ValueError:
            continue
        if horas < HORAS_RECORDATORIO or horas > DIAS_MAX_RECORDATORIO * 24:
            continue
        try:
            mov = movimiento(p)
        except Exception as e:      # sin datos de Pirineos no se puede saber: mejor no avisar en falso
            errores.append(f"{p.get('id')}: {e}")
            continue
        if mov:
            cambios[p['id']] = {'tramitado': dict(mov, detectado=sello)}
            tramitados.append(p['id'])
            continue
        if viejos is None:
            viejos = datos_viejos()
        if viejos:          # sin datos al día no se puede saber: mejor no avisar en falso (se vuelve a mirar mañana)
            errores.append(f"{p.get('id')}: {viejos}")
            continue
        ok, error = correo.recordatorio_pedido(p)
        if ok:
            cambios[p['id']] = {'recordatorio': sello}
            avisados.append(p['id'])
        else:
            errores.append(f"{p.get('id')}: correo ({error})")
    if cambios:
        actualizar(cambios)
    return {'ok': not errores, 'tramitados': tramitados, 'avisados': avisados, 'errores': errores}
