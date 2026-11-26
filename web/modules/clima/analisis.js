// ============================================================
// PalmaData · Clima · Análisis
//
// Lo que se puede sacar de la estación para el cultivo:
//   · Temperatura: media, máximas y mínimas
//   · Agua: lluvia y evapotranspiración de referencia (columna ET del archivo)
//   · Humedad y déficit de presión de vapor (qué tan seco está el aire)
//   · Radiación: energía del día y horas de sol aproximadas
//   · Viento: velocidad, ráfagas y de dónde sopla (rosa de vientos)
//   · El día promedio: cómo cambia cada variable hora a hora
//   · Calidad de los datos: si faltan registros y dónde
// Los cálculos se explican en app/modules/clima/repository.py.
// ============================================================
import { API } from './api.js';
import { F, $, esc, num, n0, fechaCorta, fechaHora, etiquetaPeriodo,
         barraFechas, conectarFechas, prepararFiltro, sinTabla, sinDatos } from './comun.js';
import { grafica, rosa } from './graficas.js';

const A = { datos: null, rosa: 'rafaga', graficas: {} };
let redibujoPendiente = null;

const C = {
  temp: '#e0651a', tempMedia: '#b03a2e', lluvia: '#3182bd', et: '#e6a817',
  hum: '#2c7fb8', humMedia: '#1f4e79', rad: '#e6a817', dpv: '#7b4173',
  viento: '#16412b', rafaga: '#9e9ac8', ok: '#2f7d4f', mal: '#c0392b',
};

export async function montar(cont) {
  cont.innerHTML = `<div class="cargando">Cargando…</div>`;
  let r;
  try {
    r = await prepararFiltro();
  } catch (e) {
    cont.innerHTML = `<div class="msg msg-err">${esc(e.message)}</div>`;
    return;
  }
  if (!r.existe) return sinTabla(cont);
  if (!r.registros) return sinDatos(cont);

  cont.innerHTML = `
    ${barraFechas(`
      <div class="g"><label for="kA">Agrupar</label>
        <select id="kA">
          <option value="auto">Automático</option>
          <option value="dia">Por día</option>
          <option value="semana">Por semana</option>
          <option value="mes">Por mes</option>
        </select></div>
      <div class="sp"></div>
      <button class="btn btn-ghost" id="kR">Actualizar</button>
      <a class="btn btn-ghost" id="kX" href="#" download>Excel del resumen</a>`)}
    <div id="kC"><div class="cargando">Cargando…</div></div>`;

  $('#kA').value = F.agrupar;
  conectarFechas(cargar);
  $('#kA').onchange = () => { F.agrupar = $('#kA').value; cargar(); };
  $('#kR').onclick = cargar;
  await cargar();
}

async function cargar() {
  const caja = $('#kC');
  if (!caja) return;
  const filtro = { desde: F.desde, hasta: F.hasta, agrupar: F.agrupar };
  $('#kX').href = API.urlResumenExcel(filtro);
  caja.style.opacity = .55;
  try {
    A.datos = await API.analisis(filtro);
  } catch (e) {
    caja.style.opacity = 1;
    caja.innerHTML = `<div class="msg msg-err">${esc(e.message)}</div>`;
    return;
  }
  caja.style.opacity = 1;
  pintar();
}

