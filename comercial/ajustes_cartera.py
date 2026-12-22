# comercial/ajustes_cartera.py
"""Ajuste por lotes de frecuencias y tipo de seguimiento (petición de dic. 2026).

Pantalla de Master «Ajustes de frecuencias»: calcula con los datos actuales (Pirineos + visitas y
llamadas registradas) qué cambiaría en cada cliente y cómo quedaría su estado. NO escribe nada:
los cambios se guardan solo cuando Master revisa la lista y pulsa «Aplicar» (control.aplicar_lote,
que antes guarda una copia completa de Cadencias.json para poder deshacerlo).

Secciones:
  A. Relación OK por teléfono  -> marcar TELEFÓNICO, misma frecuencia.
  B. No visitar                -> «No visitar» (sin alertas de incumplimiento).
  C. Sin frecuencia            -> frecuencia fijada «Sin frecuencia» (0 días).
  D. Exceso de visitas         -> frecuencia calculada con la actividad real (ver frecuencia_por_actividad).
  E. Frecuencia intermedia     -> punto medio (en días) entre la frecuencia vigente y la calculada en D.

Los nombres se buscan en el maestro de clientes de Pirineos (palabras completas, en la razón social o el
nombre comercial). Si un nombre da varios clientes distintos, no se marca: Master elige cuál.
Los códigos que ya se conocen se fijan aquí para no depender de la búsqueda.
"""
from datetime import date, timedelta

from comercial import control, pirineos
from comercial.usuarios import normalizar

MOTIVO_NO_VISITAR = 'No requiere visitas (actualización de cartera dic. 2026)'

SECCIONES = [
    {'id': 'A', 'titulo': 'Relación OK por teléfono', 'accion': 'telefonico',
     'explica': 'Se marcan como TELEFÓNICO y mantienen su frecuencia: se cumple con visitas o llamadas.',
     'clientes': ['Seuropa', 'JLM', 'Franco Payán', 'Arco Electrónica', 'Aplicaciones de Pintura 5 Villas',
                  'Pintura y Rotulación Ciudad', 'Imprenta M. Pratss', 'Cimayek', 'Inverso Viscom', 'Cademadrid',
                  'Ilersis']},
    {'id': 'B', 'titulo': 'Clientes que no se deben visitar', 'accion': 'no_visitar',
     'explica': 'Quedan como «No visitar»: fuera de la planificación y sin alertas.',
     'clientes': ['Fiestaprint', 'Serigrafía Aragón', 'Seriarte 2019', 'N&N', 'Aguazu', 'Imprefoto Album.es',
                  'Gráficas Zar']},
    {'id': 'C', 'titulo': 'Sin frecuencia', 'accion': 'sin_frecuencia',
     'explica': 'Frecuencia fijada: sin frecuencia.',
     'clientes': [('Cortenfrío', '1147')]},
    {'id': 'D', 'titulo': 'Exceso de visitas: ajustar frecuencia', 'accion': 'actividad',
     'explica': 'Frecuencia calculada con las visitas reales de los últimos 180 días (ver criterio).',
     'clientes': ['Faex', 'Del Pino', 'Memarca', 'Kryfil', ('Protec & Martí', '1681'), 'Grafo', 'Sports Emotion',
                  'Comercial Edizar', 'Servicios Avanzados de Serigrafía', 'Aluminios y Serigrafías', 'Salcodiser',
                  'Grafic Actual', 'M. Soluciones Creativas Digitales', 'Cuatro Espacios']},
    {'id': 'E', 'titulo': 'Frecuencia intermedia', 'accion': 'intermedia',
     'explica': 'Punto medio en días entre la frecuencia vigente y la calculada con la actividad real.',
     'clientes': ['Saltoki', 'Dosnodos', 'Grupo Lema', 'Artesanía del Plástico']},
]

