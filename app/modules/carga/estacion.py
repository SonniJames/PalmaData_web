"""
PalmaData · Cargar datos · Archivo de la estación meteorológica
===============================================================
Lee el .txt que exporta WeatherLink (estación Davis) y lo guarda en
plantacion.estacion_meteo.

Cómo viene el archivo:
  · separado por tabulaciones;
  · dos filas de encabezado en inglés que se leen juntas, columna por
    columna: «Temp» arriba y «Out» abajo es «Temp Out»;
  · fecha dd/mm/aa y hora de 12 horas con «a» o «p» («11:55 a»);
  · «---» donde la estación no tiene dato (sin viento no hay dirección).

Duplicados: la tabla tiene una restricción única por fecha y hora, y aquí
se inserta con ON CONFLICT DO NOTHING. Cargar el mismo archivo dos veces,
o dos archivos que se traslapan, no repite nada: entra solo lo nuevo.
"""
import re
from datetime import date, time
from decimal import Decimal, InvalidOperation

from psycopg2.extras import execute_values

from ...core import db
from ..clima.columnas import COLUMNAS, POR_ARCHIVO

TABLA = "estacion_meteo"
RESTRICCION = "estacion_meteo_fecha_hora_uk"
LOTE = 1000

# Lo que WeatherLink escribe cuando no hay dato
_VACIOS = {"", "-", "--", "---", "----", "-----", "------", "n/a", "na"}

_DIRECCIONES = {"N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE",
                "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"}

_HORA = re.compile(r"^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([ap])?\.?\s*m?\.?$", re.I)
_FECHA = re.compile(r"^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$")
_COMA_DECIMAL = re.compile(r"^-?\d+,\d+$")


class ArchivoInvalido(Exception):
    """El archivo no tiene la forma de un export de la estación."""


# ─── Lectura ─────────────────────────────────────────────────────────────────

def _texto(contenido: bytes) -> str:
    # WeatherLink corre en Windows: si no es UTF-8, es cp1252
    for codificacion in ("utf-8-sig", "cp1252", "latin-1"):
        try:
            return contenido.decode(codificacion)
        except UnicodeDecodeError:
            continue
    return contenido.decode("latin-1", errors="replace")


def _normal(t: str) -> str:
    return " ".join(str(t or "").split()).lower()


def _encabezados(lineas: list[str]) -> tuple[list[str], int]:
    """
    Devuelve los encabezados y en qué línea empiezan los datos.

    Lo normal son dos filas («Temp» / «Out»). Si alguien abrió el archivo
    en Excel y lo guardó con una sola fila de títulos («Temp Out»), también
    se acepta.
    """
    if len(lineas) < 2:
        raise ArchivoInvalido("El archivo no tiene encabezados ni datos.")
    primera = lineas[0].split("\t")
    if _normal(primera[0]) == "date":
        return [_normal(x) for x in primera], 1

    a, b = primera, lineas[1].split("\t")
    n = max(len(a), len(b))
    a += [""] * (n - len(a))
    b += [""] * (n - len(b))
    return [_normal(f"{x} {y}") for x, y in zip(a, b)], 2


def _orden_fecha(filas: list[list[str]], i_fecha: int) -> str:
    """
    'dmy' o 'mdy'. La estación de hoy exporta día/mes/año, pero si alguien
    cambia la configuración regional de Windows, WeatherLink pasa a
    mes/día/año sin avisar. Un número mayor que 12 en la primera posición
    solo puede ser día; en la segunda, solo puede ser día también.
    """
    for f in filas:
        m = _FECHA.match(f[i_fecha].strip()) if i_fecha < len(f) else None
        if not m:
            continue
        if int(m.group(1)) > 12:
            return "dmy"
        if int(m.group(2)) > 12:
            return "mdy"
    return "dmy"


