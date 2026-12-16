# comercial/correo.py
"""Avisos por correo del módulo Comercial.

Usa la misma cuenta de Gmail que los partes del SAT (sugraf.digitalhub@gmail.com, contraseña de
aplicación GMAIL_PASSWORD en contraseñas.txt). Si el correo falla, lo apuntado se guarda igual.
"""
import logging
import os
import smtplib
from email.message import EmailMessage

logger = logging.getLogger('correo_comercial')

REMITENTE = 'sugraf.digitalhub@gmail.com'
# Quién recibe un aviso cada vez que un comercial apunta un precio dado.
DESTINOS_PRECIOS = ['lucia@sugraf.es', 'carolina@sugraf.es']
# Quién recibe los pedidos que mandan los comerciales desde la pestaña «Pedidos».
DESTINOS_PEDIDOS = ['carolina@sugraf.es']
# Avisos cuando un comercial marca manualmente como comprada una oferta de la oficina.
DESTINOS_COMPRA_CONSUMIBLES = ['carolina@sugraf.es', 'lucia@sugraf.es']
DESTINOS_COMPRA_MAQUINARIA = ['lucia@sugraf.es']
# Presupuestos solicitados en visitas o llamadas («¿Presupuesto solicitado?» = Sí).
DESTINOS_PRESUPUESTOS = ['lucia@sugraf.es']
# Solicitudes de SAT (precio de pieza, aviso técnico...) apuntadas en visitas o llamadas: van a Laura.
DESTINOS_SAT = ['laura@sugraf.es']


def _eur(n):
    try:
        return f'{float(n):,.2f} €'.replace(',', 'X').replace('.', ',').replace('X', '.')
    except (TypeError, ValueError):
        return '—'


def enviar(destinos, asunto, cuerpo, adjuntos=None):
    """(ok, error). adjuntos: [(nombre, bytes, 'image/jpeg'), ...]. En pruebas locales (COMERCIAL_LOCAL_DIR) no envía nada."""
    if os.environ.get('COMERCIAL_LOCAL_DIR'):
        logger.info('[pruebas] correo a %s: %s\n%s\nAdjuntos: %s', destinos, asunto, cuerpo,
                    [(n, len(b)) for n, b, _ in (adjuntos or [])])
        return True, None
    try:
        from secretos import obtener
        clave = obtener('GMAIL_PASSWORD')
    except Exception as e:
        return False, f'No se pudo leer la contraseña del correo: {e}'
    msg = EmailMessage()
    msg['Subject'], msg['From'], msg['To'] = asunto, f'Sugraf Comercial <{REMITENTE}>', ', '.join(destinos)
    msg.set_content(cuerpo)
    for nombre, datos, tipo in adjuntos or []:
        principal, sub_tipo = tipo.split('/', 1)
        msg.add_attachment(datos, maintype=principal, subtype=sub_tipo, filename=nombre)
    try:
        with smtplib.SMTP_SSL('smtp.gmail.com', 465, timeout=15) as smtp:
            smtp.login(REMITENTE, clave)
            smtp.send_message(msg)
        return True, None
    except Exception as e:
        logger.exception('No se ha podido enviar el correo')
        return False, str(e)


def aviso_precio_dado(comercial, cliente, cod_cliente, referencia, descripcion, precio, nota, momento, precio_cliente=None, otros_precios=None,
                      precio_bajo=None):
    asunto = ('⚠ PRECIO BAJO · ' if precio_bajo else '') + f'Precio dado · {cliente} · {referencia} a {_eur(precio)} ({comercial})'
    lineas = [
        f'{comercial} ha apuntado un precio dado en la app comercial.',
        '',
        f'Cliente:      {cliente}' + (f' (código {cod_cliente})' if cod_cliente else ''),
        f'Artículo:     {referencia} · {descripcion}',
        f'Precio dado:  {_eur(precio)}',
    ]
    if precio_cliente:
        lineas.append(f'Precio que le corresponde: {_eur(precio_cliente["precio"])} ({precio_cliente["texto"]})')
        if precio_cliente['precio']:
            dif = (float(precio) - precio_cliente['precio']) / precio_cliente['precio'] * 100
            lineas.append(f'Diferencia:   {dif:+.1f} %'.replace('.', ','))
    if precio_bajo:
        lineas.append(f"ATENCIÓN:     margen del {precio_bajo['margen']:g} %, por debajo del mínimo del {precio_bajo['minimo']:g} %".replace('.', ','))
    if nota:
        lineas.append(f'Nota:         {nota}')
    if otros_precios:
        lineas += ['', 'Precios dados antes a este cliente para esta referencia:'] + [f'  · {x}' for x in otros_precios]
    lineas += ['', f'Fecha: {momento}', '', 'Lo tienes en la ficha del cliente, pestaña «Precios dados».']
    return enviar(DESTINOS_PRECIOS, asunto, '\n'.join(lineas))


