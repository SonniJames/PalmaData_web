// ============================================================
// PalmaData · Módulo Cargar datos · Punto de entrada
//
//   archivos  los Excel que genera la app sin internet
//   estacion  el .txt de la estación meteorológica (WeatherLink)
// ============================================================
export async function montar(cont, sub = 'archivos') {
  if (String(sub || '').startsWith('estacion')) {
    const m = await import('./estacion.js');
    return m.montar(cont);
  }
  const m = await import('./archivos.js');
  return m.montar(cont);
}
