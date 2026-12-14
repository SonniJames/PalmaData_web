"""
PalmaData · Producción · Censo producción · Endpoints
=====================================================
Rutas bajo /api/produccion/censo-prod. Todas exigen sesión.

Un solo apartado: la revisión y la descarga van en la misma pantalla, y el
Excel baja exactamente la tabla que se ve, con los mismos filtros.

Campos opcionales: el módulo sirve a las tres plantaciones y no todas
registran lo mismo. Cuáles se ven lo decide la pantalla (al instante, sin
volver a consultar); el Excel lo arma el servidor con la lista que le manda
la pantalla en `campos`, validada contra OPCIONALES. Los fijos salen
siempre, así que el Excel baja aunque no se marque ningún opcional.
"""
from datetime import date

from fastapi import APIRouter, Body, Depends, HTTPException, Query
from fastapi.responses import Response

from . import repository_censo as repo
from .router import XLSX, _excel, _exigir_fecha, _fila, _ids, _limpiar, _nombre, _quien, sesion

router_censo = APIRouter(prefix="/censo-prod", tags=["produccion-censo"])

# La tabla de la pantalla y la del Excel, en el orden que pediste.
# (clave en la vista, encabezado, ¿opcional?)
COLUMNAS = [
    ("fecha", "Fecha", False),
    ("hora", "Hora", False),
    ("trabajador", "Trabajador", False),
    ("zona", "Zona", False),
    ("uma", "Uma", True),
    ("lote", "Lote", False),
    ("linea", "Linea", False),
    ("palma", "Palma", False),
    ("abortos", "Abortos", True),
    ("negro_normal", "Negro Normal", False),
    ("pinton", "Pinton", False),
    ("maduro", "Maduro", False),
    ("podri_palma", "Podridos en Palma", False),
    ("podri_suel", "Podridos en Suelo", False),
    ("inf_masculinas", "Infl. Masculinas", False),
    ("inf_femeninas", "Infl. Femeninas", False),
    ("rac_no_pol", "Racimos no polinizados", True),
    ("influe_abor", "Infl. abortada", True),
    ("no_pol_formacion", "No polinizados con formación", True),
]
OPCIONALES = {c for c, _e, opcional in COLUMNAS if opcional}

# Lo que se puede corregir en un registro. Los conteos no admiten negativos
# (lo valida también la función de la base).
CONTEOS = set(repo.CONTEOS)


def _filtros(fecha_desde=None, fecha_hasta=None, actualiza_desde=None,
             actualiza_hasta=None, cat_lote_id=None, trabajador=None) -> dict:
    return {"fecha_desde": fecha_desde, "fecha_hasta": fecha_hasta,
            "actualiza_desde": actualiza_desde, "actualiza_hasta": actualiza_hasta,
            "cat_lote_id": cat_lote_id, "trabajador": trabajador}


def _campos(texto: str | None) -> list[str]:
    """
    `campos=uma,abortos` -> ['uma', 'abortos']. Vacío = ningún opcional.
    Un nombre que no esté en la lista de opcionales se rechaza: la consulta
    no se arma con lo que mande el navegador, solo con lo que ya conocemos.
    """
    pedidos = [c.strip() for c in (texto or "").split(",") if c.strip()]
    raros = [c for c in pedidos if c not in OPCIONALES]
    if raros:
        raise HTTPException(400, f"Campo opcional desconocido: {', '.join(raros)}.")
    return pedidos


def _columnas_excel(opcionales: list[str]) -> list[tuple]:
    return [(c, e) for c, e, opcional in COLUMNAS if not opcional or c in opcionales]


# ============================================================
#  CATÁLOGOS
# ============================================================

@router_censo.get("/catalogos")
def get_catalogos(_=Depends(sesion)):
    return {"ok": True,
            "columnas": [{"clave": c, "etiqueta": e, "opcional": o} for c, e, o in COLUMNAS],
            "trabajadores": [_fila(x) for x in repo.listar_trabajadores()],
            "fechas": [_fila(x) for x in repo.fechas_disponibles()],
            "actualizaciones": [_fila(x) for x in repo.fechas_actualizacion()]}


@router_censo.get("/lotes")
def get_lotes(q: str | None = Query(None), limite: int = Query(500, ge=1, le=2000),
              _=Depends(sesion)):
    return {"ok": True, "lotes": repo.listar_lotes(q, limite)}


@router_censo.get("/umas")
def get_umas(q: str | None = Query(None), limite: int = Query(200, ge=1, le=2000),
             _=Depends(sesion)):
    """Todas las UMA del catálogo, para el buscador del modal."""
    return {"ok": True, "umas": repo.buscar_umas(q, limite)}


@router_censo.get("/trabajadores")
def get_trabajadores(q: str | None = Query(None), limite: int = Query(40, ge=1, le=200),
                     _=Depends(sesion)):
    """Por nombre o código, para el buscador del modal."""
    return {"ok": True, "trabajadores": repo.buscar_trabajadores(q, limite)}


# ============================================================
#  REVISIÓN
# ============================================================

@router_censo.get("/revision")
def get_revision(fecha_desde: date | None = Query(None),
                 fecha_hasta: date | None = Query(None),
                 actualiza_desde: date | None = Query(None),
                 actualiza_hasta: date | None = Query(None),
                 cat_lote_id: int | None = Query(None),
                 trabajador: int | None = Query(None),
                 ver_anulados: bool = Query(False),
                 solo_erroneos: bool = Query(False),
                 limite: int = Query(1000, ge=1, le=5000),
                 _=Depends(sesion)):
    f = _filtros(fecha_desde, fecha_hasta, actualiza_desde, actualiza_hasta,
                 cat_lote_id, trabajador)
    _exigir_fecha(f)
    filas = repo.revision(f, ver_anulados, solo_erroneos, limite)
    return {"ok": True, "filtros": {k: _limpiar(v) for k, v in f.items()},
            "ver_anulados": ver_anulados, "solo_erroneos": solo_erroneos,
            "total": len(filas), "limite": limite, "truncado": len(filas) >= limite,
            "resumen": _fila(repo.resumen(f)),
            "registros": [_fila(x) for x in filas]}


