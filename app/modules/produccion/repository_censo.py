"""
PalmaData · Producción · Censo producción · Repositorio
=======================================================
Mismo patrón de Medidas vegetativas sobre plantacion.censo_produccion: con
erróneos (cat_palma_id contra cat_palma), sin duplicados. Filtros de fecha
del evento, actualización, lote y trabajador.

La base trae todo (parte 1: tabla, trigger y funciones de corrección;
parte 3: vistas y resumen). Aquí solo se pasan filtros y se llaman las
funciones; ninguna regla vive en Python.

Un solo apartado: la revisión y la descarga van en la misma pantalla.
"""
import re

from ...core import db

# Los 11 conteos, en el orden de la tabla. Se usan en la consulta y en la
# corrección de un registro.
CONTEOS = ["abortos", "negro_normal", "pinton", "maduro", "podri_palma",
           "podri_suel", "inf_masculinas", "inf_femeninas", "rac_no_pol",
           "influe_abor", "no_pol_formacion"]


# ============================================================
#  CATÁLOGOS
# ============================================================

def listar_trabajadores() -> list[dict]:
    """Para el filtro: solo los trabajadores que tienen registros."""
    return db.fetch_all("""
        SELECT trabajador_codigo, nombre, registros, desde, hasta
        FROM plantacion.v_censo_prod_trabajadores
        ORDER BY nombre NULLS LAST, trabajador_codigo
    """)


def buscar_trabajadores(busqueda: str | None = None, limite: int = 40) -> list[dict]:
    """
    Para el modal: por nombre (sin tildes: «gomez» encuentra «Gómez») o por
    código. Primero los activos; los retirados también salen, porque un
    registro viejo puede ser de alguien que ya no está.
    """
    texto = (busqueda or "").strip()
    if not texto:
        return []
    # «Pedro Gómez (525)», tal como lo muestra la lista: se busca por el código
    codigo = re.match(r"^.*\((\d+)\)\s*$", texto)
    if codigo:
        texto = codigo.group(1)
    return db.fetch_all("""
        SELECT aux_trabajador_id AS codigo, nombre,
               COALESCE(nombre, 'Sin nombre') || ' (' || aux_trabajador_id || ')' AS etiqueta,
               (COALESCE(estado, 1) <> 0) AS activo
        FROM plantacion.aux_trabajador
        WHERE translate(lower(nombre), 'áéíóúüñ', 'aeiouun')
              LIKE '%%' || translate(lower(%s), 'áéíóúüñ', 'aeiouun') || '%%'
           OR (%s::text ~ '^[0-9]+$' AND aux_trabajador_id::text = %s::text)
        ORDER BY (COALESCE(estado, 1) <> 0) DESC, nombre
        LIMIT %s
    """, (texto, texto, texto, limite))


def buscar_umas(busqueda: str | None = None, limite: int = 200) -> list[dict]:
    """Para el modal: todas las UMA del catálogo, filtrando por lo escrito."""
    if busqueda and busqueda.strip():
        return db.fetch_all("""
            SELECT nut_uma_id, codigo FROM plantacion.nut_uma
            WHERE codigo ILIKE %s ORDER BY codigo LIMIT %s
        """, (f"%{busqueda.strip()}%", limite))
    return db.fetch_all(
        "SELECT nut_uma_id, codigo FROM plantacion.nut_uma ORDER BY codigo LIMIT %s", (limite,))


def listar_lotes(busqueda: str | None = None, limite: int = 500) -> list[dict]:
    if busqueda and busqueda.strip():
        return db.fetch_all("""
            SELECT cat_lote_id, nombre FROM plantacion.cat_lote
            WHERE nombre ILIKE %s ORDER BY nombre LIMIT %s
        """, (f"%{busqueda.strip()}%", limite))
    return db.fetch_all(
        "SELECT cat_lote_id, nombre FROM plantacion.cat_lote ORDER BY nombre LIMIT %s", (limite,))


def fechas_disponibles(limite: int = 90) -> list[dict]:
    return db.fetch_all("""
        SELECT fecha, COUNT(*) AS registros
        FROM plantacion.v_censo_prod_revision WHERE NOT anulado
        GROUP BY fecha ORDER BY fecha DESC LIMIT %s
    """, (limite,))


def fechas_actualizacion(limite: int = 60) -> list[dict]:
    return db.fetch_all("""
        SELECT fecha_actualizacion AS fecha, COUNT(*) AS registros
        FROM plantacion.v_censo_prod_revision
        GROUP BY fecha_actualizacion ORDER BY fecha_actualizacion DESC LIMIT %s
    """, (limite,))


# ============================================================
#  REVISIÓN
# ============================================================

