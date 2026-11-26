"""
PalmaData · Clima · Endpoints
=============================
Rutas bajo /api/clima. Todas exigen sesión. Leen plantacion.estacion_meteo,
que se llena desde Cargar datos · Estación meteorológica.

  /rango                  primera y última lectura (para el filtro)
  /datos                  la tabla, por páginas
  /excel                  todas las columnas del rango, en Excel
  /analisis               tarjetas, series, día promedio, rosa de vientos
                          y calidad de los datos
  /analisis/excel         el resumen por día, semana o mes
"""
from datetime import date, datetime, time
from decimal import Decimal
from io import BytesIO

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import Response
from openpyxl import Workbook
from openpyxl.cell import WriteOnlyCell
from openpyxl.styles import Alignment, Font, PatternFill

from ...core import security
from . import repository as repo
from .columnas import COLUMNAS, etiqueta_con_unidad

router = APIRouter(prefix="/api/clima", tags=["clima"])

XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
VERDE = "16412B"
POR_PAGINA_MAX = 1000


def sesion(request: Request) -> dict:
    usuario = security.usuario_actual(request)
    if not usuario:
        raise HTTPException(401, "Sesión no iniciada.")
    return usuario


def _limpiar(v):
    if isinstance(v, datetime):
        return v.strftime("%Y-%m-%d %H:%M")
    if isinstance(v, date):
        return v.isoformat()
    if isinstance(v, time):
        return v.strftime("%H:%M")
    if isinstance(v, Decimal):
        return float(v)
    return v


def _fila(f: dict | None) -> dict | None:
    return {k: _limpiar(v) for k, v in f.items()} if f else None


def _exigir_tabla():
    if not repo.existe():
        raise HTTPException(409, "La tabla plantacion.estacion_meteo no existe en esta base: "
                                 "falta correr el script 56_clima_estacion_meteo.sql.")


def _validar(desde, hasta):
    if desde and hasta and desde > hasta:
        raise HTTPException(400, "La fecha «desde» es posterior a «hasta».")


def _nombre(base: str, desde, hasta) -> str:
    partes = [base]
    if desde:
        partes.append(str(desde).replace("-", ""))
    if hasta and hasta != desde:
        partes.append("a_" + str(hasta).replace("-", ""))
    return "_".join(partes) + ".xlsx"


def _columnas_json() -> list[dict]:
    return [{"bd": c["bd"], "etiqueta": c["etiqueta"], "unidad": c["unidad"],
             "tipo": c["tipo"]} for c in COLUMNAS]


# ─── Rango y tabla ───────────────────────────────────────────────────────────

@router.get("/rango")
def get_rango(_=Depends(sesion)):
    if not repo.existe():
        return {"ok": True, "existe": False}
    return {"ok": True, "existe": True, **_fila(repo.rango())}