def _fecha(texto: str, orden: str) -> date | None:
    m = _FECHA.match(texto.strip())
    if not m:
        return None
    a, b, anio = int(m.group(1)), int(m.group(2)), int(m.group(3))
    if anio < 100:
        anio += 2000
    dia, mes = (a, b) if orden == "dmy" else (b, a)
    try:
        return date(anio, mes, dia)
    except ValueError:
        return None


def _hora(texto: str) -> time | None:
    m = _HORA.match(texto.strip())
    if not m:
        return None
    h, mi, s = int(m.group(1)), int(m.group(2)), int(m.group(3) or 0)
    ap = (m.group(4) or "").lower()
    if ap:                       # 12 horas: 12:00 a es medianoche, 12:00 p mediodía
        if not 1 <= h <= 12:
            return None
        h = h % 12 + (12 if ap == "p" else 0)
    try:
        return time(h, mi, s)
    except ValueError:
        return None


def _valor(texto: str, tipo: str):
    """Convierte una celda. Devuelve (valor, ok); ok=False si no se entendió."""
    t = str(texto or "").strip()
    if t.lower() in _VACIOS:
        return None, True
    if tipo == "texto":
        t = t.upper()
        return (t, True) if t in _DIRECCIONES else (None, False)
    if _COMA_DECIMAL.match(t):
        t = t.replace(",", ".")
    try:
        d = Decimal(t)
    except InvalidOperation:
        return None, False
    if not d.is_finite():
        return None, False
    if tipo == "entero":
        return int(d), True
    return d, True


def leer(contenido: bytes) -> dict:
    """
    Lee el archivo sin tocar la base. Devuelve las filas listas para
    insertar y todo lo que hay que contarle al usuario.
    """
    lineas = [l for l in _texto(contenido).splitlines()]
    if not lineas or "\t" not in lineas[0] + (lineas[1] if len(lineas) > 1 else ""):
        raise ArchivoInvalido(
            "No parece un archivo de la estación: debe venir separado por "
            "tabulaciones, tal como lo exporta WeatherLink.")

    encabezados, inicio = _encabezados(lineas)
    if "date" not in encabezados or "time" not in encabezados:
        raise ArchivoInvalido(
            "No encontré las columnas Date y Time. ¿Es el archivo que se "
            "exporta de WeatherLink, sin modificar?")

    # Qué columna del archivo va a qué columna de la tabla
    posiciones: list[tuple[int, dict]] = []
    ignoradas: list[str] = []
    for i, enc in enumerate(encabezados):
        if not enc:
            continue
        col = POR_ARCHIVO.get(enc)
        if col:
            posiciones.append((i, col))
        else:
            ignoradas.append(enc)
    presentes = {c["bd"] for _i, c in posiciones}
    faltantes = [c["etiqueta"] for c in COLUMNAS if c["bd"] not in presentes]

    i_fecha = encabezados.index("date")
    i_hora = encabezados.index("time")
    crudas = [l.split("\t") for l in lineas[inicio:] if l.strip()]
    orden = _orden_fecha(crudas, i_fecha)

    filas: dict[tuple, list] = {}
    descartadas = 0
    repetidas_archivo = 0
    celdas_raras = 0
    ejemplos: list[str] = []

    for n, celdas in enumerate(crudas, start=inicio + 1):
        f = _fecha(celdas[i_fecha], orden) if i_fecha < len(celdas) else None
        h = _hora(celdas[i_hora]) if i_hora < len(celdas) else None
        if f is None or h is None:
            descartadas += 1
            if len(ejemplos) < 5:
                ejemplos.append(f"Línea {n}: fecha u hora que no se entiende "
                                f"(«{' '.join(celdas[:2])}»).")
            continue

        registro = []
        for i, col in posiciones:
            if col["bd"] == "fecha":
                registro.append(f)
            elif col["bd"] == "hora":
                registro.append(h)
            else:
                v, ok = _valor(celdas[i] if i < len(celdas) else "", col["tipo"])
                if not ok:
                    celdas_raras += 1
                    if len(ejemplos) < 5:
                        ejemplos.append(f"Línea {n}, {col['etiqueta']}: «{celdas[i]}» "
                                        f"no es un valor válido; quedó vacío.")
                registro.append(v)

        clave = (f, h)
        if clave in filas:
            repetidas_archivo += 1
            continue
        filas[clave] = registro

    claves = sorted(filas)
    return {
        "columnas": [c["bd"] for _i, c in posiciones],
        "filas": [filas[k] for k in claves],
        "leidas": len(crudas),
        "descartadas": descartadas,
        "repetidas_archivo": repetidas_archivo,
        "celdas_raras": celdas_raras,
        "ejemplos": ejemplos,
        "ignoradas": ignoradas,
        "faltantes": faltantes,
        "orden_fecha": orden,
        "desde": f"{claves[0][0].isoformat()} {claves[0][1].strftime('%H:%M')}" if claves else None,
        "hasta": f"{claves[-1][0].isoformat()} {claves[-1][1].strftime('%H:%M')}" if claves else None,
    }