_FILTROS = """
    WHERE (%s::date IS NULL OR v.fecha >= %s::date)
      AND (%s::date IS NULL OR v.fecha <= %s::date)
      AND (%s::date IS NULL OR v.fecha_actualizacion >= %s::date)
      AND (%s::date IS NULL OR v.fecha_actualizacion <= %s::date)
      AND (%s::bigint IS NULL OR v.cat_lote_id = %s::bigint)
      AND (%s::integer IS NULL OR v.trabajador_codigo = %s::integer)
"""

_ORDEN = ["fecha_desde", "fecha_hasta", "actualiza_desde",
          "actualiza_hasta", "cat_lote_id", "trabajador"]


def _params(f: dict) -> list:
    salida: list = []
    for clave in _ORDEN:
        salida.extend([f.get(clave), f.get(clave)])
    return salida


def revision(filtros: dict, ver_anulados: bool = False,
             solo_erroneos: bool = False, limite: int = 1000) -> list[dict]:
    sql = f"""
        SELECT v.censo_produccion_id, v.id_unico, v.fecha, v.hora,
               v.trabajador, v.trabajador_codigo, v.zona, v.uma, v.nut_uma_id,
               v.lote, v.cat_lote_id, v.linea, v.palma, v.cat_palma_id,
               {", ".join("v." + c for c in CONTEOS)},
               v.observaciones, v.erroneo, v.anulado, v.fecha_actualizacion,
               v.corregido_por, v.corregido_at,
               v.anulado_por, v.anulado_en, v.anulado_motivo
        FROM plantacion.v_censo_prod_revision v
    """ + _FILTROS
    params = _params(filtros)
    sql += " AND v.anulado" if ver_anulados else " AND NOT v.anulado"
    if solo_erroneos:
        sql += " AND v.erroneo"
    sql += " ORDER BY v.fecha DESC, v.hora DESC, v.lote, v.linea, v.palma LIMIT %s"
    params.append(limite)
    return db.fetch_all(sql, tuple(params))


def resumen(filtros: dict) -> dict:
    fila = db.fetch_one("""
        SELECT * FROM plantacion.censo_prod_resumen(
            %s::date, %s::date, %s::date, %s::date, %s::bigint, %s::integer)
    """, tuple(filtros.get(k) for k in _ORDEN))
    return dict(fila) if fila else {}


# ============================================================
#  CORRECCIONES · las funciones de la parte 1, tal cual
# ============================================================

def corregir_lote(ids: list[int], cat_lote_id: int, usuario: str) -> int:
    with db.get_cursor() as cur:
        cur.execute("SELECT plantacion.censo_prod_corregir_lote(%s, %s, %s::text) AS n",
                    (ids, cat_lote_id, usuario))
        return (cur.fetchone() or {}).get("n", 0)


def corregir_registro(id_registro: int, usuario: str, campos: dict) -> int:
    """
    Un registro, campo a campo. Lo que llega en None queda igual: la
    función hace COALESCE(p_campo, campo). Se pasa por nombre para no
    depender del orden de los 19 parámetros.
    """
    nombres = ["cat_lote_id", "linea", "palma", "trabajador", "nut_uma_id",
               "observaciones"] + CONTEOS
    tipos = {"cat_lote_id": "bigint", "observaciones": "varchar"}
    argumentos = ", ".join(f"p_{n} => %s::{tipos.get(n, 'integer')}" for n in nombres)
    with db.get_cursor() as cur:
        cur.execute(f"""
            SELECT plantacion.censo_prod_corregir_registro(
                %s, %s::text, {argumentos}) AS n
        """, (id_registro, usuario, *[campos.get(n) for n in nombres]))
        return (cur.fetchone() or {}).get("n", 0)


def anular(ids: list[int], usuario: str, motivo: str | None = None) -> int:
    with db.get_cursor() as cur:
        cur.execute("SELECT plantacion.censo_prod_anular(%s, %s::text, %s::varchar) AS n",
                    (ids, usuario, motivo))
        return (cur.fetchone() or {}).get("n", 0)


def reactivar(ids: list[int], usuario: str) -> int:
    with db.get_cursor() as cur:
        cur.execute("SELECT plantacion.censo_prod_reactivar(%s, %s::text) AS n", (ids, usuario))
        return (cur.fetchone() or {}).get("n", 0)


# ============================================================
#  DESCARGA (Excel)
# ============================================================
# La misma consulta de la pantalla, con los mismos filtros: lo que se ve es
# exactamente lo que baja. Solo cambia el tope, para que quepa el período.

def para_excel(filtros: dict, ver_anulados: bool, solo_erroneos: bool) -> list[dict]:
    return revision(filtros, ver_anulados, solo_erroneos, limite=50000)