# ============================================================
#  CORRECCIONES
# ============================================================

@router_censo.post("/corregir-lote")
def post_corregir_lote(datos: dict = Body(...), usuario=Depends(sesion)):
    ids = _ids(datos)
    lote = datos.get("cat_lote_id")
    if not lote:
        raise HTTPException(400, "Falta el lote.")
    try:
        n = repo.corregir_lote(ids, int(lote), _quien(usuario))
    except Exception as e:
        raise HTTPException(400, str(e).split("\n")[0])
    return {"ok": True, "corregidos": n}


@router_censo.post("/corregir")
def post_corregir(datos: dict = Body(...), usuario=Depends(sesion)):
    """
    Un registro: lote, línea, palma, trabajador, UMA, observaciones y los
    11 conteos. Lo que no se envía queda igual.
    """
    id_registro = datos.get("id")
    if not id_registro:
        raise HTTPException(400, "Falta el registro a corregir.")

    def entero(clave):
        v = datos.get(clave)
        if v in (None, ""):
            return None
        try:
            n = int(v)
        except (TypeError, ValueError):
            raise HTTPException(400, f"«{clave}» debe ser un número entero.")
        if n < 0:
            raise HTTPException(400, f"«{clave}» no puede ser negativo.")
        return n

    campos = {c: entero(c) for c in ["cat_lote_id", "linea", "palma", "trabajador",
                                      "nut_uma_id", *repo.CONTEOS]}
    obs = datos.get("observaciones")
    if obs is not None:
        obs = str(obs).strip()
        if len(obs) > 255:
            raise HTTPException(400, "Las observaciones admiten máximo 255 caracteres.")
        campos["observaciones"] = obs or None
    if all(v is None for v in campos.values()):
        raise HTTPException(400, "No se envió ningún cambio.")
    try:
        n = repo.corregir_registro(int(id_registro), _quien(usuario), campos)
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(400, str(e).split("\n")[0])
    return {"ok": True, "corregidos": n}


@router_censo.post("/anular")
def post_anular(datos: dict = Body(...), usuario=Depends(sesion)):
    ids = _ids(datos)
    try:
        n = repo.anular(ids, _quien(usuario), datos.get("motivo"))
    except Exception as e:
        raise HTTPException(400, str(e).split("\n")[0])
    return {"ok": True, "anulados": n}


@router_censo.post("/reactivar")
def post_reactivar(datos: dict = Body(...), usuario=Depends(sesion)):
    ids = _ids(datos)
    try:
        n = repo.reactivar(ids, _quien(usuario))
    except Exception as e:
        raise HTTPException(400, str(e).split("\n")[0])
    return {"ok": True, "reactivados": n}


# ============================================================
#  DESCARGA · la misma tabla que se ve en pantalla
# ============================================================

@router_censo.get("/excel")
def get_excel(fecha_desde: date | None = Query(None),
              fecha_hasta: date | None = Query(None),
              actualiza_desde: date | None = Query(None),
              actualiza_hasta: date | None = Query(None),
              cat_lote_id: int | None = Query(None),
              trabajador: int | None = Query(None),
              ver_anulados: bool = Query(False),
              solo_erroneos: bool = Query(False),
              campos: str | None = Query(None, description="Opcionales separados por coma"),
              _=Depends(sesion)):
    opcionales = _campos(campos)
    f = _filtros(fecha_desde, fecha_hasta, actualiza_desde, actualiza_hasta,
                 cat_lote_id, trabajador)
    _exigir_fecha(f)
    filas = repo.para_excel(f, ver_anulados, solo_erroneos)
    if not filas:
        raise HTTPException(404, "No hay registros para esos filtros.")

    columnas = _columnas_excel(opcionales)
    etiquetas = {c: e for c, e, _o in COLUMNAS}
    r = repo.resumen(f)
    nota = ("Censo producción\n"
            f"Fecha del evento: {fecha_desde or 'sin límite'} a {fecha_hasta or 'sin límite'}\n"
            f"Fecha de actualización: {actualiza_desde or 'sin límite'} a {actualiza_hasta or 'sin límite'}\n"
            f"Registros: {len(filas)} · palmas inexistentes: {r.get('erroneos')} · anulados: {r.get('anulados')}\n"
            "Campos opcionales incluidos: "
            + (", ".join(etiquetas[c] for c, _e, o in COLUMNAS if o and c in opcionales) or "ninguno")
            + "\n"
            + ("Solo registros anulados.\n" if ver_anulados else "")
            + ("Solo registros con palma inexistente.\n" if solo_erroneos else "")
            + "Es la misma tabla que se ve en pantalla, con los mismos filtros.")
    contenido = _excel("censo_produccion", columnas, filas, nota)
    # Nombre distinto al de los archivos de la app (censo_produccion_AAAAMMDD_N)
    # para que nadie lo confunda en Cargar datos: allí se rechazaría igual,
    # porque no trae la columna `id`.
    archivo = _nombre("censo_produccion_revision",
                      fecha_desde or actualiza_desde, fecha_hasta or actualiza_hasta)
    return Response(content=contenido, media_type=XLSX,
                    headers={"Content-Disposition": f'attachment; filename="{archivo}"'})
