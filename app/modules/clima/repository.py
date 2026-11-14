"""
PalmaData · Clima · Consultas
=============================
Todo sale de plantacion.estacion_meteo. Las medias se ponderan por el
intervalo de cada registro (intervalo_min): si la estación pasa de 1 a 5
minutos, un registro de 5 minutos pesa cinco veces más que uno de 1.

Cálculos que no vienen en el archivo:
  · Energía solar en MJ/m²: langleys × 0,04184 (1 Ly = 41 840 J/m²). Si el
    registro no trae energía, se calcula con la radiación × los segundos
    del intervalo.
  · Horas de sol (aproximadas): minutos con radiación de 120 W/m² o más,
    el umbral de la OMM para «sol directo». La estación mide radiación
    global, no directa, así que es una aproximación.
  · DPV, déficit de presión de vapor (kPa): qué tan seco está el aire.
      es = 0,6108 · e^(17,27·T / (T + 237,3))      (T en °C)
      DPV = es · (1 − HR/100)
    «Diurno» = registros con radiación mayor a 10 W/m².
  · Lluvia − ETo: columna Rain menos columna ET (la evapotranspiración de
    referencia que calcula la estación). Indicador del clima; no es el
    balance hídrico del cultivo ni del suelo.
  · Día con lluvia: 1 mm o más en el día.
"""
from datetime import date

from ...core import db
from .columnas import COLUMNAS, NOMBRES_BD

T = "plantacion.estacion_meteo"
UMBRAL_SOL = 120        # W/m²
UMBRAL_DIA = 10         # W/m², para separar día de noche en el DPV
DIA_LLUVIA = 1.0        # mm


def existe() -> bool:
    fila = db.fetch_one("SELECT to_regclass('plantacion.estacion_meteo') IS NOT NULL AS ok")
    return bool(fila and fila["ok"])


def _filtro_dia(desde: date | None, hasta: date | None) -> tuple[str, list]:
    """
    Para el análisis. La estación pone en cada registro la hora en que
    TERMINA su intervalo: el registro de las 00:00 del día 7 es lo que pasó
    entre las 23:55 y las 00:00 del día 6. Así que cada registro cuenta para
    el día (y la hora) en que empezó su intervalo, como hace WeatherLink en
    sus resúmenes diarios. Sin esto, cada archivo terminaría en un «día»
    falso de un solo registro, sin sol ni lluvia.
    El rango va de las 00:00 de «desde» (sin incluirla) a las 00:00 del día
    siguiente a «hasta» (incluida). El filtro por `fecha` va primero para
    que use el índice.
    """
    partes, params = [], []
    if desde:
        partes.append("fecha >= %s AND (fecha + hora) > %s::date")
        params += [desde, desde]
    if hasta:
        partes.append("fecha <= %s::date + 1 AND (fecha + hora) <= %s::date + 1")
        params += [hasta, hasta]
    return ("WHERE " + " AND ".join(partes)) if partes else "", params


def rango() -> dict:
    return db.fetch_one(f"""
        SELECT COUNT(*)           AS registros,
               -- Días según el inicio del intervalo (ver _filtro_dia)
               MIN(((fecha + hora) - make_interval(mins => COALESCE(intervalo_min, 5)))::date) AS fecha_min,
               MAX(((fecha + hora) - make_interval(mins => COALESCE(intervalo_min, 5)))::date) AS fecha_max,
               MIN(fecha + hora)  AS desde,
               MAX(fecha + hora)  AS hasta,
               MAX(cargado_at)    AS ultima_carga,
               MODE() WITHIN GROUP (ORDER BY intervalo_min) AS intervalo
        FROM {T}
    """) or {}


# ─── Tabla ───────────────────────────────────────────────────────────────────
# Mismo criterio de días que el análisis: la tabla del 1 al 6 de noviembre
# trae del 1 nov 00:05 al 7 nov 00:00, los mismos registros que se analizan.