# Equivalencias pedidas (se aplican en grupos_clientes.json como vínculo lógico, sin fusionar registros).
EQUIVALENCIAS = [
    {'principal': 'Proin Pinilla', 'equivalente': 'Protec & Martí', 'codigos': ['401', '1681']},
    {'principal': 'Dimaprint', 'equivalente': 'De Sola', 'codigos': ['740', '69']},
]

VENTANA_ACTIVIDAD = 180
OPCIONES_DIAS = [d for d, _ in control.OPCIONES_FRECUENCIA if d]


# ---------------------------------------------------------------- búsqueda por nombre
def _palabras(texto):
    return set(pirineos.clave_nombre(texto).split())


def _compacto(texto):
    return ''.join(c for c in normalizar(texto) if c.isalnum())


def candidatos(nombre, limite=8):
    """Clientes (por código principal) cuyo nombre contiene todas las palabras buscadas."""
    cl = pirineos.clientes()
    buscadas = _palabras(nombre)
    comp = _compacto(nombre)
    encontrados = {}
    es_cliente = pirineos.filtro_clientes()
    for c in cl.values():
        if not es_cliente(c):
            continue
        if buscadas:
            ok = buscadas <= _palabras(c['nombre']) or buscadas <= _palabras(c['nombre_comercial'])
        else:
            ok = bool(comp) and (_compacto(c['nombre']).startswith(comp) or _compacto(c['nombre_comercial']).startswith(comp))
        if ok:
            pr = pirineos.principal(c['codigo'])
            encontrados.setdefault(pr, set()).add(c['codigo'])
    res = []
    for pr, cods in encontrados.items():
        c = cl.get(pr) or cl[next(iter(cods))]
        res.append({'codigo': pr, 'nombre': c['nombre'], 'nombre_comercial': c['nombre_comercial'],
                    'poblacion': c['poblacion'], 'comercial': c['comercial'],
                    'codigos': pirineos.codigos_hermanos(pr)})
    res.sort(key=lambda x: (not x['comercial'], x['nombre']))
    return res[:limite]


def resolver(nombre, codigo=''):
    cl = pirineos.clientes()
    if codigo and codigo in cl:
        pr = pirineos.principal(codigo)
        c = cl.get(pr, cl[codigo])
        return [{'codigo': pr, 'nombre': c['nombre'], 'nombre_comercial': c['nombre_comercial'],
                 'poblacion': c['poblacion'], 'comercial': c['comercial'], 'codigos': pirineos.codigos_hermanos(pr)}]
    return candidatos(nombre)


# ---------------------------------------------------------------- cálculo de frecuencias
def _estado(c, fechas, compras, cad, inicio, hoy):
    return control.estado_cliente(c, fechas['visitas'], compras, cad, inicio, hoy, fechas['llamadas'])


def _simular(cad, codigo, entrada):
    sim = {k: v for k, v in cad.items() if not k.startswith('_')}
    for h in pirineos.codigos_hermanos(codigo):
        sim.pop(h, None)
    sim[pirineos.principal(codigo)] = entrada
    return sim


