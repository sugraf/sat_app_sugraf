"""Buscador de clientes: un solo criterio para todos los sitios donde se busca un cliente por su nombre.

La pantalla (comercial.html: indiceBusca, puntosBusca, parecidoBusca) usa el mismo criterio en el móvil: si se cambia
algo aquí, hay que cambiarlo también allí.

  1. Da igual el orden de las palabras, las tildes, los puntos, las comas, los guiones, la «S.L.» final y si va
     junto o separado («joscar» encuentra «IMPRENTA JOS-CAR,S.L.»).
  2. Si no sale ninguno, los de nombre parecido (una letra cambiada, b/v, h, ll/y, z/s...).
"""
import re

from comercial.usuarios import normalizar

FORMAS = {'SA', 'SL', 'SLU', 'SAU', 'SLL', 'SAL', 'SLNE', 'SC', 'SCP', 'SCOOP', 'SCL', 'CB', 'COOP', 'SLP', 'SRC',
          'S', 'L', 'A', 'U', 'C'}
ENLACES = {'DE', 'DEL', 'LA', 'EL', 'LOS', 'LAS', 'Y', 'E', 'I', 'EN'}


def _limpio(texto):
    t = re.sub(r'\bMª', 'MARIA ', normalizar(texto))
    return ' '.join(re.sub(r'[^A-Z0-9]+', ' ', t).split())


def _palabras(texto):
    """Palabras del texto; las siglas con puntos valen sueltas y juntas (I.D.E.A. -> I D E A IDEA)."""
    siglas = re.sub(r'\b([A-Z0-9])\.(?=[A-Z0-9]\b)', r'\1', normalizar(texto))
    return list(dict.fromkeys(_limpio(texto).split() + _limpio(siglas).split()))


def _sonido(p):
    """La palabra «como suena», para que las faltas habituales no impidan encontrarla."""
    p = re.sub(r'(?<!C)H', '', p).replace('LL', 'Y').replace('V', 'B').replace('W', 'B').replace('Z', 'S')
    p = re.sub(r'C(?=[EI])', 'S', p)
    p = re.sub(r'G(?=[EI])', 'J', p)
    p = re.sub(r'QU?|C(?!H)', 'K', p)
    return re.sub(r'(.)\1+', r'\1', p)


def _distancia(a, b, maximo):
    """Letras de diferencia (cambiada, de más, de menos o dos cruzadas); maximo + 1 si son más."""
    if abs(len(a) - len(b)) > maximo:
        return maximo + 1
    previa2, previa = [], list(range(len(b) + 1))
    for i in range(1, len(a) + 1):
        fila = [i]
        for j in range(1, len(b) + 1):
            d = min(previa[j] + 1, fila[j - 1] + 1, previa[j - 1] + (a[i - 1] != b[j - 1]))
            if i > 1 and j > 1 and a[i - 1] == b[j - 2] and a[i - 2] == b[j - 1]:
                d = min(d, previa2[j - 2] + 1)
            fila.append(d)
        previa2, previa = previa, fila
    return min(previa[-1], maximo + 1)


def consulta(q):
    todas = _limpio(q).split()
    palabras = list(todas)
    while len(palabras) > 1 and palabras[-1] in FORMAS:
        palabras.pop()
    utiles = [p for p in palabras if p not in ENLACES]
    return {'palabras': utiles or palabras, 'frase': ' '.join(palabras), 'junto': ''.join(palabras), 'todo': ''.join(todas)}


def indice(nombres, resto=(), codigo='', nif=''):
    """nombres: razón social y nombre comercial · resto: población, provincia..."""
    del_nombre = list(dict.fromkeys(p for n in nombres for p in _palabras(n)))
    return {'nombre': del_nombre, 'texto': ' '.join(del_nombre + [p for r in resto for p in _palabras(r)] + [str(codigo), _limpio(nif)]),
            'frases': [_limpio(n) for n in nombres if n], 'juntos': [_limpio(n).replace(' ', '') for n in nombres if n],
            'codigo': str(codigo), 'nif': _limpio(nif).replace(' ', '')}


def puntos(x, c):
    """Lo bien que encaja (0 = lo que más) o None si no encaja."""
    if not c['palabras']:
        return 9
    if c['todo'] and c['todo'] in (x['codigo'], x['nif']):
        return 0
    junto = len(c['junto']) >= 4 and any(c['junto'] in j for j in x['juntos'])
    if not junto and not (len(c['todo']) >= 5 and c['todo'] in x['nif']) and not all(
            p in x['texto'] or (len(p) >= 5 and any(p in j for j in x['juntos'])) for p in c['palabras']):
        return None
    if any(f.startswith(c['frase']) for f in x['frases']):
        return 1
    if junto:
        return 2
    if all(any(n.startswith(p) for n in x['nombre']) for p in c['palabras']):
        return 3
    return 4 if all((' ' + p) in (' ' + x['texto']) for p in c['palabras']) else 5


def parecido(x, c):
    """Letras de diferencia con un nombre parecido, o None si no se parece."""
    if not any(len(p) >= 4 and not re.search(r'\d', p) for p in c['palabras']):
        return None
    total = 0
    for p in c['palabras']:
        if p in x['texto']:
            continue
        s = _sonido(p)
        if len(s) < 4 or re.search(r'\d', p):
            return None
        maximo = 2 if len(s) >= 8 else 1
        mejor = maximo + 1
        for n in x['nombre']:
            for a, t in ((s, _sonido(n)), (p, n)):
                if len(t) >= 4:
                    mejor = min(mejor, _distancia(a, t, maximo), _distancia(a, t[:len(a)], maximo))
        if mejor > maximo:
            return None
        total += mejor
    return total


def buscar(clientes, q):
    """Clientes (de pirineos.clientes()) que encajan con lo escrito, primero los que mejor encajan."""
    c = consulta(q)
    if not c['palabras']:
        return []
    fichas = [(cli, indice([cli['nombre'], cli['nombre_comercial']], [cli['poblacion'], cli['provincia']], cli['codigo'], cli['nif']))
              for cli in clientes]
    for medir in (puntos, parecido):
        res = [(v, cli['nombre'], cli) for cli, x in fichas if (v := medir(x, c)) is not None]
        if res:
            return [cli for _, _, cli in sorted(res, key=lambda r: r[:2])]
    return []
