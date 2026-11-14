// ============================================================
// PalmaData · Cargar datos · Estación meteorológica
//
// Sube el .txt que se exporta de WeatherLink a la tabla
// plantacion.estacion_meteo, que es la que lee el módulo Clima.
//
// Subir el mismo archivo dos veces, o dos archivos que se traslapan, NO
// duplica nada: la tabla no admite dos registros con la misma fecha y hora.
// ============================================================
import { API } from './api.js';

const S = { seleccion: [], subiendo: false, resultados: [] };

const $ = (s, c = document) => c.querySelector(s);
const n0 = v => (v == null || isNaN(v)) ? '—' : Math.round(v).toLocaleString('es-CO');
const n1 = v => (v == null || isNaN(v)) ? '—'
  : Number(v).toLocaleString('es-CO', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const esc = t => String(t ?? '').replace(/[&<>"]/g,
  c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const kb = b => b < 1024 * 1024 ? `${Math.round(b / 1024)} KB`
                                : `${(b / 1024 / 1024).toFixed(1)} MB`;
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio',
               'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const nombreMes = ym => { const [a, m] = String(ym).split('-'); return `${MESES[Number(m) - 1] || m} ${a}`; };

// ============================================================
export async function montar(cont) {
  cont.innerHTML = `
    <div class="card">
      <h3>Cargar el archivo de la estación meteorológica</h3>
      <p class="sub">El archivo de texto que se exporta de WeatherLink, tal cual sale
        (separado por tabulaciones, con los encabezados en inglés). Cada fila es un
        registro de la estación y entra a la tabla que usa el módulo <strong>Clima</strong>.
        Si un registro ya está —misma fecha y misma hora— no se vuelve a cargar, así
        que puedes subir archivos que se traslapen sin miedo a duplicar.</p>

      <div class="soltar" id="eZona">
        <div class="icono">🌦️</div>
        <h3>Arrastra aquí el archivo .txt</h3>
        <p class="sub" style="margin:0">o haz clic para elegirlo. Puedes soltar varios.</p>
        <input type="file" id="eInput" multiple accept=".txt,.tsv,.csv" hidden>
      </div>

      <div class="lista-archivos" id="eLista"></div>

      <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:14px;align-items:center">
        <button class="btn btn-primary" id="eSubir" disabled>Cargar a la base</button>
        <button class="btn btn-ghost" id="eQuitar" disabled>Quitar todos</button>
        <span class="sub" id="eAviso" style="margin:0"></span>
      </div>

      <div id="eResultado" style="margin-top:16px"></div>
    </div>
    <div id="eEstado"><div class="cargando">Cargando…</div></div>`;

  const zona = $('#eZona'), input = $('#eInput');
  zona.onclick = () => input.click();
  input.onchange = () => { agregar(input.files); input.value = ''; };
  ['dragenter', 'dragover'].forEach(ev => zona.addEventListener(ev, e => {
    e.preventDefault(); zona.classList.add('encima');
  }));
  ['dragleave', 'drop'].forEach(ev => zona.addEventListener(ev, e => {
    e.preventDefault(); zona.classList.remove('encima');
  }));
  zona.addEventListener('drop', e => agregar(e.dataTransfer.files));
  $('#eQuitar').onclick = () => { S.seleccion = []; pintarSeleccion(); };
  $('#eSubir').onclick = subir;

  pintarSeleccion();
  await pintarEstado();
}

function agregar(lista) {
  const nuevos = [...lista].filter(f => /\.(txt|tsv|csv)$/i.test(f.name));
  const rechazados = [...lista].length - nuevos.length;
  for (const f of nuevos) {
    if (!S.seleccion.some(x => x.name === f.name && x.size === f.size)) S.seleccion.push(f);
  }
  S.seleccion.sort((a, b) => a.name.localeCompare(b.name));
  pintarSeleccion(rechazados
    ? `${rechazados} archivo(s) ignorado(s): solo se acepta el .txt de WeatherLink.` : '');
}

function pintarSeleccion(aviso = '') {
  const lista = $('#eLista');
  if (!lista) return;
  lista.innerHTML = S.seleccion.map((f, i) => `<div class="arch">
      <span class="nom">${esc(f.name)}</span>
      <span class="tag">estación</span>
      <span class="tag">${kb(f.size)}</span>
      <button class="btn btn-ghost" data-i="${i}" style="padding:2px 9px">✕</button>
    </div>`).join('');
  lista.querySelectorAll('button[data-i]').forEach(b => {
    b.onclick = () => { S.seleccion.splice(Number(b.dataset.i), 1); pintarSeleccion(); };
  });
  $('#eSubir').disabled = !S.seleccion.length || S.subiendo;
  $('#eQuitar').disabled = !S.seleccion.length || S.subiendo;
  $('#eAviso').innerHTML = aviso
    ? `<span style="color:var(--danger)">${esc(aviso)}</span>`
    : (S.seleccion.length ? `${S.seleccion.length} archivo(s) listos.` : '');
}

async function subir() {
  if (!S.seleccion.length || S.subiendo) return;
  S.subiendo = true;
  S.resultados = [];
  const pendientes = [...S.seleccion];

  for (let i = 0; i < pendientes.length; i++) {
    const f = pendientes[i];
    $('#eSubir').textContent = `Cargando ${i + 1} de ${pendientes.length}…`;
    $('#eSubir').disabled = true;
    $('#eQuitar').disabled = true;
    try {
      const r = await API.estacionSubir(f);
      S.resultados.push(r.resultado);
      S.seleccion = S.seleccion.filter(x => !(x.name === f.name && x.size === f.size));
    } catch (e) {
      // No se sabe si alcanzó a guardarse: queda en la lista para reintentar.
      // Repetirlo no duplica nada.
      S.resultados.push({ archivo: f.name, estado: 'incierto', mensaje:
        `Se perdió la conexión (${e.message}). Vuelve a cargarlo: lo que ya haya
         entrado no se duplica.` });
      break;
    }
    pintarResultado();
  }

  pintarResultado();
  S.subiendo = false;
  $('#eSubir').textContent = 'Cargar a la base';
  pintarSeleccion();
  await pintarEstado();
}

function pintarResultado() {
  const R = S.resultados;
  const nuevas = R.reduce((a, x) => a + (x.nuevas || 0), 0);
  const repetidas = R.reduce((a, x) => a + (x.repetidas || 0), 0);
  const marca = {
    ok:      '<span class="sem sem-optimo" style="min-width:auto">Cargado</span>',
    vacio:   '<span class="sem" style="min-width:auto;background:#e8e6e1;color:#6b6560">Sin filas</span>',
    error:   '<span class="sem sem-deficiente" style="min-width:auto">Error</span>',
    incierto:'<span class="sem sem-deficiente" style="min-width:auto">Sin confirmar</span>',
  };
  $('#eResultado').innerHTML = `
    <div class="kpis">
      <div class="kpi"><div class="l">Registros nuevos</div><div class="v">${n0(nuevas)}</div></div>
      <div class="kpi"><div class="l">Ya estaban</div><div class="v">${n0(repetidas)}</div>
        <div class="s">misma fecha y hora: no se duplicaron</div></div>
    </div>
    <div class="twrap">
      <table class="ft">
        <thead><tr><th>Archivo</th><th></th><th>Desde</th><th>Hasta</th>
          <th class="num">Leídas</th><th class="num">Nuevas</th>
          <th class="num">Ya estaban</th><th>Detalle</th></tr></thead>
        <tbody>${R.map(x => `<tr>
          <td class="ln" style="word-break:break-all">${esc(x.archivo)}</td>
          <td>${marca[x.estado] || marca.error}</td>
          <td>${esc(x.desde ?? '—')}</td>
          <td>${esc(x.hasta ?? '—')}</td>
          <td class="num">${n0(x.leidas)}</td>
          <td class="num">${x.estado === 'ok' ? n0(x.nuevas) : '—'}</td>
          <td class="num">${x.estado === 'ok' ? n0(x.repetidas) : '—'}</td>
          <td style="max-width:380px;white-space:normal;font-size:12.5px">${esc(x.mensaje)}
            ${(x.ejemplos || []).length ? `<ul style="margin:6px 0 0;padding-left:16px">${
              x.ejemplos.map(e => `<li>${esc(e)}</li>`).join('')}</ul>` : ''}</td>
        </tr>`).join('')}</tbody>
      </table>
    </div>`;
}

async function pintarEstado() {
  const caja = $('#eEstado');
  if (!caja) return;
  let d;
  try {
    d = await API.estacionResumen();
  } catch (e) {
    caja.innerHTML = `<div class="msg msg-warn">No se pudo leer lo cargado: ${esc(e.message)}</div>`;
    return;
  }
  if (!d.existe) {
    caja.innerHTML = `<div class="msg msg-warn">La tabla <strong>plantacion.estacion_meteo</strong>
      todavía no existe en esta base. Hay que correr el script
      <strong>56_clima_estacion_meteo.sql</strong> antes de cargar.</div>`;
    return;
  }
  const t = d.resumen.total || {};
  const meses = d.resumen.meses || [];
  caja.innerHTML = `
    <div class="card">
      <h3>Lo que hay cargado</h3>
      <p class="sub">La cobertura compara los registros que hay con los que la
        estación debió guardar entre la primera y la última lectura del mes. Si
        baja del 100 %, hay horas sin datos (estación apagada, sin señal o un
        archivo que falta por cargar).</p>
      <div class="kpis">
        <div class="kpi"><div class="l">Registros</div><div class="v">${n0(t.registros)}</div></div>
        <div class="kpi"><div class="l">Primera lectura</div>
          <div class="v" style="font-size:17px">${esc(t.desde ?? '—')}</div></div>
        <div class="kpi acc"><div class="l">Última lectura</div>
          <div class="v" style="font-size:17px">${esc(t.hasta ?? '—')}</div>
          <div class="s">carga los archivos desde aquí en adelante</div></div>
        <div class="kpi"><div class="l">Última carga</div>
          <div class="v" style="font-size:17px">${esc(t.ultima_carga ?? '—')}</div></div>
      </div>
      ${meses.length ? `
      <div class="twrap" style="max-height:360px">
        <table class="ft">
          <thead><tr><th>Mes</th><th class="num">Registros</th>
            <th class="num">Días con datos</th><th class="num">Cobertura</th>
            <th>Primera lectura</th><th>Última lectura</th></tr></thead>
          <tbody>${meses.map(m => `<tr>
            <td class="ln">${esc(nombreMes(m.mes))}</td>
            <td class="num">${n0(m.registros)}</td>
            <td class="num">${n0(m.dias)} de ${n0(m.dias_mes)}</td>
            <td class="num">${m.cobertura == null ? '—' : `<span class="sem ${
              m.cobertura >= 98 ? 'sem-optimo' : m.cobertura >= 90 ? 'sem-bajo' : 'sem-deficiente'
            }">${n1(m.cobertura)} %</span>`}</td>
            <td>${esc(m.desde)}</td><td>${esc(m.hasta)}</td>
          </tr>`).join('')}</tbody>
        </table>
      </div>` : `<div class="vacio" style="padding:28px"><h3>Todavía no hay datos</h3>
        <p>Carga el primer archivo de la estación arriba.</p></div>`}
    </div>

    ${(d.cargas || []).length ? `
    <div class="card">
      <h3>Últimas cargas de la estación</h3>
      <div class="twrap" style="max-height:360px">
        <table class="ft">
          <thead><tr><th>Cuándo</th><th>Archivo</th><th class="num">Leídas</th>
            <th class="num">Nuevas</th><th class="num">Ya estaban</th>
            <th>Resultado</th><th>Quién</th></tr></thead>
          <tbody>${d.cargas.map(x => `<tr ${x.resultado !== 'ok' ? 'style="opacity:.7"' : ''}>
            <td>${esc(x.cargado_at)}</td>
            <td class="ln" style="word-break:break-all">${esc(x.archivo)}</td>
            <td class="num">${n0(x.filas_leidas)}</td>
            <td class="num">${n0(x.filas_nuevas)}</td>
            <td class="num">${n0(x.filas_repetidas)}</td>
            <td>${x.resultado === 'ok'
              ? '<span class="sem sem-optimo" style="min-width:auto">ok</span>'
              : `<span class="sem sem-deficiente" style="min-width:auto"
                   title="${esc(x.detalle ?? '')}">error</span>`}</td>
            <td>${esc(x.cargado_por ?? '—')}</td>
          </tr>`).join('')}</tbody>
        </table>
      </div>
    </div>` : ''}`;
}