def frecuencia_por_actividad(c, fechas, compras, cad, inicio, hoy):
    """Frecuencia que refleja la actividad real:
    1) contactos (visitas; y llamadas si es telefónico) de los últimos 180 días, o desde el primero si es más reciente;
    2) intervalo medio = días del periodo / nº de contactos;
    3) se toma la opción de frecuencia de la app más cercana (semanal, quincenal, mensual...);
    4) si con esa opción siguiera saliendo «visitado de más» se pasa a la opción más corta siguiente,
       y si saliera «toca visitar» (la última visita es más antigua) a la más larga siguiente.
    Devuelve (dias o None, explicación)."""
    e0 = control.entrada(cad, c['codigo'])
    todas = sorted(fechas['visitas'] + (fechas['llamadas'] if e0.get('telefonico') else []))
    corte = (hoy - timedelta(days=VENTANA_ACTIVIDAD)).isoformat()
    periodo = [f for f in todas if f > corte]
    if len(periodo) < 2:
        return None, f'Solo {len(periodo)} contacto(s) en 180 días: no hay datos suficientes para calcularla.'
    desde = max(date.fromisoformat(periodo[0]), hoy - timedelta(days=VENTANA_ACTIVIDAD))
    span = max((hoy - desde).days, 1)
    intervalo = span / len(periodo)
    idx = min(range(len(OPCIONES_DIAS)), key=lambda i: abs(OPCIONES_DIAS[i] - intervalo) / OPCIONES_DIAS[i])
    base = {k: v for k, v in e0.items() if k not in ('dias', 'no_visitar', 'motivo', 'por', 'fecha')}
    probadas = set()
    while 0 <= idx < len(OPCIONES_DIAS) and idx not in probadas:
        probadas.add(idx)
        dias = OPCIONES_DIAS[idx]
        est = _estado(c, fechas, compras, _simular(cad, c['codigo'], {**base, 'dias': dias}), inicio, hoy)['estado']
        if est == 'demasiado' and idx > 0:
            idx -= 1
        elif est == 'toca' and idx < len(OPCIONES_DIAS) - 1 and idx + 1 not in probadas:
            idx += 1
        else:
            break
    dias = OPCIONES_DIAS[idx]
    return dias, (f'{len(periodo)} contactos en {span} días = uno cada {intervalo:.0f} días de media '
                  f'→ {control.nombre_frecuencia(dias).lower()}')


