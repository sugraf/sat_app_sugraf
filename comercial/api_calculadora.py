# comercial/api_calculadora.py
"""Calculadora de ofertas (/api/comercial/calculadora/...).

Comerciales y Master la usan igual (ven costes y márgenes); solo Master cambia los Ajustes.
Las rutas /vista solo calculan y preparan las filas; las de guardar escriben en los Excel.
"""
from fastapi import APIRouter, Body, Depends, HTTPException

from comercial import calculadora
from comercial.usuarios import Sesion, sesion_actual

router = APIRouter()


def _llamar(fn, *args):
    try:
        return fn(*args)
    except HTTPException:
        raise
    except (ValueError, FileNotFoundError) as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.get('/ajustes')
def ver_ajustes(s: Sesion = Depends(sesion_actual)):
    return {'ajustes': _llamar(calculadora.ajustes), 'puede_editar': s.rol == 'master',
            'columnas_precio_maquinas': list(calculadora.COLUMNAS_PRECIO_MAQUINA)}


@router.put('/ajustes')
def cambiar_ajustes(datos: dict = Body(...), s: Sesion = Depends(sesion_actual)):
    if s.rol != 'master':
        raise HTTPException(status_code=403, detail='Solo Master puede cambiar los ajustes de la calculadora.')
    return {'ajustes': _llamar(calculadora.guardar_ajustes, datos)}


@router.get('/estado')
def estado(s: Sesion = Depends(sesion_actual)):
    return _llamar(calculadora.estado)


@router.get('/clientes')
def clientes(q: str = '', s: Sesion = Depends(sesion_actual)):
    return {'clientes': _llamar(calculadora.clientes, q)}


@router.get('/clientes/{codigo}')
def cliente(codigo: str, s: Sesion = Depends(sesion_actual)):
    c = _llamar(calculadora.cliente, codigo)
    if not c:
        raise HTTPException(status_code=404, detail='Cliente no encontrado.')
    return c


@router.get('/articulos')
def articulos(q: str = '', s: Sesion = Depends(sesion_actual)):
    return {'articulos': _llamar(calculadora.articulos, q)}


@router.get('/maquinas')
def maquinas(s: Sesion = Depends(sesion_actual)):
    d = _llamar(calculadora.libro_maquinas)
    return {'equipos': d['equipos'], 'ultimos': d['ultimos'], 'siguiente': d['siguiente'], 'proveedores': d.get('proveedores', [])}


@router.get('/consumibles')
def consumibles(s: Sesion = Depends(sesion_actual)):
    return {'archivos': _llamar(calculadora.archivos_consumibles)}


@router.post('/calcular/maquina')
def calcular_maquina(d: dict = Body(...), s: Sesion = Depends(sesion_actual)):
    return _llamar(lambda: calculadora.calcular_maquina(d, calculadora.ajustes()))


@router.post('/calcular/formato')
def calcular_formato(d: dict = Body(...), s: Sesion = Depends(sesion_actual)):
    return _llamar(lambda: calculadora.calcular_formato(d, calculadora.ajustes()))


@router.post('/maquina/vista')
def vista_maquina(d: dict = Body(...), s: Sesion = Depends(sesion_actual)):
    return _vista(_llamar(calculadora.oferta_maquina, d, s.nombre))


@router.post('/consumibles/vista')
def vista_consumibles(d: dict = Body(...), s: Sesion = Depends(sesion_actual)):
    return _vista(_llamar(calculadora.oferta_consumibles, d, s.nombre))


@router.post('/maquina')
def guardar_maquina(d: dict = Body(...), s: Sesion = Depends(sesion_actual)):
    return _llamar(calculadora.guardar_maquina, d, s.nombre)


@router.post('/consumibles')
def guardar_consumibles(d: dict = Body(...), s: Sesion = Depends(sesion_actual)):
    return _llamar(calculadora.guardar_consumibles, d, s.nombre)


def _vista(prep):
    """Filas tal como irán al Excel (fechas como texto para el navegador)."""
    def limpio(f):
        return {k: (v.strftime('%d/%m/%Y') if hasattr(v, 'strftime') else v) for k, v in f.items() if v not in (None, '')}
    return {'archivo': prep['archivo'], 'hoja': prep['hoja'], 'numero': prep['numero'],
            'filas': [limpio(f) for f in prep['filas']], 'calculo': prep['calculo'], 'nuevos': prep.get('nuevos', [])}
