"""Comprobación de las cifras de una respuesta antes de enseñarla.

Se sacan los números de la respuesta y se busca cada uno en lo que han devuelto las herramientas (admitiendo el
redondeo con que está escrito). Los que no aparecen se devuelven al modelo UNA vez para que los compruebe o los
corrija: pueden ser cálculos correctos (una resta, un porcentaje) o un error. Sin Qt ni llamadas a OpenAI.
"""
import bisect
import re

_NUM = re.compile(r"(?<![\w.,/-])([+\-−]?)(\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+(?:,\d+)?)(?![\w/]|[.,]\d)\s*(%|€|k€|M€|millones|millón|mil\b)?")
_NUM_DATOS = re.compile(r"\d+(?:\.\d+)?")
_NUM_ES = re.compile(r"(?<![\d.,])\d{1,3}(?:\.\d{3})+(?:,\d+)?(?![\d])|(?<![\d.,])\d+,\d+(?![\d])")
ESCALA = {"k€": 1e3, "mil": 1e3, "M€": 1e6, "millones": 1e6, "millón": 1e6}


def _valor_es(t):
    return float(t.replace(".", "").replace(",", "."))


def cifras(texto):
    """[(como está escrita, valor, tolerancia, es porcentaje)] de las cifras que merece la pena comprobar."""
    texto = re.sub(r"\[[^\]]*\]\([^)]*\)", " ", texto)                          # enlaces
    texto = re.sub(r"\b\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?\b|\b\d{1,2}:\d{2}\b", " ", texto)      # fechas y horas
    res = []
    for m in _NUM.finditer(texto):
        crudo, unidad = m.group(2), m.group(3) or ""
        v = _valor_es(crudo)
        decimales = len(crudo.split(",")[1]) if "," in crudo else 0
        if not unidad and not decimales and (v < 100 or (1990 <= v <= 2100 and "." not in crudo)):
            continue                                                            # recuentos pequeños, años, numeración
        if v == 0 or (unidad == "%" and v == 100):
            continue
        escala = ESCALA.get(unidad, 1)
        # medio dígito de lo escrito; una cifra redonda («unos 24.000 €») admite el 1 %
        tol = 0.5 * 10 ** -decimales * escala * 1.02
        if not decimales and v >= 1000 and v % 100 == 0:
            tol = max(tol, 0.01 * v * escala)
        res.append((m.group(0).strip(), v * escala, tol, unidad == "%"))
    return res


def _numeros(evidencia):
    v = set()
    for t in evidencia:
        v.update(float(x) for x in _NUM_DATOS.findall(t))
        v.update(_valor_es(x) for x in _NUM_ES.findall(t))
    return sorted(v)


def sin_respaldo(respuesta, evidencia, maximo=12):
    """Cifras de la respuesta que no aparecen en los textos de `evidencia`."""
    datos = _numeros(evidencia)

    def hay(x, tol):
        i = bisect.bisect_left(datos, x - tol)
        return i < len(datos) and datos[i] <= x + tol
    res = []
    for escrita, x, tol, pct in cifras(respuesta):
        if hay(x, tol) or (pct and hay(x / 100, tol / 100)):
            continue
        if escrita not in res:
            res.append(escrita)
    return res[:maximo]


def aviso(faltan):
    return ("COMPROBACIÓN AUTOMÁTICA (el usuario no la ve). Estas cifras de tu respuesta no aparecen tal cual en los datos consultados: "
            + "; ".join(faltan) + ". Si son cálculos tuyos (restas, sumas, porcentajes), compruébalos con las herramientas; si no salen de los datos, "
            "corrígelas o quítalas. Después escribe la respuesta definitiva completa, con el mismo estilo y sin mencionar esta comprobación.")
