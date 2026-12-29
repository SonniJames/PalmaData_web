// ============================================================
// PalmaData · Recorridos · Recorrido trabajadores
//
// Flujo: elegir el tipo de fecha (del recorrido o de actualización),
// la fecha, luego el trabajador — la lista solo trae los que tienen
// recorrido ese día — y solo con los dos elegidos se habilita
// «Consultar recorrido». Nunca se cargan todas las líneas: una a la vez.
//
// El mapa es Leaflet (se carga desde CDN la primera vez que entras) con
// los polígonos de cat_lote de fondo, que se piden una sola vez.
// ============================================================
import { API } from './api.js';

// Leaflet se sirve desde ESTE servidor, no desde internet: en el campo la
// salida a la red no siempre existe, y si la librería no carga no se ve
// nada, ni siquiera los lotes.
const LEAFLET_CSS = '/assets/leaflet/leaflet.css';
const LEAFLET_JS = '/assets/leaflet/leaflet.js';
// El fondo de calles SÍ viene de internet. Si no carga, los tiles quedan en
// blanco pero los lotes y el recorrido se dibujan igual: para ubicarse
// dentro de la plantación, los polígonos son lo que importa.
const TILES = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';

const S = {
  modo: 'fecha',          // 'fecha' (del recorrido) | 'actualiza'
  fecha: '',
  trabajador: '',
  fechas: null,
  trabajadores: [],
  mapa: null, capaPlantacion: null, capaLotes: null, capaRuta: null,
  lotesGeo: null, plantacionGeo: null,
  palmasVisible: false, capaPalmas: null, lienzoPalmas: null, palmasCargando: false,
};

