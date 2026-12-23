# main.py_prueba_publico
import os
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import HTMLResponse, JSONResponse, FileResponse, RedirectResponse, Response
from generador.api_generador import router as generador_router
from gestor.api_gestor import router as gestor_router
from adjudicados.api_adjudicados import router as adjudicados_router
from Control_IA.api_control import router as control_ia_router
from historicos.api_historicos import router as historicos_router
from manuales.api_manuales import router as manuales_router
from comercial.api_comercial import router as comercial_router

app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(generador_router, prefix="/api/generador")
app.include_router(gestor_router, prefix="/api/gestor")
app.include_router(adjudicados_router, prefix="/api/adjudicados")
app.include_router(control_ia_router, prefix="/api/control")
app.include_router(historicos_router, prefix="/api/historicos")
app.include_router(manuales_router, prefix="/api/manuales")
app.include_router(comercial_router, prefix="/api/comercial")

def get_html(path):
    if os.path.exists(path):
        with open(path, "r", encoding="utf-8") as f:
            return f.read()
    return f"Error: {path} no encontrado."

def js_bot(carpeta, fichero):
    """Código del bot de una app, con lo común de los dos (personaje, contexto y estética) delante."""
    base = os.path.dirname(__file__)
    partes = []
    for ruta in (os.path.join(base, "Control_IA", "bot_comun.js"), os.path.join(base, carpeta, fichero)):
        with open(ruta, "r", encoding="utf-8") as f:
            partes.append(f.read())
    return Response("\n".join(partes), media_type="application/javascript", headers={"Cache-Control": "no-cache"})

# Qué se abre en la dirección principal (https://satappsugraf.vercel.app/):
#   "sat" -> la app del servicio técnico (como hasta ahora)
#   "hub" -> la pantalla para elegir entre Servicio técnico y Comercial
# Cada app tiene además su propia dirección fija: /sat y /comercial.
PAGINA_PRINCIPAL = "sat"

@app.get("/", response_class=HTMLResponse)
def home():
    if PAGINA_PRINCIPAL == "hub":
        return get_html(os.path.join(os.path.dirname(__file__), "hub.html"))
    return get_html(os.path.join(os.path.dirname(__file__), "index.html"))

@app.get("/sat", response_class=HTMLResponse)
def home_sat():
    return get_html(os.path.join(os.path.dirname(__file__), "index.html"))

@app.get("/hub", response_class=HTMLResponse)
def home_hub():
    return get_html(os.path.join(os.path.dirname(__file__), "hub.html"))

@app.get("/vista/generador", response_class=HTMLResponse)
def view_generador():
    return get_html(os.path.join(os.path.dirname(__file__), "generador", "generador.html"))

@app.get("/vista/gestor", response_class=HTMLResponse)
def view_gestor():
    return get_html(os.path.join(os.path.dirname(__file__), "gestor", "gestor.html"))

@app.get("/vista/adjudicados", response_class=HTMLResponse)
def view_adjudicados():
    return get_html(os.path.join(os.path.dirname(__file__), "adjudicados", "adjudicados.html"))

@app.get("/vista/historicos", response_class=HTMLResponse)
def view_historicos():
    return get_html(os.path.join(os.path.dirname(__file__), "historicos", "historicos.html"))

@app.get("/vista/manuales", response_class=HTMLResponse)
def view_manuales():
    return get_html(os.path.join(os.path.dirname(__file__), "manuales", "manuales.html"))

# Master del SAT: avisos a comerciales sobre clientes (SAT sin resolver o sin pagar, quejas...)
@app.get("/vista/incidencias", response_class=HTMLResponse)
def view_incidencias_sat():
    return get_html(os.path.join(os.path.dirname(__file__), "incidencias_sat", "incidencias.html"))

# ---- App de comerciales: independiente del SAT (su propio acceso y su propio icono)
@app.get("/comercial", response_class=HTMLResponse)
def view_comercial():
    return get_html(os.path.join(os.path.dirname(__file__), "comercial", "comercial.html"))

@app.get("/vista/comercial")
def view_comercial_antigua():
    return RedirectResponse("/comercial")

@app.get("/comercial/robot.js")
def get_robot_comercial():
    return js_bot("comercial", "robot.js")

@app.get("/comercial/calculadora.js")
def get_calculadora_comercial():
    return FileResponse(os.path.join(os.path.dirname(__file__), "comercial", "calculadora.js"), media_type="application/javascript")

@app.get("/comercial/manifest.json")
def get_manifest_comercial():
    return JSONResponse(content={
        "name": "Sugraf Comercial",
        "short_name": "Sugraf Comercial",
        "start_url": "/comercial",
        "scope": "/comercial",
        "display": "standalone",
        "background_color": "#0a1526",
        "theme_color": "#0a1526",
        "icons": [{"src": "/comercial/icono.png", "sizes": "512x512", "type": "image/png"}]
    })

@app.get("/comercial/{archivo}.png")
def get_png_comercial(archivo: str):
    if archivo not in ("logo", "icono"):
        raise HTTPException(status_code=404, detail="Not found")
    return FileResponse(os.path.join(os.path.dirname(__file__), "comercial", f"{archivo}.png"), media_type="image/png")

@app.get("/{filename}.png")
def get_png(filename: str):
    ruta = os.path.join(os.path.dirname(__file__), f"{filename}.png")
    if os.path.exists(ruta): return FileResponse(ruta, media_type="image/png")
    raise HTTPException(status_code=404, detail="Not found")

@app.get("/chatbot.js")
def get_chatbot_js():
    return js_bot("Control_IA", "chatbot.js")

@app.get("/{filename}.js")
def get_js(filename: str):
    if "/" in filename or "\\" in filename or ".." in filename:
        raise HTTPException(status_code=404, detail="Not found")
    ruta = os.path.join(os.path.dirname(__file__), f"{filename}.js")
    if os.path.exists(ruta): return FileResponse(ruta, media_type="application/javascript")
    raise HTTPException(status_code=404, detail="Not found")

@app.get("/{filename}.css")
def get_css(filename: str):
    if "/" in filename or "\\" in filename or ".." in filename:
        raise HTTPException(status_code=404, detail="Not found")
    ruta = os.path.join(os.path.dirname(__file__), f"{filename}.css")
    if os.path.exists(ruta): return FileResponse(ruta, media_type="text/css")
    raise HTTPException(status_code=404, detail="Not found")

@app.get("/manifest.json")
def get_manifest():
    return JSONResponse(content={
        "name": "Sugraf SAT",
        "short_name": "Sugraf SAT",
        "start_url": "/sat",
        "display": "standalone",
        "background_color": "#070e1c",
        "theme_color": "#ffffff",
        "icons": [{"src": "/logo_ejecutable.png", "sizes": "512x512", "type": "image/png"}]
    })
