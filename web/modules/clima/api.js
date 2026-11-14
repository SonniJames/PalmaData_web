// ============================================================
// PalmaData · Clima · Capa de API
// ============================================================
const BASE = '/api/clima';

async function pedir(url) {
  const res = await fetch(url);
  let datos = null;
  try { datos = await res.json(); } catch { /* sin cuerpo JSON */ }
  if (!res.ok) {
    const d = datos?.detail ?? datos?.mensaje ?? `Error ${res.status}`;
    throw new Error(typeof d === 'string' ? d : (d.mensaje || JSON.stringify(d)));
  }
  if (!datos) throw new Error('El servidor respondió sin datos.');
  return datos;
}

const q = obj => new URLSearchParams(
  Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== '' && v != null)));

export const API = {
  rango: () => pedir(`${BASE}/rango`),
  datos: (f) => pedir(`${BASE}/datos?${q(f)}`),
  urlExcel: (f) => `${BASE}/excel?${q({ desde: f.desde, hasta: f.hasta })}`,
  analisis: (f) => pedir(`${BASE}/analisis?${q(f)}`),
  urlResumenExcel: (f) => `${BASE}/analisis/excel?${q(f)}`,
};