const $ = (s, c = document) => c.querySelector(s);
const n0 = v => (v == null || isNaN(v)) ? '—' : Math.round(v).toLocaleString('es-CO');
const esc = t => String(t ?? '').replace(/[&<>"]/g,
  c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const km = m => (m == null) ? '—' : (m >= 1000 ? (m / 1000).toFixed(2) + ' km' : Math.round(m) + ' m');
const COLORES = ['#d97706', '#2563eb', '#dc2626', '#7c3aed', '#059669', '#db2777'];

// ── Leaflet bajo demanda ──────────────────────────────────────
function cargarLeaflet() {
  if (window.L) return Promise.resolve();
  return new Promise((ok, mal) => {
    if (!document.querySelector(`link[href="${LEAFLET_CSS}"]`)) {
      const css = document.createElement('link');
      css.rel = 'stylesheet'; css.href = LEAFLET_CSS;
      document.head.appendChild(css);
    }
    const js = document.createElement('script');
    js.src = LEAFLET_JS;
    // onload no basta: un proxy puede devolver 200 con un cuerpo vacío y el
    // script "carga" sin definir L. Por eso se comprueba window.L.
    js.onload = () => window.L
      ? ok()
      : mal(new Error('El archivo de Leaflet se descargó pero llegó vacío o incompleto. '
                      + 'Revisa que exista /assets/leaflet/leaflet.js en el servidor.'));
    js.onerror = () => mal(new Error('No se encontró /assets/leaflet/leaflet.js en el servidor. '
                                     + 'Copia la carpeta web/assets/leaflet/ del paquete.'));
    document.head.appendChild(js);
  });
}

// ============================================================
export async function montar(cont) {
  cont.innerHTML = `<div class="cargando">Cargando…</div>`;
  try {
    S.fechas = await API.fechas();
  } catch (e) {
    cont.innerHTML = `<div class="msg msg-err">${esc(e.message)}</div>`;
    return;
  }
  esqueleto(cont);
}

function esqueleto(cont) {
  const estilo = 'padding:8px 11px;border:1.5px solid var(--line);border-radius:var(--radius-sm);font-size:14px';
  cont.innerHTML = `
    <div class="fbar">
      <div class="g"><label for="rModo">Buscar por</label>
        <select id="rModo" style="${estilo}">
          <option value="fecha">Fecha del recorrido</option>
          <option value="actualiza">Fecha de actualización</option>
        </select></div>
      <div class="g"><label for="rFecha" id="rFechaLbl">Fecha del recorrido</label>
        <input type="date" id="rFecha" list="rFechaList" style="${estilo}">
        <datalist id="rFechaList"></datalist></div>
      <div class="g"><label for="rTr">Trabajador</label>
        <input id="rTr" list="rTrList" placeholder="Elige la fecha primero…" autocomplete="off"
               disabled style="min-width:220px;${estilo}">
        <datalist id="rTrList"></datalist></div>
      <div class="sp"></div>
      <button class="btn btn-primary" id="rConsultar" disabled>Consultar recorrido</button>
    </div>

    <div id="rInfo"></div>
    <div id="rTarjetas"></div>
    <div class="card" style="padding:10px">
      <div id="rMapa"></div>
      <div id="rPalmasAviso"></div>
      <p class="sub" style="margin:8px 0 0">La línea punteada clara es el límite de la
        plantación; los polígonos verdes son los lotes activos.
        El recorrido se arma con los puntos que cayeron dentro de la plantación, en
        orden de hora y limpios: sin saltos del GPS y con cada parada en una palma
        vuelta un solo punto. Si el trabajador aparece en dos celulares el mismo día,
        cada celular es un recorrido de otro color. Donde se perdió la señal y el
        trabajador apareció lejos, la línea se corta en vez de trazar una recta.
        El círculo marca el inicio y el cuadrado el final.
        Con el botón 🌴 se muestran u ocultan las palmas del área visible.</p>
    </div>
    <div class="card">
      <h3>Días con recorridos</h3>
      <p class="sub">Haz clic en una fecha para elegirla.</p>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:16px">
        <div>
          <strong style="font-size:13px">Por fecha del recorrido</strong>
          <div class="twrap" style="max-height:260px;margin-top:6px">
            <table class="ft"><thead><tr><th>Fecha</th><th class="num">Trabajadores</th></tr></thead>
            <tbody>${(S.fechas.fechas || []).map(f => `<tr class="rF" data-modo="fecha" data-f="${f.fecha}" style="cursor:pointer">
              <td class="ln">${esc(f.fecha)}</td><td class="num">${n0(f.trabajadores)}</td></tr>`).join('')}</tbody></table>
          </div>
        </div>
        <div>
          <strong style="font-size:13px">Por fecha de actualización (descarga)</strong>
          <div class="twrap" style="max-height:260px;margin-top:6px">
            <table class="ft"><thead><tr><th>Fecha</th><th class="num">Trabajadores</th></tr></thead>
            <tbody>${(S.fechas.actualizaciones || []).map(f => `<tr class="rF" data-modo="actualiza" data-f="${f.fecha}" style="cursor:pointer">
              <td class="ln">${esc(f.fecha)}</td><td class="num">${n0(f.trabajadores)}</td></tr>`).join('')}</tbody></table>
          </div>
        </div>
      </div>
    </div>`;

  llenarFechas();

  $('#rModo').onchange = e => {
    S.modo = e.target.value;
    $('#rFechaLbl').textContent = S.modo === 'fecha' ? 'Fecha del recorrido' : 'Fecha de actualización';
    llenarFechas();
    S.fecha = ''; $('#rFecha').value = '';
    resetTrabajador();
  };
  $('#rFecha').onchange = async e => {
    S.fecha = e.target.value;
    await cargarTrabajadores();
  };
  cont.querySelectorAll('.rF').forEach(tr => {
    tr.onclick = async () => {
      S.modo = tr.dataset.modo; $('#rModo').value = S.modo;
      $('#rFechaLbl').textContent = S.modo === 'fecha' ? 'Fecha del recorrido' : 'Fecha de actualización';
      llenarFechas();
      S.fecha = tr.dataset.f; $('#rFecha').value = S.fecha;
      await cargarTrabajadores();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    };
  });

  // Trabajador: se elige de los que tienen recorrido ese día
  let temp = null;
  const elegirTr = () => {
    const texto = $('#rTr').value.trim().toLowerCase();
    S.trabajador = '';
    if (texto) {
      const exacto = S.trabajadores.find(t => (t.trabajador || '').toLowerCase() === texto);
      const parcial = S.trabajadores.filter(t => (t.trabajador || '').toLowerCase().includes(texto));
      const elegido = exacto || (parcial.length === 1 ? parcial[0] : null);
      if (elegido) S.trabajador = elegido.trabajador_codigo;
    }
    $('#rConsultar').disabled = !(S.fecha && S.trabajador);
  };
  $('#rTr').oninput = () => { clearTimeout(temp); temp = setTimeout(elegirTr, 250); };
  $('#rTr').onchange = () => { clearTimeout(temp); elegirTr(); };

  $('#rConsultar').onclick = consultar;

  iniciarMapa();
}

function llenarFechas() {
  const lista = S.modo === 'fecha' ? (S.fechas.fechas || []) : (S.fechas.actualizaciones || []);
  $('#rFechaList').innerHTML = lista.map(f => `<option value="${f.fecha}"></option>`).join('');
}

function resetTrabajador() {
  S.trabajador = ''; S.trabajadores = [];
  const tr = $('#rTr');
  tr.value = ''; tr.disabled = true; tr.placeholder = 'Elige la fecha primero…';
  $('#rTrList').innerHTML = '';
  $('#rConsultar').disabled = true;
}

async function cargarTrabajadores() {
  resetTrabajador();
  if (!S.fecha) return;
  const tr = $('#rTr');
  tr.placeholder = 'Buscando…';
  try {
    const r = await API.trabajadores(S.modo, S.fecha);
    S.trabajadores = r.trabajadores || [];
    if (!S.trabajadores.length) {
      tr.placeholder = 'Nadie tiene recorrido ese día';
      $('#rInfo').innerHTML = `<div class="msg msg-warn">No hay recorridos para esa fecha.
        Si los puntos ya bajaron del celular, espera a que corra el proceso
        (cada 20 minutos) o revisa la otra fecha.</div>`;
      return;
    }
    $('#rInfo').innerHTML = '';
    tr.disabled = false;
    tr.placeholder = `${S.trabajadores.length} con recorrido — escribe el nombre…`;
    $('#rTrList').innerHTML = S.trabajadores.map(t =>
      `<option value="${esc(t.trabajador || `Sin nombre (${t.trabajador_codigo})`)}">${esc(t.labores || '')} · ${n0(t.puntos)} puntos</option>`).join('');
    tr.focus();
  } catch (e) {
    $('#rInfo').innerHTML = `<div class="msg msg-err">${esc(e.message)}</div>`;
  }
}

// ── Mapa ─────────────────────────────────────────────────────
async function iniciarMapa() {
  const caja = $('#rMapa');
  // TODO el arranque va dentro del try. Antes solo cubría la descarga de la
  // librería, así que si Leaflet no quedaba disponible el `L.map` de abajo
  // reventaba fuera del try y el mapa se quedaba en gris, sin ningún aviso.
  try {
    await cargarLeaflet();

    if (S.mapa) { S.mapa.remove(); S.mapa = null; }
    S.mapa = L.map(caja, { zoomControl: true });

    const capaTiles = L.tileLayer(TILES, { maxZoom: 19, attribution: '© OpenStreetMap' });
    let avisoTiles = false;
    capaTiles.on('tileerror', () => {
      if (avisoTiles) return;
      avisoTiles = true;
      $('#rInfo').innerHTML = `<div class="msg msg-warn">No se pudo cargar el fondo
        de calles (necesita internet). Los lotes y el recorrido se ven igual.</div>`;
    });
    capaTiles.addTo(S.mapa);
    S.mapa.setView([6.9, -73.5], 12);   // se recentra al cargar los lotes

    // El contenedor se mide al crear el mapa. Si en ese momento todavía no
    // tenía su alto definitivo, Leaflet cree que mide 0 y no pinta nada.
    setTimeout(() => S.mapa && S.mapa.invalidateSize(), 200);

    // La plantación va DEBAJO de los lotes y bien clarita: es el contexto,
    // no el protagonista. Los lotes se ven como antes.
    try {
      if (!S.plantacionGeo) S.plantacionGeo = await API.plantacion();
      if (S.plantacionGeo.features && S.plantacionGeo.features.length) {
        S.capaPlantacion = L.geoJSON(S.plantacionGeo, {
          style: { color: '#2f6b46', weight: 1, opacity: .45, dashArray: '4 4',
                   fillColor: '#79b48f', fillOpacity: .06 },
          interactive: false,
        }).addTo(S.mapa);
      }
    } catch { /* sin plantación el mapa sigue sirviendo */ }

    if (!S.lotesGeo) S.lotesGeo = await API.lotes();
    if (!S.lotesGeo.features || !S.lotesGeo.features.length) {
      $('#rInfo').innerHTML = `<div class="msg msg-warn">No hay lotes activos con
        geometría en cat_lote: el mapa sale sin los polígonos de fondo.</div>`;
      return;
    }
    S.capaLotes = L.geoJSON(S.lotesGeo, {
      style: { color: '#2f6b46', weight: 1.2, fillColor: '#79b48f', fillOpacity: .18 },
      onEachFeature: (f, capa) => {
        capa.bindTooltip(f.properties.nombre, { permanent: false, direction: 'center', className: 'lote-etiqueta' });
      },
    }).addTo(S.mapa);
    S.mapa.addControl(botonPalmas());
    // Al mover o hacer zoom se piden las palmas del área nueva. El retardo
    // evita disparar una consulta por cada cuadro de la animación.
    let tempPalmas = null;
    S.mapa.on('moveend zoomend', () => {
      if (!S.palmasVisible) return;
      clearTimeout(tempPalmas);
      tempPalmas = setTimeout(cargarPalmas, 400);
    });

    // Encuadre: la plantación completa si existe, si no los lotes
    const b = (S.capaPlantacion && S.capaPlantacion.getBounds().isValid())
      ? S.capaPlantacion.getBounds() : S.capaLotes.getBounds();
    if (b.isValid()) S.mapa.fitBounds(b, { padding: [10, 10] });
  } catch (e) {
    caja.innerHTML = `<div class="msg msg-err" style="margin:14px">
      No se pudo iniciar el mapa: ${esc(e.message)}</div>`;
  }
}

// ============================================================
//  CAPA DE PALMAS
//
//  Son ~300.000 en la plantación: mandarlas todas serían 34 MB y ningún
//  navegador dibuja 300.000 marcadores. Por eso se piden SOLO las del
//  rectángulo visible, y se vuelven a pedir al mover o hacer zoom.
//  Se dibujan sobre un lienzo (canvas) en vez de crear un elemento por
//  palma: con miles de puntos es la diferencia entre fluido y trabado.
// ============================================================
const ZOOM_MIN_PALMAS = 14;   // más lejos que esto, el área abarca demasiadas

function botonPalmas() {
  const Boton = L.Control.extend({
    options: { position: 'topleft' },
    onAdd() {
      const a = L.DomUtil.create('a', 'leaflet-bar');
      a.href = '#';
      a.title = 'Mostrar u ocultar las palmas';
      a.setAttribute('role', 'button');
      Object.assign(a.style, {
        width: '30px', height: '30px', lineHeight: '30px',
        textAlign: 'center', fontSize: '17px', background: '#fff',
        display: 'block', textDecoration: 'none',
      });
      a.innerHTML = '🌴';
      L.DomEvent.on(a, 'click', L.DomEvent.stop).on(a, 'click', () => {
        S.palmasVisible = !S.palmasVisible;
        a.style.background = S.palmasVisible ? '#cfe3d6' : '#fff';
        if (S.palmasVisible) {
          cargarPalmas();
        } else {
          if (S.capaPalmas) { S.capaPalmas.clearLayers(); }
          $('#rPalmasAviso').innerHTML = '';
        }
      });
      return a;
    },
  });
  return new Boton();
}

async function cargarPalmas() {
  if (!S.palmasVisible || !S.mapa || S.palmasCargando) return;
  const aviso = $('#rPalmasAviso');

  if (S.mapa.getZoom() < ZOOM_MIN_PALMAS) {
    if (S.capaPalmas) S.capaPalmas.clearLayers();
    aviso.innerHTML = `<div class="msg msg-warn">Acerca el mapa para ver las palmas:
      desde esta altura serían demasiadas.</div>`;
    return;
  }

  S.palmasCargando = true;
  aviso.innerHTML = `<div class="cargando" style="padding:8px">Cargando palmas…</div>`;
  try {
    const b = S.mapa.getBounds();
    const r = await API.palmas({
      oeste: b.getWest(), sur: b.getSouth(), este: b.getEast(), norte: b.getNorth(),
    });

    if (!S.capaPalmas) {
      S.lienzoPalmas = L.canvas({ padding: .3 });
      S.capaPalmas = L.layerGroup().addTo(S.mapa);
    }
    S.capaPalmas.clearLayers();

    // El arreglo viene plano: [lon, lat, lon, lat, ...]
    const c = r.coordenadas;
    for (let i = 0; i < c.length; i += 2) {
      S.capaPalmas.addLayer(L.circleMarker([c[i + 1], c[i]], {
        renderer: S.lienzoPalmas, radius: 1.7,
        color: '#1f6b3a', weight: 0, fillColor: '#1f6b3a', fillOpacity: .55,
        interactive: false,
      }));
    }

    aviso.innerHTML = r.truncado
      ? `<div class="msg msg-warn">Se muestran ${n0(r.total)} palmas, pero hay más
         en esta vista. Acerca el mapa para verlas todas.</div>`
      : '';
  } catch (e) {
    aviso.innerHTML = `<div class="msg msg-err">No se pudieron cargar las palmas:
      ${esc(e.message)}</div>`;
  } finally {
    S.palmasCargando = false;
  }
}

async function consultar() {
  if (!(S.fecha && S.trabajador)) return;
  const btn = $('#rConsultar');
  btn.disabled = true; btn.textContent = 'Consultando…';
  $('#rInfo').innerHTML = '';
  try {
    const r = await API.recorrido(S.trabajador, S.modo, S.fecha);
    pintar(r.recorridos);
  } catch (e) {
    $('#rInfo').innerHTML = `<div class="msg msg-err">${esc(e.message)}</div>`;
    $('#rTarjetas').innerHTML = '';
    if (S.capaRuta) { S.capaRuta.remove(); S.capaRuta = null; }
  } finally {
    btn.disabled = false; btn.textContent = 'Consultar recorrido';
  }
}

function pintar(fc) {
  if (!S.mapa) return;
  if (S.capaRuta) { S.capaRuta.remove(); S.capaRuta = null; }

  S.capaRuta = L.featureGroup().addTo(S.mapa);
  const tarjetas = [];

  fc.features.forEach((f, i) => {
    const p = f.properties;
    const color = COLORES[i % COLORES.length];
    const linea = L.geoJSON(f, { style: { color, weight: 3.5, opacity: .9 } });
    const celular = p.id_equipo ? `Celular ${p.id_equipo}` : '';
    linea.bindPopup(`<strong>${esc(p.trabajador ?? '')}</strong>${celular ? ` · ${esc(celular)}` : ''}<br>${esc(p.fecha)} ·
      ${esc(p.horaini ?? '')}–${esc(p.horafin ?? '')}<br>${esc(p.labores ?? '—')}`);
    S.capaRuta.addLayer(linea);

    // inicio y fin. La línea puede venir en tramos (MultiLineString) cuando
    // se cortó por un salto o una pausa larga: inicio del primero, fin del último.
    const g = f.geometry || {};
    const tramos = g.type === 'MultiLineString' ? (g.coordinates || []).filter(t => t && t.length)
                 : g.type === 'LineString' ? [g.coordinates || []] : [];
    if (tramos.length && tramos[0].length) {
      const ultimo = tramos[tramos.length - 1];
      const ini = tramos[0][0], fin = ultimo[ultimo.length - 1];
      S.capaRuta.addLayer(L.circleMarker([ini[1], ini[0]], { radius: 6, color, fillColor: '#fff', fillOpacity: 1, weight: 3 })
        .bindTooltip(`Inicio ${esc(p.horaini ?? '')}`));
      S.capaRuta.addLayer(L.marker([fin[1], fin[0]], {
        icon: L.divIcon({ className: '', html: `<div style="width:12px;height:12px;background:${color};border:2px solid #fff;box-shadow:0 0 0 1px ${color}"></div>`, iconSize: [12, 12], iconAnchor: [6, 6] }),
      }).bindTooltip(`Fin ${esc(p.horafin ?? '')}`));
    }

    tarjetas.push(`
      <div class="card" style="border-left:5px solid ${color}">
        <div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;align-items:baseline">
          <h3 style="margin:0">${esc(p.trabajador ?? `Trabajador ${p.trabajador_codigo}`)}${celular
            ? ` <span style="font-size:13px;font-weight:600;color:${color};margin-left:6px">· ${esc(celular)}</span>` : ''}</h3>
          <span class="sub" style="margin:0">Recorrido del ${esc(p.fecha)} · descargado el ${esc(p.fecha_actualizacion ?? '—')}</span>
        </div>
        <div class="rTarjetas">
          <div class="rTarjeta"><div class="l">Labor</div>
            <div class="v">${esc(p.labores ?? '—')}</div></div>
          <div class="rTarjeta"><div class="l">Fertilizante</div>
            <div class="v">${esc(p.fertilizantes ?? '—')}</div></div>
          <div class="rTarjeta"><div class="l">Horario</div>
            <div class="v">${esc(p.horaini ?? '—')} – ${esc(p.horafin ?? '—')}</div></div>
          <div class="rTarjeta"><div class="l">Puntos en lotes</div>
            <div class="v">${n0(p.puntos)}</div></div>
          <div class="rTarjeta"><div class="l">Distancia recorrida</div>
            <div class="v">${km(p.distancia_m)}</div></div>
        </div>
      </div>`);
  });

  $('#rTarjetas').innerHTML = tarjetas.join('');
  const b = S.capaRuta.getBounds();
  if (b.isValid()) S.mapa.fitBounds(b, { padding: [30, 30], maxZoom: 17 });
  $('#rMapa').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}
