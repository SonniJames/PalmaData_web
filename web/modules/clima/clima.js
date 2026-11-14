// ============================================================
// PalmaData · Módulo Clima · Punto de entrada
//
//   tabla     los registros de la estación meteorológica, con todas sus
//             columnas, filtro de fechas y descarga a Excel
//   analisis  tarjetas y gráficas: temperatura, lluvia y evapotranspiración,
//             balance hídrico, humedad, radiación, déficit de presión de
//             vapor, viento, el día promedio y la calidad de los datos
//
// Los datos entran por Cargar datos · Estación meteorológica.
// ============================================================
export async function montar(cont, sub = 'tabla') {
  const s = String(sub || 'tabla');
  if (s.startsWith('anal')) {
    const m = await import('./analisis.js');
    return m.montar(cont);
  }
  const m = await import('./tabla.js');
  return m.montar(cont);
}
