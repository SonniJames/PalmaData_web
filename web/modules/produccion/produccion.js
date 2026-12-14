// ============================================================
// PalmaData · Módulo Producción · Punto de entrada
//
// El shell carga /modules/produccion/produccion.js y llama a
// montar(contenedor, sub). Cada apartado vive en su propio
// archivo: Polinización (revisión y descargas) y Censo producción.
// ============================================================

export async function montar(cont, sub = 'poli-revision') {
  const s = String(sub || '');
  if (s.startsWith('poli')) {
    const m = await import('./polinizacion.js');
    return m.montar(cont, s === 'poli-descargas' ? 'descargas' : 'revision');
  }
  if (s === 'censo-prod') {
    const m = await import('./censo_prod.js');
    return m.montar(cont);
  }
  cont.innerHTML = `<div class="vacio"><h3>Apartado en construcción</h3>
    <p>El apartado «${s}» del módulo Producción todavía no existe.</p></div>`;
}
