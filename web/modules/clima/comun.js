// ============================================================
// PalmaData · Clima · Lo que comparten Tabla y Análisis
//
// El filtro de fechas es uno solo para los dos apartados: si eliges una
// semana en la Tabla y pasas a Análisis, sigues viendo esa semana.
// ============================================================
import { API } from './api.js';

export const F = { desde: '', hasta: '', agrupar: 'auto', rango: null, listo: false };

export const $ = (s, c = document) => c.querySelector(s);
export const esc = t => String(t ?? '').replace(/[&<>"]/g,
  c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const ok = v => v != null && v !== '' && !isNaN(v);
export const num = (v, dec = 1) => !ok(v) ? '—'
  : Number(v).toLocaleString('es-CO', { minimumFractionDigits: dec, maximumFractionDigits: dec });
export const n0 = v => !ok(v) ? '—' : Math.round(v).toLocaleString('es-CO');
// Para la tabla: tal cual viene, sin ceros de relleno
export const crudo = v => v == null || v === '' ? '—'
  : (typeof v === 'number' ? v.toLocaleString('es-CO', { maximumFractionDigits: 4 }) : esc(v));

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const MESES_L = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto',
                 'septiembre', 'octubre', 'noviembre', 'diciembre'];

// '2026-11-03' -> '3 nov'  /  con año -> '3 nov 2026'
export function fechaCorta(iso, conAnio = false) {
  if (!iso) return '—';
  const [a, m, d] = String(iso).slice(0, 10).split('-').map(Number);
  return `${d} ${MESES[m - 1]}${conAnio ? ' ' + a : ''}`;
}
// '2026-11-03 14:05' -> '3 nov 2026, 14:05'
export function fechaHora(txt) {
  if (!txt) return '—';
  const [f, h] = String(txt).split(' ');
  return `${fechaCorta(f, true)}${h ? ', ' + h.slice(0, 5) : ''}`;
}
export function etiquetaPeriodo(iso, agrupar) {
  const [a, m] = String(iso).split('-').map(Number);
  if (agrupar === 'mes') return `${MESES[m - 1]} ${a}`;
  if (agrupar === 'semana') return `sem. ${fechaCorta(iso)}`;
  return fechaCorta(iso);
}
export const nombreMes = (iso) => {
  const [a, m] = String(iso).split('-').map(Number);
  return `${MESES_L[m - 1]} ${a}`;
};

const isoLocal = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function sumarDias(iso, n) {
  const [a, m, d] = iso.split('-').map(Number);
  return isoLocal(new Date(a, m - 1, d + n));
}

// Por defecto: la última semana con datos
export async function prepararFiltro() {
  if (F.listo) return F.rango;
  F.rango = await API.rango();
  if (F.rango.existe && F.rango.fecha_max) {
    F.hasta = F.rango.fecha_max;
    const d = sumarDias(F.rango.fecha_max, -6);
    F.desde = d < F.rango.fecha_min ? F.rango.fecha_min : d;
  }
  F.listo = true;
  return F.rango;
}

// Rangos rápidos, contados hacia atrás desde la última lectura
export function rangoRapido(tipo) {
  const r = F.rango || {};
  const fin = r.fecha_max || isoLocal(new Date());
  const ini = r.fecha_min || fin;
  const limitar = d => (d < ini ? ini : d);
  if (tipo === '7') return [limitar(sumarDias(fin, -6)), fin];
  if (tipo === '30') return [limitar(sumarDias(fin, -29)), fin];
  if (tipo === 'mes') return [limitar(fin.slice(0, 8) + '01'), fin];
  if (tipo === 'anio') return [limitar(fin.slice(0, 5) + '01-01'), fin];
  return [ini, fin];
}

// La barra de filtros, igual en los dos apartados
export function barraFechas(extra = '') {
  return `
    <div class="fbar">
      <div class="g"><label for="kD">Desde</label>
        <input type="date" id="kD" value="${F.desde}"
          min="${F.rango?.fecha_min || ''}" max="${F.rango?.fecha_max || ''}"></div>
      <div class="g"><label for="kH">Hasta</label>
        <input type="date" id="kH" value="${F.hasta}"
          min="${F.rango?.fecha_min || ''}" max="${F.rango?.fecha_max || ''}"></div>
      <div class="chips">
        <button class="chip-b" data-r="7">7 días</button>
        <button class="chip-b" data-r="30">30 días</button>
        <button class="chip-b" data-r="mes">Este mes</button>
        <button class="chip-b" data-r="anio">Este año</button>
        <button class="chip-b" data-r="todo">Todo</button>
      </div>
      ${extra}
    </div>`;
}

// Conecta la barra: cada cambio vuelve a llamar a `recargar`
export function conectarFechas(recargar) {
  const leer = () => {
    F.desde = $('#kD').value; F.hasta = $('#kH').value;
    if (F.desde && F.hasta && F.desde > F.hasta) {
      [F.desde, F.hasta] = [F.hasta, F.desde];
      $('#kD').value = F.desde; $('#kH').value = F.hasta;
    }
    recargar();
  };
  $('#kD').onchange = leer;
  $('#kH').onchange = leer;
  document.querySelectorAll('.chip-b[data-r]').forEach(b => {
    b.onclick = () => {
      [F.desde, F.hasta] = rangoRapido(b.dataset.r);
      $('#kD').value = F.desde; $('#kH').value = F.hasta;
      recargar();
    };
  });
}

export function sinTabla(cont) {
  cont.innerHTML = `<div class="vacio"><h3>Falta crear la tabla de la estación</h3>
    <p>En esta base no existe <strong>plantacion.estacion_meteo</strong>. Hay que correr
    el script <strong>56_clima_estacion_meteo.sql</strong>.</p></div>`;
}

export function sinDatos(cont) {
  cont.innerHTML = `<div class="vacio"><h3>Todavía no hay datos de la estación</h3>
    <p>Carga el archivo que se exporta de WeatherLink en
    <strong>Cargar datos · Estación meteorológica</strong>.</p></div>`;
}
