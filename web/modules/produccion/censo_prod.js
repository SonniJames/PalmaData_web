// ============================================================
// PalmaData · Producción · Censo producción
//
// Un solo apartado: la tabla, las correcciones y la descarga. El Excel baja
// exactamente lo que se ve, con los mismos filtros y los mismos campos.
//
// Campos opcionales: el módulo sirve a las tres plantaciones y no todas
// registran lo mismo. Marcar o desmarcar un campo lo pone o lo quita de la
// tabla al instante (sin volver a consultar) y del Excel, porque el enlace
// de descarga lleva la lista. La elección se recuerda en este navegador.
//
// Con erróneos (palma inexistente), sin duplicados. Un registro: se corrige
// todo; varios seleccionados: solo el lote.
// ============================================================
import { API } from './api_censo_prod.js';

const S = {
  fechaDesde: '', fechaHasta: '', actualizaDesde: '', actualizaHasta: '',
  catLoteId: '', trabajador: '',
  verAnulados: false, soloErroneos: false,
  seleccion: new Set(), catalogos: null, datos: null,
  campos: null,            // Set con los opcionales marcados
};

const CLAVE_CAMPOS = 'palmadata.censoProd.campos';
const NUMERICAS = new Set(['linea', 'palma', 'abortos', 'negro_normal', 'pinton', 'maduro',
  'podri_palma', 'podri_suel', 'inf_masculinas', 'inf_femeninas', 'rac_no_pol',
  'influe_abor', 'no_pol_formacion']);
const CONTEOS = ['abortos', 'negro_normal', 'pinton', 'maduro', 'podri_palma', 'podri_suel',
  'inf_masculinas', 'inf_femeninas', 'rac_no_pol', 'influe_abor', 'no_pol_formacion'];