def _cantidad(n):
    try:
        n = float(n)
        return str(int(n)) if n.is_integer() else f'{n:g}'.replace('.', ',')
    except (TypeError, ValueError):
        return str(n or '')


def pedido(p, fotos=None):
    """Correo a la oficina con un pedido de la app comercial (p: el pedido ya validado). fotos: adjuntos
    [(nombre, bytes, tipo)] hechos con el móvil al añadir los artículos (etiquetas, referencias...).
    Los artículos van con guiones, no numerados, para que no se confundan con las cantidades."""
    n = len(p['lineas'])
    asunto = f"Pedido de {p['tipo'].lower()} · {p['cliente']} · {n} línea{'s' if n != 1 else ''} ({p['comercial']})"
    lineas = [
        f"{p['comercial']} ha enviado un pedido desde la app comercial.",
        '',
        f"Cliente:       {p['cliente']}" + (f" (código {p['cod_cliente']})" if p.get('cod_cliente') else ' (sin código: no está en Pirineos)'),
        f"Tipo:          {p['tipo']}",
    ]
    lineas += _detalle_pedido(p)
    lineas += ['', f"Enviado: {p['creado_txt']} · Nº {p['id']}"]
    return enviar(DESTINOS_PEDIDOS, asunto, '\n'.join(lineas), fotos)


def _detalle_pedido(p):
    """Artículos (con guiones), comentarios y contacto de un pedido, para los correos."""
    lineas = ['', f"{p['tipo'].upper()}:"]
    for l in p['lineas']:
        art = ' · '.join(x for x in (l.get('referencia'), l.get('descripcion')) if x)
        if not art:
            lineas.append(f"  - {_cantidad(l['cantidad'])} × (sin referencia: ver la foto {l.get('foto', '')})")
        else:
            lineas.append(f"  - {_cantidad(l['cantidad'])} × {art}" + ('' if l.get('referencia') else '   (sin referencia de Pirineos)'))
        if l.get('nota'):
            lineas.append(f"      Nota: {l['nota']}")
        if l.get('foto') and art:
            lineas.append(f"      Foto adjunta: {l['foto']}")
    if p.get('observaciones'):
        lineas += ['', 'Comentarios:', p['observaciones']]
    if p.get('contacto'):
        lineas += ['', f"Persona de contacto: {p['contacto']}"]
    return lineas


def compra_oferta_oficina(comercial, oferta, productos):
    """Avisa cuando el comercial marca manualmente productos de una oferta de oficina como comprados."""
    tipo = oferta.get('tipo') or ''
    if tipo == 'Consumibles':
        destinos = DESTINOS_COMPRA_CONSUMIBLES
    elif tipo == 'Maquinaria':
        destinos = DESTINOS_COMPRA_MAQUINARIA
    else:
        return (False, f"Tipo de oferta no reconocido: {tipo or 'sin indicar'}"), []
    asunto = f"Oferta comprada · {oferta.get('cliente', '')} · {tipo} ({comercial})"
    lineas = [
        f"{comercial} ha marcado como comprada una oferta de la oficina.",
        '',
        f"Cliente:       {oferta.get('cliente', '')}" + (f" (código {oferta['codigo']})" if oferta.get('codigo') else ''),
        f"Tipo:          {tipo}",
        f"Oferta:        {oferta.get('numero', '')} · fecha {oferta.get('fecha', '')}",
    ]
    if oferta.get('categoria'):
        lineas.append(f"Categoría:     {oferta['categoria']}")
    lineas += ['', 'Productos marcados como comprados:']
    lineas += [f'- {p}' for p in productos] or ['- (sin indicar)']
    lineas += ['', 'Es un aviso automático de la app comercial.']
    return enviar(destinos, asunto, '\n'.join(lineas)), destinos