def contar(desde, hasta) -> int:
    donde, params = _filtro_dia(desde, hasta)
    fila = db.fetch_one(f"SELECT COUNT(*) AS n FROM {T} {donde}", params)
    return int(fila["n"]) if fila else 0


def pagina(desde, hasta, limite: int, desplazamiento: int, ascendente: bool) -> list[dict]:
    donde, params = _filtro_dia(desde, hasta)
    sentido = "ASC" if ascendente else "DESC"
    cols = ", ".join(NOMBRES_BD)
    return db.fetch_all(f"""
        SELECT id, {cols}
        FROM {T} {donde}
        ORDER BY fecha {sentido}, hora {sentido}
        LIMIT %s OFFSET %s
    """, params + [limite, desplazamiento])


def recorrer(desde, hasta, bloque: int = 5000):
    """
    Todas las filas del rango, en orden, de a `bloque`. Para el Excel: un
    año son más de 100 000 registros y traerlos de una vez a memoria pesa
    demasiado. Se avanza por (fecha, hora), que es único.
    """
    donde, params = _filtro_dia(desde, hasta)
    cols = ", ".join(NOMBRES_BD)
    ultimo = None
    while True:
        extra, p = "", list(params)
        if ultimo:
            extra = ("AND " if donde else "WHERE ") + "(fecha, hora) > (%s, %s)"
            p += list(ultimo)
        filas = db.fetch_all(f"""
            SELECT {cols} FROM {T} {donde} {extra}
            ORDER BY fecha, hora LIMIT %s
        """, p + [bloque])
        if not filas:
            return
        yield from filas
        if len(filas) < bloque:
            return
        ultimo = (filas[-1]["fecha"], filas[-1]["hora"])


# ─── Análisis ────────────────────────────────────────────────────────────────

def _base(donde: str) -> str:
    """Los registros del rango con los cálculos derivados ya hechos."""
    return f"""
        SELECT fecha, hora, (fecha + hora) AS fh,
               ((fecha + hora) - make_interval(mins => COALESCE(intervalo_min, 5)))::date AS dia,
               EXTRACT(HOUR FROM (fecha + hora)
                       - make_interval(mins => COALESCE(intervalo_min, 5)))::int AS h_ini,
               COALESCE(intervalo_min, 5)::numeric AS w,
               temp_exterior AS t, temp_max AS tmax, temp_min AS tmin,
               humedad_exterior AS h, punto_rocio AS rocio,
               lluvia, intensidad_lluvia, evapotranspiracion AS et,
               COALESCE(energia_solar * 0.04184,
                        radiacion_solar * COALESCE(intervalo_min, 5) * 60 / 1e6) AS mj,
               radiacion_solar AS rad, radiacion_solar_max AS radmax,
               vel_viento AS v, vel_viento_max AS vmax,
               dir_viento, dir_viento_max, presion, indice_calor, indice_uv_max,
               recepcion_iss,
               CASE WHEN temp_exterior IS NOT NULL AND humedad_exterior IS NOT NULL
                    THEN 0.6108 * exp(17.27 * temp_exterior / (temp_exterior + 237.3))
                         * (1 - humedad_exterior / 100.0) END AS dpv
        FROM {T} {donde}
    """