@router.get("/datos")
def get_datos(desde: date | None = Query(None), hasta: date | None = Query(None),
              pagina: int = Query(1, ge=1),
              por_pagina: int = Query(200, ge=10, le=POR_PAGINA_MAX),
              orden: str = Query("desc", pattern="^(asc|desc)$"),
              _=Depends(sesion)):
    _exigir_tabla()
    _validar(desde, hasta)
    total = repo.contar(desde, hasta)
    paginas = max(1, -(-total // por_pagina))
    pagina = min(pagina, paginas)
    filas = repo.pagina(desde, hasta, por_pagina, (pagina - 1) * por_pagina, orden == "asc")
    return {"ok": True, "total": total, "pagina": pagina, "paginas": paginas,
            "por_pagina": por_pagina, "columnas": _columnas_json(),
            "filas": [_fila(f) for f in filas]}


def _celda_titulo(ws, texto):
    c = WriteOnlyCell(ws, value=texto)
    c.font = Font(bold=True, color="FFFFFF", size=10)
    c.fill = PatternFill("solid", fgColor=VERDE)
    c.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
    return c


@router.get("/excel")
def get_excel(desde: date | None = Query(None), hasta: date | None = Query(None),
              _=Depends(sesion)):
    """Todas las columnas de la estación en el rango, en orden cronológico."""
    _exigir_tabla()
    _validar(desde, hasta)
    total = repo.contar(desde, hasta)
    if not total:
        raise HTTPException(404, "No hay registros de la estación en esas fechas.")
    if total > 1_000_000:
        raise HTTPException(400, f"Son {total:,} registros y Excel admite hasta un millón "
                                 f"por hoja. Acota el rango de fechas.".replace(",", "."))

    # write_only: escribe fila por fila sin guardar la hoja entera en memoria
    wb = Workbook(write_only=True)
    ws = wb.create_sheet("estacion")
    for i, c in enumerate(COLUMNAS):
        ws.column_dimensions[_letra(i)].width = 11 if c["tipo"] in ("fecha", "hora") else \
            max(10, min(22, len(etiqueta_con_unidad(c)) * 0.75 + 4))
    ws.freeze_panes = "C2"
    ws.append([_celda_titulo(ws, etiqueta_con_unidad(c)) for c in COLUMNAS])

    formato = {"fecha": "dd/mm/yyyy", "hora": "hh:mm"}
    for f in repo.recorrer(desde, hasta):
        fila = []
        for c in COLUMNAS:
            v = f.get(c["bd"])
            if c["tipo"] in formato and v is not None:
                celda = WriteOnlyCell(ws, value=v)
                celda.number_format = formato[c["tipo"]]
                fila.append(celda)
            else:
                fila.append(float(v) if isinstance(v, Decimal) else v)
        ws.append(fila)

    nota = wb.create_sheet("filtros")
    for linea in [
        "Estación meteorológica",
        f"Fechas: {desde or 'desde el inicio'} a {hasta or 'hasta el final'}",
        f"Registros: {total:,}".replace(",", "."),
        "Unidades de la configuración de WeatherLink. «Interior» es el sensor de la consola.",
        "Celda vacía = la estación no registró ese dato («---» en el archivo).",
    ]:
        nota.append([linea])
    nota.column_dimensions["A"].width = 80

    buf = BytesIO()
    wb.save(buf)
    archivo = _nombre("clima_estacion", desde, hasta)
    return Response(content=buf.getvalue(), media_type=XLSX,
                    headers={"Content-Disposition": f'attachment; filename="{archivo}"'})


def _letra(i: int) -> str:
    s = ""
    i += 1
    while i:
        i, r = divmod(i - 1, 26)
        s = chr(65 + r) + s
    return s


# ─── Análisis ────────────────────────────────────────────────────────────────

def _agrupar_auto(desde, hasta, agrupar: str) -> str:
    if agrupar in ("dia", "semana", "mes"):
        return agrupar
    r = repo.rango()
    d0 = desde or r.get("fecha_min")
    d1 = hasta or r.get("fecha_max")
    if not d0 or not d1:
        return "dia"
    dias = (d1 - d0).days + 1
    return "dia" if dias <= 92 else ("semana" if dias <= 400 else "mes")


@router.get("/analisis")
def get_analisis(desde: date | None = Query(None), hasta: date | None = Query(None),
                 agrupar: str = Query("auto", pattern="^(auto|dia|semana|mes)$"),
                 _=Depends(sesion)):
    _exigir_tabla()
    _validar(desde, hasta)
    agr = _agrupar_auto(desde, hasta, agrupar)
    serie = [_fila(x) for x in repo.serie(desde, hasta, agr)]

    # Lluvia − ETo acumulado, período a período
    acum = 0.0
    for p in serie:
        acum += float(p["balance"] or 0)
        p["balance_acum"] = round(acum, 2)

    cal = repo.calidad(desde, hasta)
    res = cal["resumen"] or {}
    minutos = float(res.get("minutos") or 0)
    rango_min = float(res.get("minutos_rango") or 0)
    huecos = cal["huecos"]
    return {
        "ok": True,
        "agrupar": agr,
        "totales": _fila(repo.totales(desde, hasta)),
        "extremos": {k: _fila(v) for k, v in repo.extremos(desde, hasta).items()},
        "serie": serie,
        "horario": [_fila(x) for x in repo.horario(desde, hasta)],
        "rosa": _rosa(repo.rosa(desde, hasta)),
        "calidad": {
            "registros": res.get("registros") or 0,
            "desde": _limpiar(res.get("desde")),
            "hasta": _limpiar(res.get("hasta")),
            "cobertura": round(100 * minutos / rango_min, 1) if rango_min else None,
            "recepcion": _limpiar(res.get("recepcion")),
            "recepcion_baja": res.get("recepcion_baja") or 0,
            "huecos_n": len(huecos),
            "huecos_horas": round(sum(float(h["minutos"]) for h in huecos) / 60, 1),
            "huecos": [_fila(h) for h in huecos[:15]],
        },
    }


def _rosa(r: dict) -> dict:
    def limpia(x):
        return {"direcciones": [_fila(d) for d in x["direcciones"]],
                "total_min": _limpiar(x["total_min"]),
                "calma_min": _limpiar(x["calma_min"])}
    return {"clases": r["clases"], "viento": limpia(r["viento"]), "rafaga": limpia(r["rafaga"])}


COLUMNAS_RESUMEN = [
    ("periodo", "Período"), ("desde", "Desde"), ("hasta", "Hasta"), ("dias", "Días con datos"),
    ("temp_media", "Temp. media (°C)"), ("temp_max", "Temp. máxima (°C)"),
    ("temp_min", "Temp. mínima (°C)"), ("temp_max_media", "Promedio de máximas (°C)"),
    ("temp_min_media", "Promedio de mínimas (°C)"),
    ("hum_media", "Humedad exterior media (%)"), ("hum_min", "Humedad exterior mínima (%)"),
    ("lluvia", "Lluvia (mm)"), ("dias_lluvia", "Días con lluvia ≥ 1 mm"),
    ("lluvia_max_dia", "Lluvia máx. en un día (mm)"), ("int_max", "Intensidad máx. (mm/h)"),
    ("et", "Evapotranspiración de referencia ETo (mm)"), ("balance", "Lluvia − ETo (mm)"),
    ("balance_acum", "Lluvia − ETo acumulado (mm)"),
    ("energia", "Energía solar (MJ/m²)"), ("energia_dia", "Energía solar por día (MJ/m²)"),
    ("horas_sol", "Horas de sol aprox."), ("rad_max", "Radiación máx. (W/m²)"),
    ("dpv_dia", "DPV medio diurno (kPa)"), ("dpv_max", "DPV máximo (kPa)"),
    ("viento", "Viento medio (m/s)"), ("rafaga", "Ráfaga máx. (m/s)"),
    ("presion", "Presión media (mmHg)"), ("registros", "Registros"),
]


@router.get("/analisis/excel")
def get_analisis_excel(desde: date | None = Query(None), hasta: date | None = Query(None),
                       agrupar: str = Query("auto", pattern="^(auto|dia|semana|mes)$"),
                       _=Depends(sesion)):
    _exigir_tabla()
    _validar(desde, hasta)
    agr = _agrupar_auto(desde, hasta, agrupar)
    serie = repo.serie(desde, hasta, agr)
    if not serie:
        raise HTTPException(404, "No hay registros de la estación en esas fechas.")
    acum = 0.0
    for p in serie:
        acum += float(p["balance"] or 0)
        p["balance_acum"] = round(acum, 2)

    wb = Workbook()
    ws = wb.active
    ws.title = {"dia": "por dia", "semana": "por semana", "mes": "por mes"}[agr]
    ws.append([e for _c, e in COLUMNAS_RESUMEN])
    for p in serie:
        ws.append([float(p[c]) if isinstance(p.get(c), Decimal) else p.get(c)
                   for c, _e in COLUMNAS_RESUMEN])
    relleno = PatternFill("solid", fgColor=VERDE)
    for celda in ws[1]:
        celda.font = Font(bold=True, color="FFFFFF", size=10)
        celda.fill = relleno
        celda.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
    ws.row_dimensions[1].height = 42
    for i in range(len(COLUMNAS_RESUMEN)):
        ws.column_dimensions[_letra(i)].width = 13
    for fila in ws.iter_rows(min_row=2, max_col=3):
        for celda in fila:
            celda.number_format = "dd/mm/yyyy"
    ws.freeze_panes = "B2"

    nota = wb.create_sheet("notas")
    for linea in [
        "Resumen de la estación meteorológica",
        f"Fechas: {desde or 'desde el inicio'} a {hasta or 'hasta el final'} · agrupado por {agr}",
        "Medias ponderadas por el intervalo de cada registro.",
        "Energía solar en MJ/m² (langleys × 0,04184).",
        "Horas de sol aprox.: tiempo con radiación ≥ 120 W/m² (umbral OMM; la estación mide radiación global).",
        "DPV (déficit de presión de vapor): qué tan seco está el aire. Diurno = radiación > 10 W/m².",
        "ETo: columna ET del archivo, evapotranspiración de referencia que calcula la estación. "
        "Lluvia − ETo es un indicador del clima, no el balance hídrico del cultivo ni del suelo.",
        "Día con lluvia: 1 mm o más.",
    ]:
        nota.append([linea])
    nota.column_dimensions["A"].width = 100

    buf = BytesIO()
    wb.save(buf)
    archivo = _nombre(f"clima_resumen_{agr}", desde, hasta)
    return Response(content=buf.getvalue(), media_type=XLSX,
                    headers={"Content-Disposition": f'attachment; filename="{archivo}"'})
