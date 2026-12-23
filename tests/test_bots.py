"""Pruebas de lo común de los bots (contexto, personaje, cifras). Sin Drive ni OpenAI.

    pip install pytest httpx  &&  python -m pytest tests -q
"""
import json
import os
import sys
from pathlib import Path
from types import SimpleNamespace as NS

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
os.environ.setdefault('GOOGLE_CREDENTIALS_JSON', json.dumps({'private_key': 'prueba', 'client_email': 'x'}))
from fastapi.testclient import TestClient  # noqa: E402

import contexto_bots as cb  # noqa: E402
import main  # noqa: E402
from Control_IA import api_control  # noqa: E402
from comercial import asistente, usuarios  # noqa: E402


@pytest.fixture
def web(tmp_path, monkeypatch):
    monkeypatch.setenv('COMERCIAL_LOCAL_DIR', str(tmp_path))
    (tmp_path / 'Comerciales').mkdir()
    (tmp_path / 'Comerciales' / cb.FICHERO).write_text('')          # recién creado a mano, vacío
    cb._cache.update(datos=None, leido=0.0)
    cb._reglas.update(doc=None, leido=None)
    return NS(cliente=TestClient(main.app), dir=tmp_path, com={'Authorization': 'Bearer ' + usuarios.crear_token('sergio')})


def test_contexto_comercial(web):
    c, h, url = web.cliente, web.com, '/api/comercial/contexto'
    assert c.get(url).status_code == 401
    assert c.get(url, headers=h).json() == {'documentos': [], 'uso': 0}
    assert c.post(url, headers=h, json={'titulo': 'Pagos', 'texto': 'X paga el 25'}).status_code == 200
    d = c.get(url, headers=h).json()['documentos'][0]
    assert d['autor'] == 'Sergio' and d['activo'] and 'X paga el 25' in cb.para_modelo('comercial') and cb.para_modelo('sat') == ''
    assert c.post(url, headers=h, json={'id': d['id'], 'version': 'vieja', 'titulo': 'a', 'texto': 'b'}).status_code == 409
    assert c.post(url, headers=h, json={'id': d['id'], 'version': d['version'], 'titulo': 'Pagos', 'texto': 'X paga el 30'}).status_code == 200
    assert 'el 30' in cb.para_modelo('comercial')
    c.post(f"{url}/{d['id']}/activo", headers=h, json={'activo': False})
    assert cb.para_modelo('comercial') == ''
    assert c.post(url, headers=h, json={'titulo': 'Largo', 'texto': 'x' * (cb.MAX_TOTAL + 1)}).status_code == 400
    assert c.delete(f"{url}/{d['id']}", headers=h).status_code == 200 and c.get(url, headers=h).json()['documentos'] == []


def test_reglas_de_lucia_solo_en_comercial_y_solo_lectura(web):
    (web.dir / 'Ofertas').mkdir()
    (web.dir / 'Ofertas' / cb.FICHERO_REGLAS).write_text('INO ha cerrado', encoding='utf-8')
    assert 'INO ha cerrado' in cb.para_modelo('comercial') and cb.para_modelo('sat') == ''
    c, h, url = web.cliente, web.com, '/api/comercial/contexto'
    assert c.delete(f'{url}/{cb.ID_REGLAS}', headers=h).status_code == 404
    assert c.post(f'{url}/{cb.ID_REGLAS}/activo', headers=h, json={'activo': False}).status_code == 200
    assert cb.para_modelo('comercial') == ''


def test_contexto_sat_sin_contrasena_y_separado(web):
    c, url = web.cliente, '/api/control/contexto'
    assert c.post(url, json={'titulo': 'Aviso', 'texto': 'Tóner Xerox: se cambia a Fuji', 'autor': 'Ion'}).status_code == 200
    d = c.get(url).json()['documentos'][0]
    assert d['autor'] == 'Ion' and 'Fuji' in cb.para_modelo('sat') and cb.para_modelo('comercial') == ''
    c.post('/api/comercial/contexto', headers=web.com, json={'titulo': 'Venta', 'texto': 'solo comerciales'})
    com = c.get('/api/comercial/contexto', headers=web.com).json()['documentos'][0]
    assert len(c.get(url).json()['documentos']) == 1                                   # el SAT no ve ni toca las de Comercial
    assert c.delete(f"{url}/{com['id']}").status_code == 404
    assert c.delete(f"/api/comercial/contexto/{d['id']}", headers=web.com).status_code == 404
    assert c.delete(f"{url}/{d['id']}").status_code == 200 and cb.para_modelo('sat') == ''


def test_fichero_danado_no_se_pisa(web):
    f = web.dir / 'Comerciales' / cb.FICHERO
    f.write_text('{roto')
    assert web.cliente.post('/api/comercial/contexto', headers=web.com, json={'titulo': 'a', 'texto': 'b'}).status_code == 503
    assert f.read_text() == '{roto' and cb.para_modelo('comercial') == ''


def test_personaje():
    for prompt in (asistente.PROMPT, api_control.PROMPT_SISTEMA):
        assert 'Te llamas Cayetano y eres el asistente' in cb.adaptar(prompt, '')
        ella = cb.adaptar(prompt, 'cayetana')
        assert 'Te llamas Cayetana y eres la asistente' in ella and 'Cayetano' not in ella
        assert 'La primera frase contesta' in ella


def _r(texto='', llamadas=(), id='r'):
    return NS(id=id, status='completed', output_text=texto, usage=None,
              output=[NS(type='function_call', name=n, arguments=json.dumps(a), call_id=f'c{i}') for i, (n, a) in enumerate(llamadas)])


@pytest.mark.parametrize('repaso', ['Ha comprado 1.200 €.', None])
def test_comercial_repasa_las_cifras(web, monkeypatch, repaso):
    monkeypatch.setattr(asistente, '_ejecutar', lambda s, n, a: {'importe': 1200})
    guion = [_r(llamadas=[('buscar_clientes', {'texto': 'x'})]), _r('Ha comprado 9.999 €.'), _r(repaso) if repaso else RuntimeError('red')]
    vistas = []

    def crear(**p):
        vistas.append(dict(p))
        r = guion.pop(0)
        if isinstance(r, Exception):
            raise r
        return r
    r = asistente.responder(usuarios.Sesion('sergio'), '¿Cuánto?', [], {}, cliente=NS(responses=NS(create=crear)), personaje='cayetana')
    assert r['respuesta'] == (repaso or 'Ha comprado 9.999 €.') and len(vistas) == 3
    assert 'Cayetana' in vistas[0]['instructions'] and '9.999 €' in vistas[2]['input'][0]['content']


def test_modelo_de_reserva(monkeypatch):
    class NoExiste(Exception):
        pass
    monkeypatch.setattr(api_control, 'NotFoundError', NoExiste)
    monkeypatch.setattr(api_control, 'MODELO_IA', 'gpt-x')

    def crear(**p):
        if p['model'] == 'gpt-x':
            raise NoExiste()
        return p['model']
    p = {'model': 'gpt-x'}
    assert api_control.crear_respuesta(NS(responses=NS(create=crear)), p) == api_control.MODELO_RESERVA == p['model'] == api_control.MODELO_IA


def test_lo_que_se_sirve(web):
    for url in ('/chatbot.js', '/comercial/robot.js'):
        t = web.cliente.get(url).text
        assert 0 < t.index('window.SugrafBotComun = {') < t.index('BOT.montar(')
    for n in ('cayetano', 'cayetana', 'sat_cayetano', 'sat_cayetana'):
        assert web.cliente.get(f'/bot_{n}.png').headers['content-type'] == 'image/png'