// ─────────────────────────────────────────────────────────────
function pintar() {
  const d = A.datos;
  const caja = $('#kC');
  const t = d.totales || {};
  if (!t.dias) {
    caja.innerHTML = `<div class="card"><div class="vacio" style="padding:36px 20px">
      <h3>No hay registros en esas fechas</h3>
      <p>La estación tiene datos del ${esc(fechaHora(F.rango?.desde))} al
      ${esc(fechaHora(F.rango?.hasta))}.</p></div></div>`;
    return;
  }

  A.graficas = {};
  nGraf = 0;
  const agr = d.agrupar;
  const nombreAgr = { dia: 'día', semana: 'semana', mes: 'mes' }[agr];
  caja.innerHTML = `
    ${tarjetas(d)}

    <h2 class="seccion">Cómo cambió en el período <span>· por ${nombreAgr}</span></h2>
    <div class="grid2">
      ${tarjetaGrafica('Temperatura', `La franja va de la mínima a la máxima de cada
        ${nombreAgr}; la línea es la temperatura media.`, w => gTemperatura(d, w))}
      ${tarjetaGrafica('Lluvia y evapotranspiración de referencia', `Barras: lluvia
        (columna Rain). Línea: evapotranspiración de referencia, ETo (columna ET), que
        calcula la propia estación: el agua que perdería un pasto de referencia bien regado.
        No es el consumo de la palma.`,
        w => gAgua(d, w))}
      ${tarjetaGrafica('Lluvia − ETo acumulado', `Rain − ET del archivo, sumado desde el
        inicio del rango. Es un indicador del clima: si baja, la lluvia no alcanzó la
        demanda de evaporación del ambiente. No es el balance hídrico del cultivo ni del
        suelo (para eso harían falta datos de suelo y del cultivo que no están en el
        archivo).`, w => gBalance(d, w))}
      ${tarjetaGrafica('Humedad exterior', `Franja de la mínima a la máxima; línea, la
        media.`, w => gHumedad(d, w))}
      ${tarjetaGrafica('Radiación solar', `Energía que llega en un día (MJ/m²). Más energía,
        más fotosíntesis posible. Al pasar el mouse se ven las horas de sol aproximadas.`,
        w => gRadiacion(d, w))}
      ${tarjetaGrafica('Déficit de presión de vapor (DPV)', `Qué tan seco está el aire,
        en kPa. Con el aire muy seco las plantas cierran los estomas para no perder agua y
        hacen menos fotosíntesis. Línea continua: el promedio de las horas de sol;
        punteada: el máximo.`, w => gDPV(d, w))}
      ${tarjetaGrafica('Viento', `Línea: velocidad media. Barras: la ráfaga más fuerte.`,
        w => gViento(d, w))}
      <div class="card">
        <div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap">
          <div><h3>Rosa de vientos</h3>
            <p class="sub">De dónde sopla y con qué fuerza: cada pétalo es una dirección y
              su tamaño, el tiempo que el viento vino de ahí.</p></div>
          <div class="seg">
            <button data-rosa="viento" class="${A.rosa === 'viento' ? 'on' : ''}">Viento medio</button>
            <button data-rosa="rafaga" class="${A.rosa === 'rafaga' ? 'on' : ''}">Ráfagas</button>
          </div>
        </div>
        <div id="kRosa">${pintarRosa(d)}</div>
      </div>
    </div>

    <h2 class="seccion">El día promedio <span>· hora a hora, en todo el rango</span></h2>
    <div class="grid3">
      ${tarjetaGrafica('Temperatura', '', w => gHora(d, w, 'temp', 'Temperatura', '°C', C.tempMedia, 1))}
      ${tarjetaGrafica('Humedad exterior', '', w => gHora(d, w, 'hum', 'Humedad exterior', '%', C.hum, 0))}
      ${tarjetaGrafica('DPV', '', w => gHora(d, w, 'dpv', 'DPV', 'kPa', C.dpv, 2))}
      ${tarjetaGrafica('Radiación solar', '', w => gHora(d, w, 'rad', 'Radiación', 'W/m²', C.rad, 0, 'area'))}
      ${tarjetaGrafica('Lluvia', 'Lluvia total a cada hora en el rango.',
        w => gHora(d, w, 'lluvia', 'Lluvia', 'mm', C.lluvia, 1, 'barra'))}
      ${tarjetaGrafica('Viento', '', w => gHora(d, w, 'viento', 'Viento medio', 'm/s', C.viento, 2))}
    </div>

    ${calidad(d)}
    ${resumen(d)}`;

  dibujarGraficas();

  caja.querySelectorAll('[data-rosa]').forEach(b => {
    b.onclick = () => {
      A.rosa = b.dataset.rosa;
      caja.querySelectorAll('[data-rosa]').forEach(x => x.classList.toggle('on', x === b));
      $('#kRosa').innerHTML = pintarRosa(d);
    };
  });
}