# ─── Escritura ───────────────────────────────────────────────────────────────

def tabla_existe() -> bool:
    fila = db.fetch_one("SELECT to_regclass('plantacion.estacion_meteo') IS NOT NULL AS ok")
    return bool(fila and fila["ok"])


def insertar(columnas: list[str], filas: list[list], archivo: str, usuario: str) -> int:
    """Inserta y devuelve cuántas filas entraron de verdad (las nuevas)."""
    if not filas:
        return 0
    destino = ", ".join(f'"{c}"' for c in columnas + ["archivo", "cargado_por"])
    sql = (f"INSERT INTO plantacion.{TABLA} ({destino}) VALUES %s "
           f"ON CONFLICT ON CONSTRAINT {RESTRICCION} DO NOTHING RETURNING 1")
    extra = [archivo[:200], usuario]
    nuevas = 0
    with db.get_cursor() as cur:
        for inicio in range(0, len(filas), LOTE):
            bloque = [f + extra for f in filas[inicio:inicio + LOTE]]
            nuevas += len(execute_values(cur, sql, bloque, fetch=True))
    return nuevas


def resumen() -> dict:
    """Qué hay cargado: total, primera y última lectura, y por mes."""
    total = db.fetch_one(f"""
        SELECT COUNT(*) AS registros,
               MIN(fecha + hora) AS desde,
               MAX(fecha + hora) AS hasta,
               MAX(cargado_at)   AS ultima_carga
        FROM plantacion.{TABLA}
    """) or {}
    meses = db.fetch_all(f"""
        SELECT to_char(date_trunc('month', fecha), 'YYYY-MM') AS mes,
               COUNT(*)                                       AS registros,
               COUNT(DISTINCT fecha)                          AS dias,
               MIN(fecha + hora)                              AS desde,
               MAX(fecha + hora)                              AS hasta,
               -- Días entre el primero y el último con datos en el mes
               (MAX(fecha) - MIN(fecha) + 1)                  AS dias_mes,
               ROUND(100.0 * SUM(COALESCE(intervalo_min, 5))
                     / NULLIF(EXTRACT(EPOCH FROM (MAX(fecha + hora) - MIN(fecha + hora))) / 60
                              + COALESCE(MIN(intervalo_min), 5), 0), 1) AS cobertura
        FROM plantacion.{TABLA}
        GROUP BY 1
        ORDER BY 1 DESC
        LIMIT 24
    """)
    return {"total": total, "meses": meses}


def cargas_recientes(limite: int = 20) -> list[dict]:
    return db.fetch_all("""
        SELECT id, archivo, filas_leidas, filas_nuevas, filas_repetidas,
               resultado, detalle, cargado_por, cargado_at
        FROM plantacion.carga_archivos
        WHERE tabla = %s
        ORDER BY cargado_at DESC LIMIT %s
    """, (TABLA, limite))