const $ = (s, c = document) => c.querySelector(s);
const n0 = v => (v == null || isNaN(v)) ? '—' : Math.round(v).toLocaleString('es-CO');
const esc = t => String(t ?? '').replace(/[&<>"]/g,
  c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const hoy = () => new Date().toISOString().slice(0, 10);

// ── Campos opcionales: se recuerdan en este navegador ───────────
function leerCampos() {
  const validos = new Set(opcionales().map(c => c.clave));
  try {
    const guardado = JSON.parse(localStorage.getItem(CLAVE_CAMPOS) || '[]');
    return new Set((Array.isArray(guardado) ? guardado : []).filter(c => validos.has(c)));
  } catch { return new Set(); }
}
function guardarCampos() {
  try { localStorage.setItem(CLAVE_CAMPOS, JSON.stringify([...S.campos])); } catch { /* sin almacenamiento */ }
}
const columnas = () => S.catalogos?.columnas || [];
const opcionales = () => columnas().filter(c => c.opcional);
const visibles = () => columnas().filter(c => !c.opcional || S.campos.has(c.clave));
const etiqueta = clave => (columnas().find(c => c.clave === clave) || {}).etiqueta || clave;

const filtros = () => ({
  fechaDesde: S.fechaDesde, fechaHasta: S.fechaHasta,
  actualizaDesde: S.actualizaDesde, actualizaHasta: S.actualizaHasta,
  catLoteId: S.catLoteId, trabajador: S.trabajador,
  verAnulados: S.verAnulados, soloErroneos: S.soloErroneos,
});
// Para el Excel: los filtros y, en el orden de la tabla, los opcionales marcados
const filtrosExcel = () => ({ ...filtros(),
  campos: opcionales().map(c => c.clave).filter(c => S.campos.has(c)) });
const hayFecha = () => !!(S.fechaDesde || S.fechaHasta || S.actualizaDesde || S.actualizaHasta);

const nombreTrab = x => `${x.nombre || 'Sin nombre'} (${x.trabajador_codigo})`;
function textoTrabajador() {
  const t = (S.catalogos?.trabajadores || []).find(x => String(x.trabajador_codigo) === String(S.trabajador));
  return t ? nombreTrab(t) : '';
}

// ============================================================
export async function montar(cont) {
  cont.innerHTML = `<div class="cargando">Cargando…</div>`;
  try {
    S.catalogos = await API.catalogos();
  } catch (e) {
    cont.innerHTML = `<div class="msg msg-err">${esc(e.message)}</div>`;
    return;
  }
  S.campos = leerCampos();
  if (!hayFecha()) {
    const f = (S.catalogos.fechas || [])[0];
    S.fechaDesde = S.fechaHasta = f ? f.fecha : hoy();
  }
  esqueleto(cont);
  await cargar();
}

function cajaCampos() {
  return `
    <div class="card" style="padding:14px 18px;margin:-6px 0 18px">
      <div style="display:flex;gap:6px 22px;align-items:flex-start;flex-wrap:wrap">
        <div style="flex:1 1 340px;min-width:260px">
          <strong style="font-size:13.5px;color:var(--forest)">Campos opcionales</strong>
          <p style="margin:4px 0 0;font-size:12.5px;line-height:1.5;color:var(--ink-soft)">
            Este apartado lo usan las tres plantaciones y no todas registran los mismos datos.
            Marca los campos opcionales que quieras ver en la tabla y descargar en el Excel.
            Los demás campos salen siempre, y el Excel se descarga aunque no marques ninguno.</p>
        </div>
        <div style="display:flex;gap:8px 18px;flex-wrap:wrap;align-items:center;flex:2 1 380px;padding-top:4px">
          ${opcionales().map(c => `
            <label style="display:flex;align-items:center;gap:6px;cursor:pointer;font-size:13px;white-space:nowrap">
              <input type="checkbox" class="cCampo" value="${c.clave}" ${S.campos.has(c.clave) ? 'checked' : ''}>
              ${esc(c.etiqueta)}</label>`).join('')}
        </div>
      </div>
    </div>`;
}

function esqueleto(cont) {
  const tr = S.catalogos.trabajadores || [];
  const estilo = 'padding:8px 11px;border:1.5px solid var(--line);border-radius:var(--radius-sm);font-size:14px';
  cont.innerHTML = `
    <div class="fbar">
      <div class="g"><label for="cFd">Fecha evento · desde</label>
        <input type="date" id="cFd" value="${S.fechaDesde}"></div>
      <div class="g"><label for="cFh">hasta</label>
        <input type="date" id="cFh" value="${S.fechaHasta}"></div>
      <div class="g"><label for="cAd">Actualización · desde</label>
        <input type="date" id="cAd" value="${S.actualizaDesde}"></div>
      <div class="g"><label for="cAh">hasta</label>
        <input type="date" id="cAh" value="${S.actualizaHasta}"></div>
      <div class="sp"></div>
      <button class="btn btn-ghost" id="cLimpiar">Limpiar</button>
      <button class="btn btn-ghost" id="cR">Actualizar</button>
    </div>
    <div class="fbar" style="margin-top:-8px">
      <div class="g"><label for="cLo">Lote</label>
        <input id="cLo" list="cLoList" placeholder="Buscar…" autocomplete="off" style="min-width:150px;${estilo}">
        <datalist id="cLoList"></datalist></div>
      <div class="g"><label for="cTr">Trabajador</label>
        <input id="cTr" list="cTrList" placeholder="Nombre o código…" autocomplete="off"
               value="${esc(textoTrabajador())}" style="min-width:200px;${estilo}">
        <datalist id="cTrList">${tr.map(x =>
          `<option value="${esc(nombreTrab(x))}">${n0(x.registros)} registros</option>`).join('')}</datalist>
        <button class="btn btn-ghost" id="cTrX" style="padding:8px 11px" title="Limpiar">✕</button></div>
      <label style="display:flex;align-items:center;gap:6px;cursor:pointer;font-size:13px">
        <input type="checkbox" id="cErr" ${S.soloErroneos ? 'checked' : ''}> Palmas inexistentes</label>
      <label style="display:flex;align-items:center;gap:6px;cursor:pointer;font-size:13px">
        <input type="checkbox" id="cAnu" ${S.verAnulados ? 'checked' : ''}> Anulados</label>
      <div class="sp"></div>
      <a class="btn btn-primary" id="cExcel" href="#" download>Descargar Excel</a>
    </div>
    ${cajaCampos()}
    <div id="cC"></div>
    <div id="cModal"></div>`;

  const rec = () => {
    S.fechaDesde = $('#cFd').value; S.fechaHasta = $('#cFh').value;
    S.actualizaDesde = $('#cAd').value; S.actualizaHasta = $('#cAh').value;
    S.soloErroneos = $('#cErr').checked; S.verAnulados = $('#cAnu').checked;
    S.seleccion.clear(); cargar();
  };
  ['#cFd', '#cFh', '#cAd', '#cAh', '#cErr', '#cAnu'].forEach(s => { $(s).onchange = rec; });

  // Marcar o desmarcar un campo: la tabla se vuelve a pintar con los datos
  // que ya están y el enlace del Excel se actualiza. No se consulta de nuevo.
  cont.querySelectorAll('.cCampo').forEach(chk => {
    chk.onchange = () => {
      chk.checked ? S.campos.add(chk.value) : S.campos.delete(chk.value);
      guardarCampos();
      enlaceExcel();
      const c = $('#cC');
      if (c && S.datos && hayFecha()) vista(c);
    };
  });

  // Sin fecha o sin registros el servidor no tiene qué armar: se avisa aquí
  // en vez de bajar un archivo de error.
  $('#cExcel').onclick = e => {
    if (!hayFecha()) { e.preventDefault(); alert('Selecciona un rango de fechas.'); return; }
    if (S.datos && !S.datos.registros.length) {
      e.preventDefault(); alert('No hay registros para esos filtros.');
    }
  };

  let tempTr = null;
  const buscarTr = () => {
    const texto = $('#cTr').value.trim().toLowerCase();
    if (!texto) { S.trabajador = ''; cargar(); return; }
    const exacto = tr.find(x => nombreTrab(x).toLowerCase() === texto);
    const parcial = tr.filter(x => nombreTrab(x).toLowerCase().includes(texto));
    const elegido = exacto || (parcial.length === 1 ? parcial[0] : null);
    if (elegido) { S.trabajador = elegido.trabajador_codigo; S.seleccion.clear(); cargar(); }
  };
  $('#cTr').oninput = () => { clearTimeout(tempTr); tempTr = setTimeout(buscarTr, 400); };
  $('#cTr').onchange = () => { clearTimeout(tempTr); buscarTr(); };
  $('#cTrX').onclick = () => { $('#cTr').value = ''; S.trabajador = ''; cargar(); };
  $('#cR').onclick = cargar;
  $('#cLimpiar').onclick = () => {
    S.fechaDesde = S.fechaHasta = S.actualizaDesde = S.actualizaHasta = '';
    S.catLoteId = S.trabajador = '';
    S.soloErroneos = S.verAnulados = false;
    ['#cFd', '#cFh', '#cAd', '#cAh', '#cLo', '#cTr'].forEach(s => { $(s).value = ''; });
    $('#cErr').checked = false; $('#cAnu').checked = false;
    S.seleccion.clear(); cargar();
  };

  let temp = null;
  $('#cLo').oninput = e => {
    clearTimeout(temp);
    const v = e.target.value;
    temp = setTimeout(async () => {
      if (!v.trim()) { S.catLoteId = ''; cargar(); return; }
      try {
        const r = await API.lotes(v);
        $('#cLoList').innerHTML = (r.lotes || []).slice(0, 40)
          .map(l => `<option value="${esc(l.nombre)}"></option>`).join('');
        const exacto = (r.lotes || []).find(l => l.nombre === v);
        if (exacto) { S.catLoteId = exacto.cat_lote_id; S.seleccion.clear(); cargar(); }
      } catch { /* sin resultados */ }
    }, 350);
  };
}

function enlaceExcel() {
  const a = $('#cExcel');
  if (a) a.href = API.urlExcel(filtrosExcel());
}

function periodoTexto() {
  if (S.fechaDesde || S.fechaHasta) {
    if (S.fechaDesde && S.fechaDesde === S.fechaHasta) return `Fecha ${S.fechaDesde}`;
    return `Del ${S.fechaDesde || '…'} al ${S.fechaHasta || '…'}`;
  }
  return `Descargado del ${S.actualizaDesde || '…'} al ${S.actualizaHasta || '…'}`;
}

async function cargar() {
  const c = $('#cC');
  if (!c) return;
  enlaceExcel();
  if (!hayFecha()) {
    S.datos = null;
    c.innerHTML = `<div class="vacio"><h3>Selecciona un rango de fechas</h3>
      <p>Por <strong>fecha del evento</strong> —cuándo se censó la palma— o por
         <strong>fecha de actualización</strong>, cuándo bajó del celular.</p></div>`;
    return;
  }
  c.innerHTML = `<div class="cargando">Cargando registros…</div>`;
  try {
    S.datos = await API.revision(filtros());
    vista(c);
  } catch (e) {
    c.innerHTML = `<div class="msg msg-err">${esc(e.message)}</div>`;
  }
}

function celda(x, clave) {
  const v = x[clave];
  if (clave === 'trabajador') return esc(v ?? `(${x.trabajador_codigo ?? '—'})`);
  if (clave === 'lote') return esc(v ?? '—');
  if (NUMERICAS.has(clave)) return v ?? '—';
  return esc(v ?? '—');
}

function vista(c) {
  const d = S.datos, r = d.resumen || {};
  const vacio = !d.registros.length;
  const cols = visibles();

  c.innerHTML = `
    <div class="kpis">
      <div class="kpi"><div class="l">Registros</div><div class="v">${n0(r.registros)}</div>
        <div class="s">${esc(periodoTexto())}</div></div>
      <div class="kpi"><div class="l">Palmas censadas</div><div class="v">${n0(r.palmas)}</div></div>
      <div class="kpi"><div class="l">Palmas inexistentes</div>
        <div class="v" ${r.erroneos ? 'style="color:var(--danger)"' : ''}>${n0(r.erroneos)}</div>
        <div class="s">para corregir</div></div>
      <div class="kpi"><div class="l">Trabajadores</div><div class="v">${n0(r.trabajadores)}</div></div>
      <div class="kpi"><div class="l">Lotes</div><div class="v">${n0(r.lotes)}</div></div>
      <div class="kpi"><div class="l">Corregidos</div><div class="v">${n0(r.corregidos)}</div>
        <div class="s">desde la web</div></div>
      ${r.anulados ? `<div class="kpi"><div class="l">Anulados</div><div class="v">${n0(r.anulados)}</div></div>` : ''}
    </div>

    ${S.verAnulados ? `<div class="msg msg-warn">Estás viendo <strong>solo los registros anulados</strong>.
      Puedes reactivar los que se anularon por error.</div>` : ''}
    ${d.truncado ? `<div class="msg msg-warn">Se muestran los primeros ${n0(d.limite)} registros.
      El Excel sí trae todos (hasta 50.000); para ver menos, acota los filtros.</div>` : ''}

    <div class="card">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:14px;flex-wrap:wrap;margin-bottom:12px">
        <div>
          <h3 style="margin:0">Censo producción</h3>
          <p class="sub" style="margin:6px 0 0">Selecciona un registro para corregirlo; varios, para
            cambiarles el lote. El Excel baja esta misma tabla, con los campos que marcaste.</p>
        </div>
        <strong style="font-size:14px;color:var(--ink-soft)">${n0(d.total)} en la tabla</strong>
      </div>

      <div class="fbar" id="cAcciones" style="margin-bottom:14px;display:none">
        <strong id="cSelN" style="font-size:14px"></strong>
        <div class="sp"></div>
        <button class="btn btn-primary" id="cEditar">Corregir</button>
        ${S.verAnulados
          ? `<button class="btn btn-ghost" id="cReactivar">Reactivar</button>`
          : `<button class="btn btn-ghost" id="cAnular">Anular</button>`}
        <button class="btn btn-ghost" id="cQuitar">Quitar selección</button>
      </div>

      ${vacio ? `<div class="vacio" style="padding:36px 20px"><h3>Sin registros</h3>
        <p>${esc(periodoTexto())} con los filtros aplicados.</p></div>` : `
      <div class="twrap">
        <table class="ft">
          <thead><tr>
            <th style="width:34px"><input type="checkbox" id="cTodos"></th>
            ${cols.map(col => `<th${NUMERICAS.has(col.clave) ? ' class="num"' : ''}>${esc(col.etiqueta)}</th>`).join('')}
            <th>Estado</th><th>Corregido</th>
          </tr></thead>
          <tbody>${d.registros.map(x => `<tr data-id="${x.censo_produccion_id}"
              ${x.erroneo && !x.anulado ? 'style="background:var(--danger-soft)"' : ''}>
            <td><input type="checkbox" class="cSel" value="${x.censo_produccion_id}"
                 ${S.seleccion.has(x.censo_produccion_id) ? 'checked' : ''}></td>
            ${cols.map(col => `<td${NUMERICAS.has(col.clave) ? ' class="num"' : col.clave === 'lote' ? ' class="ln"' : ''}>${celda(x, col.clave)}</td>`).join('')}
            <td>${x.anulado
              ? `<span class="sem sem-deficiente" style="min-width:auto" title="${esc(`${x.anulado_por ?? ''} · ${x.anulado_motivo ?? 'sin motivo'}`)}">Anulado</span>`
              : x.erroneo
                ? `<span class="sem sem-deficiente" style="min-width:auto" title="La palma ${x.cat_palma_id} no existe en cat_palma">Palma inexistente</span>`
                : '<span class="sem sem-optimo" style="min-width:auto">OK</span>'}</td>
            <td style="font-size:12.5px">${x.corregido_por
              ? `<span class="sem sem-optimo" title="${esc(String(x.corregido_at ?? ''))}">${esc(x.corregido_por)}</span>` : '—'}</td>
          </tr>`).join('')}</tbody>
        </table>
      </div>`}
    </div>`;

  const refrescar = () => {
    const barra = $('#cAcciones');
    if (!barra) return;
    const n = S.seleccion.size;
    barra.style.display = n ? 'flex' : 'none';
    $('#cSelN').textContent = n === 1 ? '1 registro seleccionado' : `${n} registros seleccionados`;
    const btn = $('#cEditar');
    btn.textContent = n > 1 ? `Cambiar lote a ${n}` : 'Corregir';
    btn.disabled = S.verAnulados;
  };
  c.querySelectorAll('.cSel').forEach(chk => {
    chk.onchange = () => {
      const id = Number(chk.value);
      chk.checked ? S.seleccion.add(id) : S.seleccion.delete(id);
      refrescar();
    };
  });
  const todos = $('#cTodos');
  if (todos) todos.onchange = e => {
    c.querySelectorAll('.cSel').forEach(chk => {
      chk.checked = e.target.checked;
      const id = Number(chk.value);
      e.target.checked ? S.seleccion.add(id) : S.seleccion.delete(id);
    });
    refrescar();
  };
  const quitar = $('#cQuitar');
  if (quitar) quitar.onclick = () => {
    S.seleccion.clear();
    c.querySelectorAll('.cSel').forEach(chk => { chk.checked = false; });
    if (todos) todos.checked = false;
    refrescar();
  };
  const editar = $('#cEditar');
  if (editar) editar.onclick = () => { if (S.seleccion.size) abrirModal([...S.seleccion]); };
  const anular = $('#cAnular');
  if (anular) anular.onclick = () => accion('anular');
  const react = $('#cReactivar');
  if (react) react.onclick = () => accion('reactivar');
  refrescar();
}

async function accion(tipo) {
  const ids = [...S.seleccion];
  if (!ids.length) return;
  let motivo = null;
  if (tipo === 'anular') {
    motivo = prompt(`Vas a anular ${ids.length} registro(s). No se borran: dejan de contar y
puedes reactivarlos.\n\nMotivo (opcional):`, '');
    if (motivo === null) return;
  } else if (!confirm(`Vas a reactivar ${ids.length} registro(s). ¿Continuar?`)) return;
  try {
    await (tipo === 'anular' ? API.anular(ids, motivo) : API.reactivar(ids));
    S.seleccion.clear();
    await cargar();
  } catch (e) { alert(e.message); }
}

// ============================================================
//  MODAL · uno: todo · varios: solo lote
// ============================================================
function abrirModal(ids) {
  const varios = ids.length > 1;
  const reg = varios ? {} : (S.datos.registros.find(x => x.censo_produccion_id === ids[0]) || {});
  const caja = $('#cModal');
  const conUma = S.campos.has('uma');
  // Los conteos que se ven en la tabla: los fijos y los opcionales marcados
  const conteos = CONTEOS.filter(k => visibles().some(c => c.clave === k));

  // Un buscador con sugerencias del servidor: se usa para el lote, el
  // trabajador y la UMA, que funcionan igual (se elige un nombre, viaja el id).
  const buscador = (id, etiq, actual, ayuda) => `
    <div class="mcampo">
      <label for="${id}">${etiq}</label>
      <input id="${id}" list="${id}List" autocomplete="off" placeholder="${esc(actual || 'Escribe para buscar…')}">
      <datalist id="${id}List"></datalist>
      <div class="ayuda" id="${id}Ayuda">${ayuda}</div>
    </div>`;
  const numero = (id, etiq, actual) => `
    <div class="mcampo" style="margin-bottom:12px"><label for="${id}">${esc(etiq)}</label>
      <input type="number" id="${id}" min="0" step="1" placeholder="${actual ?? ''}"></div>`;
  const trabActual = reg.trabajador ? `${reg.trabajador} (${reg.trabajador_codigo})`
                                    : (reg.trabajador_codigo != null ? `(${reg.trabajador_codigo})` : '');

  caja.innerHTML = `
    <div class="modal-fondo" id="cFondo">
      <div class="modal" style="${varios ? '' : 'max-width:700px'}">
        <h3>${varios ? `Cambiar lote a ${ids.length} registros` : 'Corregir registro'}</h3>
        <p class="sub">${varios
          ? 'Con varios registros solo se cambia el lote. La palma y el estado se recalculan solos.'
          : `${esc(reg.fecha ?? '')} ${esc(reg.hora ?? '')} · ${esc(reg.lote ?? '')} L${reg.linea ?? '?'} P${reg.palma ?? '?'}
             · ${esc(trabActual)}. Deja en blanco lo que no quieras cambiar.`}</p>

        ${varios ? buscador('mLote', 'Lote', '', 'Escribe parte del nombre y elige de la lista.') : `
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:0 16px">
            ${buscador('mLote', 'Lote', reg.lote, 'Escribe parte del nombre y elige de la lista.')}
            ${buscador('mTrab', 'Trabajador', trabActual, 'Por nombre o código.')}
          </div>
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:0 16px">
            ${numero('mLinea', 'Línea', reg.linea)}
            ${numero('mPalma', 'Palma', reg.palma)}
            ${conUma ? buscador('mUma', 'UMA', reg.uma || (reg.nut_uma_id ? `UMA ${reg.nut_uma_id}` : 'Sin UMA'),
                                'Código de la UMA; «0» la quita.') : ''}
          </div>
          <div class="ayuda" style="font-size:12px;color:var(--ink-soft);margin:-6px 0 14px">
            Al cambiar lote, línea o palma se vuelve a comprobar si la palma existe.</div>
          <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:0 14px">
            ${conteos.map(k => numero(`mC_${k}`, etiqueta(k), reg[k])).join('')}
          </div>
          <div class="mcampo"><label for="mObs">Observaciones</label>
            <input id="mObs" maxlength="255" placeholder="${esc(reg.observaciones || 'Sin observaciones')}"></div>`}

        <div id="mMsg"></div>
        <div class="macciones">
          <button class="btn btn-ghost" id="mCancelar">Cancelar</button>
          <button class="btn btn-primary" id="mGuardar">Guardar</button>
        </div>
      </div>
    </div>`;

  // Conecta un buscador a su endpoint y devuelve una función que da el id elegido
  const conectar = (id, buscar, claveId, claveNombre, extra = null) => {
    let elegido = null, temp = null, ultima = [];
    const input = $(`#${id}`);
    const marcar = x => {
      elegido = x[claveId];
      $(`#${id}Ayuda`).innerHTML = `<span style="color:var(--palm)">«${esc(x[claveNombre])}» seleccionado.</span>`;
    };
    input.oninput = () => {
      clearTimeout(temp); elegido = null;
      const v = input.value;
      if (!v.trim()) { $(`#${id}Ayuda`).textContent = ''; return; }
      const especial = extra ? extra(v.trim()) : null;
      if (especial) {
        elegido = especial.id;
        $(`#${id}Ayuda`).innerHTML = `<span style="color:var(--palm)">${esc(especial.texto)}</span>`;
        return;
      }
      // Elegido de la lista que ya se mostró: no hace falta volver a buscar
      const yaVisto = ultima.find(x => x[claveNombre] === v);
      if (yaVisto) { marcar(yaVisto); return; }
      temp = setTimeout(async () => {
        try {
          const lista = await buscar(v);
          ultima = lista;
          $(`#${id}List`).innerHTML = lista.slice(0, 40)
            .map(x => `<option value="${esc(x[claveNombre])}"></option>`).join('');
          const exacto = lista.find(x => x[claveNombre] === v);
          if (exacto) {
            marcar(exacto);
          } else {
            $(`#${id}Ayuda`).textContent = lista.length
              ? `${lista.length} coincidencias. Elige una de la lista.` : 'Ninguna coincidencia.';
          }
        } catch { /* sin resultados */ }
      }, 300);
    };
    return () => ({ texto: input.value.trim(), id: elegido });
  };
  const lote = conectar('mLote', async v => (await API.lotes(v)).lotes || [], 'cat_lote_id', 'nombre');
  const trab = varios ? null
    : conectar('mTrab', async v => (await API.trabajadores(v)).trabajadores || [], 'codigo', 'etiqueta');
  const uma = (varios || !conUma) ? null
    : conectar('mUma', async v => (await API.umas(v)).umas || [], 'nut_uma_id', 'codigo',
               v => (v === '0' ? { id: 0, texto: 'El registro quedará sin UMA.' } : null));

  const cerrar = () => { caja.innerHTML = ''; };
  $('#mCancelar').onclick = cerrar;
  $('#cFondo').onclick = e => { if (e.target.id === 'cFondo') cerrar(); };
  $('#mLote').focus();

  const sinEleccion = { texto: '', id: null };
  $('#mGuardar').onclick = async () => {
    const msg = $('#mMsg'), btn = $('#mGuardar');
    const L = lote(), T = trab ? trab() : sinEleccion, U = uma ? uma() : sinEleccion;
    if (L.texto && L.id == null) { msg.innerHTML = `<div class="msg msg-err">Elige un lote de la lista.</div>`; return; }
    if (T.texto && T.id == null) { msg.innerHTML = `<div class="msg msg-err">Elige un trabajador de la lista.</div>`; return; }
    if (U.texto && U.id == null) { msg.innerHTML = `<div class="msg msg-err">Elige una UMA de la lista.</div>`; return; }
    if (varios && L.id == null) { msg.innerHTML = `<div class="msg msg-err">Elige el lote nuevo.</div>`; return; }

    const campos = {};
    if (L.id != null) campos.cat_lote_id = L.id;
    if (!varios) {
      if (T.id != null) campos.trabajador = T.id;
      if (U.id != null) campos.nut_uma_id = U.id;
      const nums = [['linea', '#mLinea'], ['palma', '#mPalma'], ...conteos.map(k => [k, `#mC_${k}`])];
      for (const [clave, sel] of nums) {
        const v = $(sel).value.trim();
        if (v === '') continue;
        if (!/^\d+$/.test(v)) {
          msg.innerHTML = `<div class="msg msg-err">«${esc(clave === 'linea' ? 'Línea' : clave === 'palma' ? 'Palma' : etiqueta(clave))}» debe ser un número entero, sin negativos.</div>`;
          return;
        }
        campos[clave] = Number(v);
      }
      const obs = $('#mObs').value.trim();
      if (obs) campos.observaciones = obs;
      if (!Object.keys(campos).length) {
        msg.innerHTML = `<div class="msg msg-err">No cambiaste ningún campo.</div>`; return;
      }
    }

    btn.disabled = true; btn.textContent = 'Guardando…';
    try {
      const r = varios ? await API.corregirLote(ids, L.id) : await API.corregir(ids[0], campos);
      msg.innerHTML = `<div class="msg msg-ok">${n0(r.corregidos)} registro(s) corregido(s).</div>`;
      S.seleccion.clear();
      setTimeout(async () => { cerrar(); await cargar(); }, 900);
    } catch (e) {
      msg.innerHTML = `<div class="msg msg-err">${esc(e.message)}</div>`;
      btn.disabled = false; btn.textContent = 'Guardar';
    }
  };
}