# ---------------------------------------------------------------- plan
def plan(registros, hoy=None):
    hoy = hoy or date.today()
    from comercial import actividad
    cl = pirineos.clientes()
    compras = control.compras_12_meses()
    cad = control.cadencias(refrescar=True)  # siempre lo último guardado en Drive
    regs = [r for r in registros if r['ESTADO'] == actividad.REGISTRADA]
    visitas = control.fechas_por_cliente([r for r in regs if r['TIPO'] == 'VISITA'])
    llamadas = control.fechas_por_cliente([r for r in regs if r['TIPO'] == 'LLAMADA'])
    todas = [r['FECHA'] for r in regs if r['TIPO'] == 'VISITA' and r['FECHA']]
    inicio = date.fromisoformat(min(todas)) if todas else hoy

    def fechas_de(pr):
        return {'visitas': visitas.get(pr, []), 'llamadas': llamadas.get(pr, [])}

    secciones = []
    for sec in SECCIONES:
        filas = []
        for item in sec['clientes']:
            nombre, codigo = item if isinstance(item, tuple) else (item, '')
            cands = resolver(nombre, codigo)
            fila = {'buscado': nombre, 'candidatos': cands, 'propuestas': {}}
            for cand in cands:
                c = cl.get(cand['codigo'])
                if not c:
                    continue
                f = fechas_de(cand['codigo'])
                actual = _estado(c, f, compras, cad, inicio, hoy)
                dias_vig, origen, _, e0 = control.frecuencia_vigente(c, compras, cad)
                if sec['accion'] == 'intermedia' and e0.get('dias_antes_ajuste') is not None:
                    # Ya se aplicó el punto medio: se calcula desde la frecuencia que tenía antes, no desde la nueva.
                    dias_vig, origen = int(e0['dias_antes_ajuste']), 'la que tenía antes del ajuste'
                base = {k: v for k, v in e0.items() if k not in ('dias', 'no_visitar', 'motivo', 'por', 'fecha', 'dias_antes_ajuste')}
                prop = {'actual': {k: actual[k] for k in ('frecuencia', 'frecuencia_dias', 'frecuencia_origen', 'estado',
                                                         'texto', 'visitas_90d', 'llamadas_90d', 'ultima_visita',
                                                         'telefonico', 'no_visitar')},
                        'cambio': None, 'nuevo': None, 'explica': '', 'aplicable': True}
                if sec['accion'] == 'telefonico':
                    prop['cambio'] = {'accion': 'telefonico'}
                    nueva = {**e0, 'telefonico': True}
                    prop['explica'] = 'Misma frecuencia; cuentan visitas y llamadas.'
                elif sec['accion'] == 'no_visitar':
                    prop['cambio'] = {'accion': 'no_visitar', 'motivo': MOTIVO_NO_VISITAR}
                    nueva = {**base, 'dias': 0, 'no_visitar': True, 'motivo': MOTIVO_NO_VISITAR}
                elif sec['accion'] == 'sin_frecuencia':
                    prop['cambio'] = {'accion': 'frecuencia', 'dias': 0}
                    nueva = {**base, 'dias': 0}
                else:
                    dias_act, explica = frecuencia_por_actividad(c, f, compras, cad, inicio, hoy)
                    if sec['accion'] == 'actividad':
                        dias_nuevo = dias_act
                        prop['explica'] = explica
                    else:
                        if dias_act is None:
                            dias_nuevo, prop['explica'] = None, explica
                        elif not dias_vig:
                            dias_nuevo = None
                            prop['explica'] = f'La frecuencia vigente es «sin frecuencia»: no hay punto medio. Calculada: {explica}.'
                        else:
                            dias_nuevo = round((dias_vig + dias_act) / 2)
                            prop['explica'] = (f'Vigente cada {dias_vig} días ({origen}); calculada cada {dias_act} días '
                                               f'({explica}) → punto medio: cada {dias_nuevo} días')
                            if dias_nuevo in (dias_vig, dias_act):
                                prop['explica'] += ' (coincide con una de las dos: revisar)'
                    if dias_nuevo is None:
                        prop['aplicable'] = False
                        nueva = None
                    else:
                        prop['cambio'] = {'accion': 'frecuencia', 'dias': dias_nuevo}
                        nueva = {**base, 'dias': dias_nuevo}
                        if sec['accion'] == 'intermedia':
                            prop['cambio']['dias_antes'] = dias_vig
                            nueva['dias_antes_ajuste'] = dias_vig
                if nueva is not None:
                    res = _estado(c, f, compras, _simular(cad, cand['codigo'], nueva), inicio, hoy)
                    prop['nuevo'] = {k: res[k] for k in ('frecuencia', 'frecuencia_dias', 'estado', 'texto', 'telefonico')}
                    # Ya aplicado: lo guardado coincide con lo propuesto.
                    a = prop['actual']
                    prop['ya_aplicado'] = {
                        'telefonico': a['telefonico'],
                        'no_visitar': a['no_visitar'],
                        'frecuencia': (not a['no_visitar'] and actual['fijada']
                                       and a['frecuencia_dias'] == (prop['cambio'] or {}).get('dias')),
                    }.get((prop['cambio'] or {}).get('accion'), False)
                fila['propuestas'][cand['codigo']] = prop
            fila['codigo'] = cands[0]['codigo'] if len(cands) == 1 else ''
            filas.append(fila)
        secciones.append({k: sec[k] for k in ('id', 'titulo', 'explica', 'accion')} | {'filas': filas})

    equivalencias = []
    for eq in EQUIVALENCIAS:
        grupo = set()
        for cod in eq['codigos']:
            grupo.update(pirineos.codigos_hermanos(cod))
        equivalencias.append({
            **eq,
            'grupo': sorted(grupo, key=lambda x: int(x) if x.isdigit() else 0),
            'nombres': {h: cl[h]['nombre'] for h in grupo if h in cl},
            'principal_actual': pirineos.principal(eq['codigos'][0]),
            'candidatos_principal': candidatos(eq['principal']),
        })
    return {
        'secciones': secciones,
        'equivalencias': equivalencias,
        'criterio': ('D: contactos de los últimos 180 días → intervalo medio → opción de frecuencia más cercana; '
                     'si aun así saldría «visitado de más» se toma la siguiente más corta. '
                     'E: punto medio en días entre la frecuencia vigente y la calculada como en D. '
                     'Nada se guarda hasta pulsar «Aplicar»; antes se hace una copia para poder deshacerlo.'),
    }