def _dias(donde: str) -> str:
    """Una fila por día con sumas que se pueden volver a agrupar."""
    return f"""
        SELECT dia AS fecha,
               SUM(t * w)   FILTER (WHERE t IS NOT NULL)  AS st,  SUM(w) FILTER (WHERE t IS NOT NULL)  AS wt,
               SUM(h * w)   FILTER (WHERE h IS NOT NULL)  AS sh,  SUM(w) FILTER (WHERE h IS NOT NULL)  AS wh,
               SUM(v * w)   FILTER (WHERE v IS NOT NULL)  AS sv,  SUM(w) FILTER (WHERE v IS NOT NULL)  AS wv,
               SUM(presion * w) FILTER (WHERE presion IS NOT NULL) AS sp,
               SUM(w)           FILTER (WHERE presion IS NOT NULL) AS wp,
               SUM(dpv * w) FILTER (WHERE dpv IS NOT NULL AND rad > {UMBRAL_DIA}) AS sd,
               SUM(w)       FILTER (WHERE dpv IS NOT NULL AND rad > {UMBRAL_DIA}) AS wd,
               MAX(tmax) AS tmax, MIN(tmin) AS tmin,
               MAX(h)    AS hmax, MIN(h)    AS hmin,
               MAX(dpv)  AS dpv_max,
               COALESCE(SUM(lluvia), 0)          AS lluvia,
               MAX(intensidad_lluvia)            AS int_max,
               COALESCE(SUM(et), 0)              AS et,
               SUM(mj)                           AS mj,
               COALESCE(SUM(w) FILTER (WHERE rad >= {UMBRAL_SOL}), 0) / 60.0 AS horas_sol,
               MAX(radmax)                       AS rad_max,
               MAX(vmax)                         AS rafaga,
               COUNT(*)                          AS registros,
               SUM(w)                            AS minutos
        FROM ({_base(donde)}) b
        GROUP BY dia
    """


def _agrupacion(agrupar: str) -> str:
    return {"semana": "date_trunc('week', fecha)::date",
            "mes":    "date_trunc('month', fecha)::date"}.get(agrupar, "fecha")


def serie(desde, hasta, agrupar: str) -> list[dict]:
    donde, params = _filtro_dia(desde, hasta)
    p = _agrupacion(agrupar)
    return db.fetch_all(f"""
        SELECT {p}                         AS periodo,
               MIN(fecha)                  AS desde,
               MAX(fecha)                  AS hasta,
               COUNT(*)                    AS dias,
               ROUND(SUM(st) / NULLIF(SUM(wt), 0), 2)      AS temp_media,
               MAX(tmax)                                   AS temp_max,
               MIN(tmin)                                   AS temp_min,
               ROUND(AVG(tmax), 2)                         AS temp_max_media,
               ROUND(AVG(tmin), 2)                         AS temp_min_media,
               ROUND(SUM(sh) / NULLIF(SUM(wh), 0), 1)      AS hum_media,
               MAX(hmax)                                   AS hum_max,
               MIN(hmin)                                   AS hum_min,
               ROUND(SUM(lluvia), 2)                       AS lluvia,
               COUNT(*) FILTER (WHERE lluvia >= {DIA_LLUVIA}) AS dias_lluvia,
               MAX(lluvia)                                 AS lluvia_max_dia,
               MAX(int_max)                                AS int_max,
               ROUND(SUM(et), 2)                           AS et,
               ROUND(SUM(lluvia) - SUM(et), 2)             AS balance,
               ROUND(SUM(mj), 2)                           AS energia,
               ROUND(SUM(mj) / NULLIF(COUNT(*), 0), 2)     AS energia_dia,
               ROUND(SUM(horas_sol), 1)                    AS horas_sol,
               ROUND(SUM(horas_sol) / NULLIF(COUNT(*), 0), 1) AS horas_sol_dia,
               MAX(rad_max)                                AS rad_max,
               ROUND(SUM(sd) / NULLIF(SUM(wd), 0), 2)      AS dpv_dia,
               ROUND(MAX(dpv_max), 2)                      AS dpv_max,
               ROUND(SUM(sv) / NULLIF(SUM(wv), 0), 2)      AS viento,
               MAX(rafaga)                                 AS rafaga,
               ROUND(SUM(sp) / NULLIF(SUM(wp), 0), 1)      AS presion,
               SUM(registros)                              AS registros,
               SUM(minutos)                                AS minutos
        FROM ({_dias(donde)}) d
        GROUP BY 1
        ORDER BY 1
    """, params)


