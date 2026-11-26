"""
PalmaData · Clima · Columnas de la estación meteorológica
=========================================================
Una sola lista para todo: la carga del archivo (Cargar datos), la tabla
del módulo Clima y el Excel la leen de aquí. Así el nombre en español, la
unidad y el encabezado original de WeatherLink nunca se desalinean.

Cada columna:
    bd        nombre de la columna en plantacion.estacion_meteo
    archivo   encabezado de WeatherLink, ya unidas sus dos filas, en
              minúscula y con un solo espacio («Temp» + «Out» -> «temp out»)
    etiqueta  nombre para la pantalla y el Excel
    unidad    unidad con la configuración actual de WeatherLink
    tipo      fecha | hora | num | entero | texto
"""

COLUMNAS: list[dict] = [
    {"bd": "fecha",                       "archivo": "date",           "etiqueta": "Fecha",                         "unidad": "",       "tipo": "fecha"},
    {"bd": "hora",                        "archivo": "time",           "etiqueta": "Hora",                          "unidad": "",       "tipo": "hora"},
    {"bd": "temp_exterior",               "archivo": "temp out",       "etiqueta": "Temp. exterior",                "unidad": "°C",     "tipo": "num"},
    {"bd": "temp_max",                    "archivo": "hi temp",        "etiqueta": "Temp. máxima",                  "unidad": "°C",     "tipo": "num"},
    {"bd": "temp_min",                    "archivo": "low temp",       "etiqueta": "Temp. mínima",                  "unidad": "°C",     "tipo": "num"},
    {"bd": "humedad_exterior",            "archivo": "out hum",        "etiqueta": "Humedad exterior",              "unidad": "%",      "tipo": "num"},
    {"bd": "punto_rocio",                 "archivo": "dew pt.",        "etiqueta": "Punto de rocío",                "unidad": "°C",     "tipo": "num"},
    {"bd": "vel_viento",                  "archivo": "wind speed",     "etiqueta": "Vel. viento",                   "unidad": "m/s",    "tipo": "num"},
    {"bd": "dir_viento",                  "archivo": "wind dir",       "etiqueta": "Dir. viento",                   "unidad": "",       "tipo": "texto"},
    {"bd": "recorrido_viento",            "archivo": "wind run",       "etiqueta": "Recorrido del viento",          "unidad": "km",     "tipo": "num"},
    {"bd": "vel_viento_max",              "archivo": "hi speed",       "etiqueta": "Ráfaga máxima",                 "unidad": "m/s",    "tipo": "num"},
    {"bd": "dir_viento_max",              "archivo": "hi dir",         "etiqueta": "Dir. ráfaga",                   "unidad": "",       "tipo": "texto"},
    {"bd": "sensacion_viento",            "archivo": "wind chill",     "etiqueta": "Sensación por viento",          "unidad": "°C",     "tipo": "num"},
    {"bd": "indice_calor",                "archivo": "heat index",     "etiqueta": "Índice de calor",               "unidad": "°C",     "tipo": "num"},
    {"bd": "indice_thw",                  "archivo": "thw index",      "etiqueta": "Índice THW",                    "unidad": "°C",     "tipo": "num"},
    {"bd": "indice_thsw",                 "archivo": "thsw index",     "etiqueta": "Índice THSW",                   "unidad": "°C",     "tipo": "num"},
    {"bd": "presion",                     "archivo": "bar",            "etiqueta": "Presión barométrica",           "unidad": "mmHg",   "tipo": "num"},
    {"bd": "lluvia",                      "archivo": "rain",           "etiqueta": "Lluvia",                        "unidad": "mm",     "tipo": "num"},
    {"bd": "intensidad_lluvia",           "archivo": "rain rate",      "etiqueta": "Intensidad de lluvia",          "unidad": "mm/h",   "tipo": "num"},
    {"bd": "radiacion_solar",             "archivo": "solar rad.",     "etiqueta": "Radiación solar",               "unidad": "W/m²",   "tipo": "num"},
    {"bd": "energia_solar",               "archivo": "solar energy",   "etiqueta": "Energía solar",                 "unidad": "Ly",     "tipo": "num"},
    {"bd": "radiacion_solar_max",         "archivo": "hi solar rad.",  "etiqueta": "Radiación solar máx.",          "unidad": "W/m²",   "tipo": "num"},
    {"bd": "indice_uv",                   "archivo": "uv index",       "etiqueta": "Índice UV",                     "unidad": "",       "tipo": "num"},
    {"bd": "dosis_uv",                    "archivo": "uv dose",        "etiqueta": "Dosis UV",                      "unidad": "MED",    "tipo": "num"},
    {"bd": "indice_uv_max",               "archivo": "hi uv",          "etiqueta": "Índice UV máx.",                "unidad": "",       "tipo": "num"},
    {"bd": "grados_dia_calefaccion",      "archivo": "heat d-d",       "etiqueta": "Grados-día calefacción",        "unidad": "°C·día", "tipo": "num"},
    {"bd": "grados_dia_enfriamiento",     "archivo": "cool d-d",       "etiqueta": "Grados-día enfriamiento",       "unidad": "°C·día", "tipo": "num"},
    {"bd": "temp_interior",               "archivo": "in temp",        "etiqueta": "Temp. interior",                "unidad": "°C",     "tipo": "num"},
    {"bd": "humedad_interior",            "archivo": "in hum",         "etiqueta": "Humedad interior",              "unidad": "%",      "tipo": "num"},
    {"bd": "punto_rocio_interior",        "archivo": "in dew",         "etiqueta": "Punto de rocío interior",       "unidad": "°C",     "tipo": "num"},
    {"bd": "indice_calor_interior",       "archivo": "in heat",        "etiqueta": "Índice de calor interior",      "unidad": "°C",     "tipo": "num"},
    {"bd": "humedad_equilibrio_interior", "archivo": "in emc",         "etiqueta": "Humedad de equilibrio interior","unidad": "%",      "tipo": "num"},
    {"bd": "densidad_aire_interior",      "archivo": "in air density", "etiqueta": "Densidad del aire interior",    "unidad": "kg/m³",  "tipo": "num"},
    {"bd": "evapotranspiracion",          "archivo": "et",             "etiqueta": "Evapotranspiración",            "unidad": "mm",     "tipo": "num"},
    {"bd": "muestras_viento",             "archivo": "wind samp",      "etiqueta": "Muestras de viento",            "unidad": "",       "tipo": "entero"},
    {"bd": "transmisor_viento",           "archivo": "wind tx",        "etiqueta": "Transmisor viento",             "unidad": "",       "tipo": "entero"},
    {"bd": "recepcion_iss",               "archivo": "iss recept",     "etiqueta": "Recepción ISS",                 "unidad": "%",      "tipo": "num"},
    {"bd": "intervalo_min",               "archivo": "arc. int.",      "etiqueta": "Intervalo",                     "unidad": "min",    "tipo": "entero"},
]

POR_ARCHIVO = {c["archivo"]: c for c in COLUMNAS}
NOMBRES_BD = [c["bd"] for c in COLUMNAS]


def etiqueta_con_unidad(c: dict) -> str:
    return f'{c["etiqueta"]} ({c["unidad"]})' if c["unidad"] else c["etiqueta"]