// Cada gráfica se registra con un id y se dibuja cuando ya está en pantalla,
// con el ancho real de su tarjeta. Si cambia el tamaño de la ventana, se
// vuelven a dibujar.
let nGraf = 0;
function tarjetaGrafica(titulo, sub, dibujar) {
  const id = `kg${++nGraf}`;
  A.graficas[id] = dibujar;
  return `<div class="card"><h3>${titulo}</h3>${sub ? `<p class="sub">${sub}</p>` : ''}
    <div class="gr" id="${id}"></div></div>`;
}

function dibujarGraficas() {
  for (const [id, fn] of Object.entries(A.graficas)) {
    const el = document.getElementById(id);
    if (el) el.innerHTML = fn(el.clientWidth);
  }
}

window.addEventListener('resize', () => {
  clearTimeout(redibujoPendiente);
  redibujoPendiente = setTimeout(() => { if (document.querySelector('.gr')) dibujarGraficas(); }, 200);
});

// ─── Tarjetas ────────────────────────────────────────────────
function tarjetas(d) {
  const t = d.totales, x = d.extremos, q = d.calidad;
  const cuando = e => e ? `${fechaCorta(e.fecha)} ${String(e.hora).slice(0, 5)}` : '';
  const bal = +t.balance;
  const llovio = +t.lluvia > 0;

  return `
    <p class="sub" style="margin:0 0 12px">${n0(t.dias)} día(s) con datos ·
      ${n0(q.registros)} registros · del ${esc(fechaHora(q.desde))} al ${esc(fechaHora(q.hasta))}</p>
    <div class="kpis">
      <div class="kpi"><div class="l">Temperatura media</div>
        <div class="v">${num(t.temp_media)} °C</div>
        <div class="s">Promedio de máximas ${num(t.temp_max_media)} °C ·
          de mínimas ${num(t.temp_min_media)} °C</div></div>
      <div class="kpi acc"><div class="l">Máxima del período</div>
        <div class="v">${num(x.temp_max?.valor)} °C</div>
        <div class="s">${cuando(x.temp_max)}</div></div>
      <div class="kpi"><div class="l">Mínima del período</div>
        <div class="v">${num(x.temp_min?.valor)} °C</div>
        <div class="s">${cuando(x.temp_min)}</div></div>
      <div class="kpi"><div class="l">Humedad exterior media</div>
        <div class="v">${num(t.hum_media)} %</div>
        <div class="s">Mínima ${num(x.hum_min?.valor, 0)} % · ${cuando(x.hum_min)}</div></div>
      <div class="kpi"><div class="l">DPV medio con sol</div>
        <div class="v">${num(t.dpv_dia, 2)} kPa</div>
        <div class="s">Máximo ${num(x.dpv_max?.valor, 2)} kPa · ${cuando(x.dpv_max)}</div></div>
      <div class="kpi"><div class="l">Índice de calor máximo</div>
        <div class="v">${num(x.indice_calor?.valor)} °C</div>
        <div class="s">Sensación por temperatura y humedad · ${cuando(x.indice_calor)}</div></div>

      <div class="kpi"><div class="l">Lluvia</div>
        <div class="v">${num(t.lluvia)} mm</div>
        <div class="s">${n0(t.dias_lluvia)} de ${n0(t.dias)} días con 1 mm o más${
          llovio && x.dia_lluvia ? ` · máx. ${num(x.dia_lluvia.valor)} mm el ${fechaCorta(x.dia_lluvia.fecha)}` : ''}</div></div>
      ${llovio && +x.intensidad?.valor > 0 ? `
      <div class="kpi"><div class="l">Intensidad máxima</div>
        <div class="v">${num(x.intensidad.valor)} mm/h</div>
        <div class="s">${cuando(x.intensidad)}</div></div>` : ''}
      <div class="kpi"><div class="l">Evapotranspiración de referencia</div>
        <div class="v">${num(t.et)} mm</div>
        <div class="s">${num(t.et_dia, 2)} mm por día</div></div>
      <div class="kpi"><div class="l">Lluvia − ETo</div>
        <div class="v" style="color:${bal < 0 ? C.mal : C.ok}">${bal > 0 ? '+' : ''}${num(bal)} mm</div>
        <div class="s">${bal < 0 ? 'Llovió menos que la ETo' : 'Llovió más que la ETo'} · indicador del clima, no del suelo</div></div>
      <div class="kpi"><div class="l">Radiación solar</div>
        <div class="v">${num(t.energia_dia)} <small>MJ/m² día</small></div>
        <div class="s">≈ ${num(t.horas_sol_dia)} h de sol por día · UV máx. ${num(x.uv_max?.valor)}</div></div>
      <div class="kpi"><div class="l">Viento medio</div>
        <div class="v">${num(t.viento, 1)} m/s</div>
        <div class="s">Ráfaga máx. ${num(x.rafaga?.valor)} m/s${x.rafaga?.dir ? ` del ${dirEs(x.rafaga.dir)}` : ''} ·
          ${cuando(x.rafaga)}</div></div>
      <div class="kpi"><div class="l">Presión media</div>
        <div class="v">${num(t.presion)} <small>mmHg</small></div>
        <div class="s">Barométrica</div></div>
    </div>`;
}