def totales(desde, hasta) -> dict:
    """Las tarjetas: el rango completo como un solo período."""
    donde, params = _filtro_dia(desde, hasta)
    fila = db.fetch_one(f"""
        SELECT COUNT(*)                                     AS dias,
               ROUND(SUM(st) / NULLIF(SUM(wt), 0), 2)       AS temp_media,
               ROUND(AVG(tmax), 2)                          AS temp_max_media,
               ROUND(AVG(tmin), 2)                          AS temp_min_media,
               ROUND(SUM(sh) / NULLIF(SUM(wh), 0), 1)       AS hum_media,
               ROUND(SUM(lluvia), 2)                        AS lluvia,
               COUNT(*) FILTER (WHERE lluvia >= {DIA_LLUVIA}) AS dias_lluvia,
               ROUND(SUM(et), 2)                            AS et,
               ROUND(SUM(et) / NULLIF(COUNT(*), 0), 2)      AS et_dia,
               ROUND(SUM(lluvia) - SUM(et), 2)              AS balance,
               ROUND(SUM(mj) / NULLIF(COUNT(*), 0), 2)      AS energia_dia,
               ROUND(SUM(horas_sol) / NULLIF(COUNT(*), 0), 1) AS horas_sol_dia,
               ROUND(SUM(sd) / NULLIF(SUM(wd), 0), 2)       AS dpv_dia,
               ROUND(SUM(sv) / NULLIF(SUM(wv), 0), 2)       AS viento,
               ROUND(SUM(sp) / NULLIF(SUM(wp), 0), 1)       AS presion,
               SUM(registros)                               AS registros
        FROM ({_dias(donde)}) d
    """, params)
    return fila or {}


def extremos(desde, hasta) -> dict:
    """Cuándo pasó lo más alto y lo más bajo."""
    donde, params = _filtro_dia(desde, hasta)
    base = _base(donde)

    def uno(columna: str, orden: str, extra: str = "") -> dict | None:
        return db.fetch_one(f"""
            SELECT fecha, hora, {columna} AS valor {extra}
            FROM ({base}) b
            WHERE {columna} IS NOT NULL
            ORDER BY {columna} {orden}, fh
            LIMIT 1
        """, params)

    dia_lluvia = db.fetch_one(f"""
        SELECT fecha, lluvia AS valor FROM ({_dias(donde)}) d
        WHERE lluvia > 0 ORDER BY lluvia DESC, fecha LIMIT 1
    """, params)
    return {
        "temp_max":   uno("tmax", "DESC"),
        "temp_min":   uno("tmin", "ASC"),
        "hum_min":    uno("h", "ASC"),
        "rafaga":     uno("vmax", "DESC", ", dir_viento_max AS dir"),
        "intensidad": uno("intensidad_lluvia", "DESC"),
        "dpv_max":    uno("ROUND(dpv, 2)", "DESC"),
        "indice_calor": uno("indice_calor", "DESC"),
        "uv_max":     uno("indice_uv_max", "DESC"),
        "dia_lluvia": dia_lluvia,
    }


def horario(desde, hasta) -> list[dict]:
    """El día promedio: cada variable por hora del día."""
    donde, params = _filtro_dia(desde, hasta)
    return db.fetch_all(f"""
        WITH b AS ({_base(donde)}),
             n AS (SELECT COUNT(DISTINCT dia) AS dias FROM b)
        SELECT h_ini                                                AS hora,
               ROUND(SUM(t * w) FILTER (WHERE t IS NOT NULL)
                     / NULLIF(SUM(w) FILTER (WHERE t IS NOT NULL), 0), 2)   AS temp,
               ROUND(SUM(h * w) FILTER (WHERE h IS NOT NULL)
                     / NULLIF(SUM(w) FILTER (WHERE h IS NOT NULL), 0), 1)   AS hum,
               ROUND(SUM(rad * w) FILTER (WHERE rad IS NOT NULL)
                     / NULLIF(SUM(w) FILTER (WHERE rad IS NOT NULL), 0), 0) AS rad,
               ROUND(SUM(dpv * w) FILTER (WHERE dpv IS NOT NULL)
                     / NULLIF(SUM(w) FILTER (WHERE dpv IS NOT NULL), 0), 2) AS dpv,
               ROUND(SUM(v * w) FILTER (WHERE v IS NOT NULL)
                     / NULLIF(SUM(w) FILTER (WHERE v IS NOT NULL), 0), 2)   AS viento,
               ROUND(COALESCE(SUM(lluvia), 0), 2)                   AS lluvia,
               ROUND(100.0 * COUNT(DISTINCT dia) FILTER (WHERE lluvia > 0)
                     / NULLIF(MAX(n.dias), 0), 1)                   AS pct_dias_lluvia
        FROM b CROSS JOIN n
        GROUP BY 1
        ORDER BY 1
    """, params)