def presupuesto_solicitado(comercial, d, productos, cambio=False):
    """Correo cuando en una visita o llamada se marca «¿Presupuesto solicitado?» = Sí (o cambia lo que se pide).
    d: el registro de la visita (CLIENTE, COD_CLIENTE, FECHA, TIPO, LINEA_OFERTA, NECESIDADES...)."""
    linea = d.get('LINEA_OFERTA') or 'Sin indicar'
    tipo = 'visita' if d.get('TIPO') == 'VISITA' else 'llamada'
    fecha = f"{d['FECHA'][8:10]}/{d['FECHA'][5:7]}/{d['FECHA'][:4]}" if d.get('FECHA') else ''
    asunto = f"{'Cambio en presupuesto' if cambio else 'Presupuesto solicitado'} · {d.get('CLIENTE', '')} · {linea} ({comercial})"
    lineas = [
        'Hola:',
        '',
        f"{comercial} ha registrado {'un cambio en ' if cambio else ''}una solicitud de presupuesto en la {tipo} del {fecha}.",
        '',
        f"Cliente:       {d.get('CLIENTE', '')}" + (f" (código {d['COD_CLIENTE']})" if d.get('COD_CLIENTE') else ''),
        f"Línea:         {linea}",
        '',
        'Productos:',
    ]
    lineas += [f'- {p}' for p in productos] or ['- (sin indicar)']
    if d.get('NECESIDADES'):
        lineas += ['', f"Descripción:   {d['NECESIDADES']}"]
    lineas += ['', 'También está en la campana del módulo de ofertas de la oficina y en la app comercial (Ofertas > Pendientes de elaborar).']
    return enviar(DESTINOS_PRESUPUESTOS, asunto, '\n'.join(lineas))


def solicitud_sat(comercial, d, productos, cambio=False):
    """Correo a Laura cuando en una visita o llamada se pide algo del SAT (LINEA_OFERTA = «SAT · Precio de pieza»,
    «SAT · Aviso técnico» o «SAT · Otro»): precio de una pieza, un aviso técnico, etc."""
    que = (d.get('LINEA_OFERTA') or 'SAT').split('·', 1)[-1].strip() if '·' in (d.get('LINEA_OFERTA') or '') else 'Otro'
    tipo = 'visita' if d.get('TIPO') == 'VISITA' else 'llamada'
    fecha = f"{d['FECHA'][8:10]}/{d['FECHA'][5:7]}/{d['FECHA'][:4]}" if d.get('FECHA') else ''
    asunto = f"{'Cambio en solicitud SAT' if cambio else 'Solicitud SAT'} · {que} · {d.get('CLIENTE', '')} ({comercial})"
    lineas = [
        'Hola, Laura:',
        '',
        f"{comercial} ha registrado {'un cambio en ' if cambio else ''}una solicitud para el SAT en la {tipo} del {fecha}.",
        '',
        f"Cliente:       {d.get('CLIENTE', '')}" + (f" (código {d['COD_CLIENTE']})" if d.get('COD_CLIENTE') else ''),
        f"Qué pide:      {que}",
    ]
    if productos:
        lineas += ['', 'Pieza / máquina:'] + [f'- {p}' for p in productos]
    if d.get('NECESIDADES'):
        lineas += ['', f"Descripción:   {d['NECESIDADES']}"]
    if d.get('DESCRIPCION'):
        lineas += ['', f"Lo hablado en la {tipo}: {d['DESCRIPCION']}"]
    lineas += ['', 'Es un aviso automático de la app comercial.']
    return enviar(DESTINOS_SAT, asunto, '\n'.join(lineas))


def recordatorio_pedido(p):
    """Segundo correo a la oficina cuando, pasadas 24 h, en Pirineos no aparece ningún albarán, venta ni pedido de cliente
    que demuestre que el pedido se ha tramitado."""
    refs = sorted({l['referencia'] for l in p['lineas'] if l.get('referencia')})
    asunto = f"Revisar pedido sin tramitar · {p['cliente']} · enviado el {p['creado_txt'][:10]} ({p['comercial']})"
    if not p.get('cod_cliente'):
        motivo = ('El cliente no tiene código de Pirineos, así que la app no puede comprobar sola si se ha tramitado.')
    elif refs:
        motivo = (f"Desde el {p['creado_txt'][:10]} no aparece en Pirineos ningún albarán, venta ni pedido de cliente de "
                  f"{'esa referencia' if len(refs) == 1 else 'esas referencias'} ({', '.join(refs)}) para este cliente.")
    else:
        motivo = (f"El pedido no lleva referencias de Pirineos y desde el {p['creado_txt'][:10]} no aparece ninguna venta "
                  "ni albarán ni pedido de cliente de ningún producto para este cliente.")
    lineas = [
        'Hola:',
        '',
        f"Hace más de 24 horas que {p['comercial']} envió este pedido desde la app comercial y parece que todavía "
        'no está tramitado. ' + motivo,
        '',
        'Por favor, compruébalo.',
        '',
        f"Cliente:       {p['cliente']}" + (f" (código {p['cod_cliente']})" if p.get('cod_cliente') else ' (sin código: no está en Pirineos)'),
        f"Tipo:          {p['tipo']}",
        f"Enviado:       {p['creado_txt']}",
    ]
    lineas += _detalle_pedido(p)
    lineas += ['', f"Nº {p['id']}. Es un aviso automático: solo se manda una vez por pedido."]
    return enviar(DESTINOS_PEDIDOS, asunto, '\n'.join(lineas))
