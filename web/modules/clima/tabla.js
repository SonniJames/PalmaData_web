// ============================================================
// PalmaData · Clima · Tabla
//
// Todos los registros de la estación en el rango de fechas, con todas sus
// columnas. Va por páginas (el servidor manda una página a la vez: un año
// son más de 100 000 registros). El Excel trae el rango completo.
// ============================================================
import { API } from './api.js';
import { F, $, esc, n0, crudo, fechaHora, barraFechas, conectarFechas,
         prepararFiltro, sinTabla, sinDatos } from './comun.js';

const T = { pagina: 1, porPagina: 200, orden: 'desc', datos: null };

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
      <div class="g"><label for="kO">Orden</label>
        <select id="kO">
          <option value="desc" ${T.orden === 'desc' ? 'selected' : ''}>Más reciente primero</option>
          <option value="asc" ${T.orden === 'asc' ? 'selected' : ''}>Más antiguo primero</option>
        </select></div>
      <div class="sp"></div>
      <button class="btn btn-ghost" id="kR">Actualizar</button>
      <a class="btn btn-primary" id="kX" href="#" download>Descargar Excel</a>`)}
    <div id="kC"><div class="cargando">Cargando…</div></div>`;

  conectarFechas(() => { T.pagina = 1; cargar(); });
  $('#kO').onchange = () => { T.orden = $('#kO').value; T.pagina = 1; cargar(); };
  $('#kR').onclick = cargar;
  await cargar();
}

async function cargar() {
  const caja = $('#kC');
  if (!caja) return;
  $('#kX').href = API.urlExcel(F);
  caja.style.opacity = .55;
  try {
    T.datos = await API.datos({ desde: F.desde, hasta: F.hasta, pagina: T.pagina,
                                por_pagina: T.porPagina, orden: T.orden });
  } catch (e) {
    caja.style.opacity = 1;
    caja.innerHTML = `<div class="msg msg-err">${esc(e.message)}</div>`;
    return;
  }
  caja.style.opacity = 1;
  pintar();
}

function pintar() {
  const d = T.datos;
  const caja = $('#kC');
  const cols = d.columnas;
  const r = F.rango || {};

  if (!d.total) {
    caja.innerHTML = `<div class="card"><div class="vacio" style="padding:36px 20px">
      <h3>No hay registros en esas fechas</h3>
      <p>La estación tiene datos del ${esc(fechaHora(r.desde))} al ${esc(fechaHora(r.hasta))}.</p>
      </div></div>`;
    $('#kX').classList.add('desactivado');
    return;
  }
  $('#kX').classList.remove('desactivado');

  const desdeVista = (d.pagina - 1) * d.por_pagina + 1;
  const hastaVista = Math.min(d.total, d.pagina * d.por_pagina);

  caja.innerHTML = `
    <div class="card">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;
                  gap:14px;flex-wrap:wrap;margin-bottom:12px">
        <div>
          <h3 style="margin:0">Registros de la estación</h3>
          <p class="sub" style="margin:6px 0 0">${n0(d.total)} registros en el rango ·
            se muestran del ${n0(desdeVista)} al ${n0(hastaVista)}.
            «—» es un dato que la estación no registró. «Interior» es el sensor de la
            consola, en la oficina. Cada hora es el cierre del intervalo: el registro de
            las 00:00 cuenta para el día anterior.</p>
        </div>
        ${paginador(d)}
      </div>
      <div class="twrap tclima">
        <table class="ft">
          <thead><tr>${cols.map((c, i) => `<th class="${i < 2 ? 'fijo f' + i : 'num'}">
            ${esc(c.etiqueta)}${c.unidad ? `<span class="u">${esc(c.unidad)}</span>` : ''}</th>`).join('')}
          </tr></thead>
          <tbody>${d.filas.map(f => `<tr>${cols.map((c, i) => {
            if (i === 0) return `<td class="fijo f0 ln">${esc(f.fecha)}</td>`;
            if (i === 1) return `<td class="fijo f1">${esc(f.hora)}</td>`;
            return `<td class="${c.tipo === 'texto' ? '' : 'num'}">${crudo(f[c.bd])}</td>`;
          }).join('')}</tr>`).join('')}</tbody>
        </table>
      </div>
      <div style="display:flex;justify-content:flex-end;margin-top:12px">${paginador(d)}</div>
    </div>`;

  caja.querySelectorAll('[data-pag]').forEach(b => {
    b.onclick = () => { T.pagina = Number(b.dataset.pag); cargar(); };
  });
  caja.querySelectorAll('.kPP').forEach(s => {
    s.onchange = () => { T.porPagina = Number(s.value); T.pagina = 1; cargar(); };
  });
}

function paginador(d) {
  return `<div class="pager">
    <select class="kPP" title="Registros por página">
      ${[100, 200, 500, 1000].map(n =>
        `<option value="${n}" ${n === d.por_pagina ? 'selected' : ''}>${n} por página</option>`).join('')}
    </select>
    <button class="btn btn-ghost" data-pag="1" ${d.pagina <= 1 ? 'disabled' : ''}>«</button>
    <button class="btn btn-ghost" data-pag="${d.pagina - 1}" ${d.pagina <= 1 ? 'disabled' : ''}>Anterior</button>
    <span>Página ${n0(d.pagina)} de ${n0(d.paginas)}</span>
    <button class="btn btn-ghost" data-pag="${d.pagina + 1}" ${d.pagina >= d.paginas ? 'disabled' : ''}>Siguiente</button>
    <button class="btn btn-ghost" data-pag="${d.paginas}" ${d.pagina >= d.paginas ? 'disabled' : ''}>»</button>
  </div>`;
}