# Rangos de velocidad de la rosa de vientos (m/s)
CLASES_VIENTO = [(0, 0.5), (0.5, 1.5), (1.5, 3), (3, 5), (5, None)]


def rosa(desde, hasta) -> dict:
    """
    Minutos por dirección y rango de velocidad. Dos rosas: la del viento
    promedio de cada intervalo y la de la ráfaga máxima, que con vientos
    flojos suele mostrar mejor de dónde sopla.
    """
    donde, params = _filtro_dia(desde, hasta)
    base = _base(donde)
    casos = ", ".join(
        f"SUM(w) FILTER (WHERE vel >= {a}" + (f" AND vel < {b})" if b is not None else ")")
        + f" AS c{i}"
        for i, (a, b) in enumerate(CLASES_VIENTO))

    def una(dir_col: str, vel_col: str) -> dict:
        filas = db.fetch_all(f"""
            SELECT dir, {casos}, SUM(w) AS total
            FROM (SELECT {dir_col} AS dir, {vel_col} AS vel, w FROM ({base}) b
                  WHERE {dir_col} IS NOT NULL AND {vel_col} IS NOT NULL) x
            GROUP BY dir
        """, params)
        tot = db.fetch_one(f"""
            SELECT SUM(w) AS total,
                   SUM(w) FILTER (WHERE {dir_col} IS NULL OR COALESCE({vel_col}, 0) = 0) AS calma
            FROM ({base}) b
        """, params) or {}
        return {"direcciones": filas, "total_min": tot.get("total"), "calma_min": tot.get("calma")}

    return {"clases": [{"desde": a, "hasta": b} for a, b in CLASES_VIENTO],
            "viento": una("dir_viento", "v"),
            "rafaga": una("dir_viento_max", "vmax")}


def calidad(desde, hasta) -> dict:
    """
    ¿Faltan datos? Compara los minutos cubiertos con los que hay entre la
    primera y la última lectura, y lista los huecos más largos.
    """
    donde, params = _filtro_dia(desde, hasta)
    base = _base(donde)
    resumen = db.fetch_one(f"""
        SELECT COUNT(*) AS registros, SUM(w) AS minutos,
               MIN(fh) AS desde, MAX(fh) AS hasta,
               EXTRACT(EPOCH FROM MAX(fh) - MIN(fh)) / 60 + MIN(w) AS minutos_rango,
               ROUND(AVG(recepcion_iss), 1) AS recepcion,
               COUNT(*) FILTER (WHERE recepcion_iss < 80) AS recepcion_baja,
               COUNT(*) FILTER (WHERE t IS NULL) AS sin_temp
        FROM ({base}) b
    """, params) or {}
    huecos = db.fetch_all(f"""
        WITH x AS (
            SELECT fh, w, LAG(fh) OVER (ORDER BY fh) AS antes
            FROM ({base}) b
        )
        SELECT antes AS desde, fh AS hasta,
               ROUND(EXTRACT(EPOCH FROM fh - antes) / 60 - w) AS minutos
        FROM x
        WHERE antes IS NOT NULL AND EXTRACT(EPOCH FROM fh - antes) / 60 - w >= 15
        ORDER BY minutos DESC
        LIMIT 200
    """, params)
    return {"resumen": resumen, "huecos": huecos}