const dirEs = d => String(d || '').replace(/W/g, 'O');

// ─── Gráficas del período ────────────────────────────────────
function ejeX(d) {
  return {
    etiquetas: d.serie.map(p => etiquetaPeriodo(p.periodo, d.agrupar)),
    detalle: d.serie.map(p => d.agrupar === 'dia' ? fechaCorta(p.periodo, true)
      : `${fechaCorta(p.desde, true)} a ${fechaCorta(p.hasta, true)} (${p.dias} días)`),
  };
}
const col = (d, k) => d.serie.map(p => p[k]);

function gTemperatura(d, ancho) {
  const series = [
    { nombre: 'Mínima a máxima', tipo: 'banda', min: col(d, 'temp_min'), max: col(d, 'temp_max'), color: C.temp },
    { nombre: 'Media', tipo: 'linea', valores: col(d, 'temp_media'), color: C.tempMedia },
  ];
  if (d.agrupar !== 'dia') {
    series.push({ nombre: 'Promedio de máximas', tipo: 'linea', valores: col(d, 'temp_max_media'),
                  color: C.temp, punteada: true, sinPuntos: true });
    series.push({ nombre: 'Promedio de mínimas', tipo: 'linea', valores: col(d, 'temp_min_media'),
                  color: C.humMedia, punteada: true, sinPuntos: true });
  }
  return grafica({ ...ejeX(d), ancho, unidad: '°C', series });
}

function gAgua(d, ancho) {
  return grafica({ ...ejeX(d), ancho, unidad: 'mm', series: [
    { nombre: 'Lluvia', tipo: 'barra', valores: col(d, 'lluvia'), color: C.lluvia },
    { nombre: 'ETo (columna ET)', tipo: 'linea', valores: col(d, 'et'), color: C.et },
  ], extra: i => [`Días con lluvia: ${d.serie[i].dias_lluvia}`] });
}

function gBalance(d, ancho) {
  const v = col(d, 'balance_acum');
  const ult = +v[v.length - 1] || 0;
  return grafica({ ...ejeX(d), ancho, unidad: 'mm', cero: true, series: [
    { nombre: 'Lluvia − ETo acumulado', tipo: 'area', valores: v, color: ult < 0 ? C.mal : C.ok },
  ], extra: i => [`Del ${d.agrupar === 'dia' ? 'día' : 'período'}: ${num(d.serie[i].balance)} mm`] });
}

function gHumedad(d, ancho) {
  return grafica({ ...ejeX(d), ancho, unidad: '%', series: [
    { nombre: 'Mínima a máxima', tipo: 'banda', min: col(d, 'hum_min'), max: col(d, 'hum_max'), color: C.hum, dec: 0 },
    { nombre: 'Media', tipo: 'linea', valores: col(d, 'hum_media'), color: C.humMedia },
  ] });
}

function gRadiacion(d, ancho) {
  return grafica({ ...ejeX(d), ancho, unidad: 'MJ/m²', series: [
    { nombre: d.agrupar === 'dia' ? 'Energía del día' : 'Energía promedio por día',
      tipo: 'barra', valores: col(d, 'energia_dia'), color: C.rad, dec: 1 },
  ], extra: i => [`Horas de sol aprox.: ${num(d.serie[i].horas_sol_dia)} por día`,
                  `Radiación máxima: ${n0(d.serie[i].rad_max)} W/m²`] });
}

function gDPV(d, ancho) {
  return grafica({ ...ejeX(d), ancho, unidad: 'kPa', cero: true, series: [
    { nombre: 'Medio con sol', tipo: 'linea', valores: col(d, 'dpv_dia'), color: C.dpv, dec: 2 },
    { nombre: 'Máximo', tipo: 'linea', valores: col(d, 'dpv_max'), color: C.dpv, dec: 2,
      punteada: true, sinPuntos: true },
  ] });
}

function gViento(d, ancho) {
  return grafica({ ...ejeX(d), ancho, unidad: 'm/s', series: [
    { nombre: 'Ráfaga máxima', tipo: 'barra', valores: col(d, 'rafaga'), color: C.rafaga },
    { nombre: 'Velocidad media', tipo: 'linea', valores: col(d, 'viento'), color: C.viento, dec: 2 },
  ] });
}

// ─── El día promedio ─────────────────────────────────────────
function gHora(d, ancho, campo, nombre, unidad, color, dec, tipo = 'linea') {
  const h = Object.fromEntries((d.horario || []).map(x => [x.hora, x]));
  const horas = [...Array(24).keys()];
  return grafica({
    etiquetas: horas.map(i => `${i}h`),
    detalle: horas.map(i => `${String(i).padStart(2, '0')}:00 a ${String(i).padStart(2, '0')}:59`),
    unidad, alto: 190, cero: tipo !== 'linea', ancho,
    series: [{ nombre: '', tipo, valores: horas.map(i => h[i]?.[campo]), color, dec, unidad }],
    extra: campo === 'lluvia' ? i => [`Llovió en el ${num(h[i]?.pct_dias_lluvia, 0)} % de los días`] : null,
  });
}

// ─── Rosa de vientos ─────────────────────────────────────────
function pintarRosa(d) {
  const r = d.rosa[A.rosa];
  const total = +r.total_min || 0;
  const calma = total ? 100 * (+r.calma_min || 0) / total : 0;
  const v = +d.totales.viento || 0;
  return `${rosa(r, d.rosa.clases)}
    <p class="sub" style="margin:10px 0 0;text-align:center">
      ${A.rosa === 'viento'
        ? `En calma (sin dirección o 0 m/s) el ${num(calma, 0)} % del tiempo.`
        : `Dirección de la ráfaga más fuerte de cada registro. Sin ráfaga el ${num(calma, 0)} % del tiempo.`}
      ${v < 0.3 ? `<br>El viento medio es casi nulo: puede ser un sitio muy resguardado o el
        anemómetro obstruido o mal ubicado. Vale la pena revisarlo.` : ''}</p>`;
}

// ─── Calidad de los datos ────────────────────────────────────
function calidad(d) {
  const q = d.calidad;
  const cob = q.cobertura;
  return `
    <h2 class="seccion">Calidad de los datos</h2>
    <div class="card">
      <p class="sub">La cobertura compara los registros que hay con los que la estación
        debió guardar entre la primera y la última lectura del rango. Un hueco es un
        tiempo de 15 minutos o más sin registros: estación apagada, sin señal o un
        archivo que falta por cargar.</p>
      <div class="kpis" style="margin-bottom:${q.huecos.length ? 16 : 0}px">
        <div class="kpi"><div class="l">Cobertura</div>
          <div class="v" style="color:${cob >= 98 ? C.ok : cob >= 90 ? '#8a6100' : C.mal}">${num(cob)} %</div></div>
        <div class="kpi"><div class="l">Huecos</div><div class="v">${n0(q.huecos_n)}</div>
          <div class="s">${num(q.huecos_horas)} horas sin datos</div></div>
        <div class="kpi"><div class="l">Recepción de los sensores</div>
          <div class="v">${num(q.recepcion)} %</div>
          <div class="s">${n0(q.recepcion_baja)} registros con menos del 80 %</div></div>
      </div>
      ${q.huecos.length ? `
      <div class="twrap" style="max-height:300px">
        <table class="ft">
          <thead><tr><th>Último registro antes</th><th>Siguiente registro</th>
            <th class="num">Tiempo sin datos</th></tr></thead>
          <tbody>${q.huecos.map(h => `<tr>
            <td>${esc(fechaHora(h.desde))}</td><td>${esc(fechaHora(h.hasta))}</td>
            <td class="num">${duracion(h.minutos)}</td></tr>`).join('')}</tbody>
        </table>
      </div>
      ${q.huecos_n > q.huecos.length ? `<p class="sub" style="margin:8px 0 0">Se muestran los
        ${q.huecos.length} más largos de ${n0(q.huecos_n)}.</p>` : ''}` : ''}
    </div>`;
}

function duracion(min) {
  const m = Math.round(+min || 0);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60), r = m % 60;
  if (h < 48) return `${h} h${r ? ` ${r} min` : ''}`;
  return `${num(m / 1440, 1)} días`;
}

// ─── Tabla resumen ───────────────────────────────────────────
function resumen(d) {
  const nombre = { dia: 'Día', semana: 'Semana', mes: 'Mes' }[d.agrupar];
  return `
    <h2 class="seccion">Resumen por ${nombre.toLowerCase()}</h2>
    <div class="card">
      <div class="twrap" style="max-height:440px">
        <table class="ft">
          <thead><tr><th>${nombre}</th>
            <th class="num">Temp. media<span class="u">°C</span></th>
            <th class="num">Máx.<span class="u">°C</span></th>
            <th class="num">Mín.<span class="u">°C</span></th>
            <th class="num">Humedad exterior<span class="u">%</span></th>
            <th class="num">Lluvia<span class="u">mm</span></th>
            <th class="num">Días lluvia</th>
            <th class="num">ETo<span class="u">mm</span></th>
            <th class="num">Lluvia − ETo<span class="u">mm</span></th>
            <th class="num">Energía<span class="u">MJ/m² día</span></th>
            <th class="num">Sol<span class="u">h/día</span></th>
            <th class="num">DPV<span class="u">kPa</span></th>
            <th class="num">Viento<span class="u">m/s</span></th>
            <th class="num">Ráfaga<span class="u">m/s</span></th>
          </tr></thead>
          <tbody>${d.serie.map(p => `<tr>
            <td class="ln">${esc(d.agrupar === 'dia' ? fechaCorta(p.periodo, true)
              : `${fechaCorta(p.desde, true)} a ${fechaCorta(p.hasta, true)}`)}</td>
            <td class="num">${num(p.temp_media)}</td>
            <td class="num">${num(p.temp_max)}</td>
            <td class="num">${num(p.temp_min)}</td>
            <td class="num">${num(p.hum_media)}</td>
            <td class="num">${num(p.lluvia)}</td>
            <td class="num">${n0(p.dias_lluvia)}</td>
            <td class="num">${num(p.et)}</td>
            <td class="num" style="color:${+p.balance < 0 ? C.mal : 'inherit'}">${num(p.balance)}</td>
            <td class="num">${num(p.energia_dia)}</td>
            <td class="num">${num(p.horas_sol_dia)}</td>
            <td class="num">${num(p.dpv_dia, 2)}</td>
            <td class="num">${num(p.viento, 2)}</td>
            <td class="num">${num(p.rafaga)}</td>
          </tr>`).join('')}</tbody>
        </table>
      </div>
    </div>`;
}
