// ============================================================
// PalmaData · Clima · Gráficas en SVG
//
// Sin librerías, como el resto de la web. Dos tipos:
//   grafica()  eje X por categorías (días, semanas, meses u horas) con
//              barras, líneas, áreas y bandas de mínimo a máximo
//   rosa()     rosa de vientos
// Al pasar el mouse sobre una columna se ven todos sus valores.
// ============================================================
const esc = t => String(t ?? '').replace(/[&<>"]/g,
  c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const ok = v => v != null && v !== '' && !isNaN(v);
const fmt = (v, dec) => !ok(v) ? '—'
  : Number(v).toLocaleString('es-CO', { minimumFractionDigits: dec, maximumFractionDigits: dec });

// Divisiones «redondas» para el eje Y
function escala(min, max, n = 5) {
  if (!isFinite(min) || !isFinite(max)) { min = 0; max = 1; }
  if (min === 0 && max === 0) max = 1;               // todo en cero (sin lluvia): eje 0 a 1
  if (min === max) { const d = Math.abs(min) || 1; min -= d * 0.5; max += d * 0.5; }
  const bruto = (max - min) / n;
  const mag = Math.pow(10, Math.floor(Math.log10(bruto)));
  const paso = [1, 2, 2.5, 5, 10].map(m => m * mag).find(p => p >= bruto) || bruto;
  const a = Math.floor(min / paso) * paso;
  const b = Math.ceil(max / paso) * paso;
  const marcas = [];
  for (let v = a; v <= b + paso / 2; v += paso) marcas.push(+v.toFixed(10));
  // Tantos decimales como tenga el paso (0,25 -> 2; 0,005 -> 3)
  const dec = Math.min(3, (String(+paso.toFixed(10)).split('.')[1] || '').length);
  return { min: a, max: b, marcas, dec };
}

/**
 * @param {object} o
 *   etiquetas  textos del eje X (uno por columna)
 *   detalle    texto largo de cada columna para el recuadro (opcional)
 *   series     [{ nombre, tipo: 'barra'|'linea'|'area'|'banda', valores,
 *                 min, max (solo banda), color, dec, punteada }]
 *   unidad     unidad del eje Y
 *   alto       alto en píxeles del dibujo (el ancho se ajusta solo)
 *   cero       incluir el 0 en el eje Y
 */
export function grafica(o) {
  // Se dibuja al ancho real de la tarjeta: así el texto queda a su tamaño
  // y no se encoge cuando la gráfica es angosta.
  const W = Math.max(280, Math.round(o.ancho || 760)), H = o.alto || 250;
  const m = { l: 50, r: 14, t: 26, b: 30 };
  const n = o.etiquetas.length;
  if (!n) return `<div class="vacio" style="padding:30px">Sin datos para graficar.</div>`;

  // Rango del eje Y con todo lo que se dibuja
  let lo = Infinity, hi = -Infinity;
  for (const s of o.series) {
    const vals = s.tipo === 'banda' ? [...(s.min || []), ...(s.max || [])] : s.valores;
    for (const v of vals) if (ok(v)) { lo = Math.min(lo, +v); hi = Math.max(hi, +v); }
  }
  if (o.cero || o.series.some(s => s.tipo === 'barra' || s.tipo === 'area')) {
    lo = Math.min(lo, 0); hi = Math.max(hi, 0);
  }
  if (!isFinite(lo)) { lo = 0; hi = 1; }
  const E = escala(lo, hi);
  const ancho = W - m.l - m.r, altoU = H - m.t - m.b;
  const bw = ancho / n;
  const X = i => m.l + bw * (i + 0.5);
  const Y = v => m.t + altoU * (1 - (v - E.min) / (E.max - E.min || 1));
  const y0 = Y(Math.max(E.min, Math.min(E.max, 0)));

  let svg = '';
  // Rejilla y eje Y
  for (const t of E.marcas) {
    const y = Y(t);
    svg += `<line x1="${m.l}" x2="${W - m.r}" y1="${y}" y2="${y}" class="g${t === 0 ? ' g0' : ''}"/>`;
    svg += `<text x="${m.l - 7}" y="${y + 4}" text-anchor="end">${fmt(t, E.dec)}</text>`;
  }
  // La unidad va arriba del eje, sin pisar el primer número
  if (o.unidad) svg += `<text x="${m.l - 7}" y="${m.t - 13}" text-anchor="end" class="un">${esc(o.unidad)}</text>`;

  // Eje X: tantas etiquetas como quepan (unos 52 píxeles cada una)
  const caben = Math.max(3, Math.floor(ancho / 52));
  const cada = Math.max(1, Math.ceil(n / caben));
  o.etiquetas.forEach((e, i) => {
    if (i % cada === 0) {
      svg += `<text x="${X(i)}" y="${H - m.b + 17}" text-anchor="middle">${esc(e)}</text>`;
    }
  });

  // Bandas y áreas primero (quedan al fondo), luego barras, luego líneas
  const orden = { banda: 0, area: 1, barra: 2, linea: 3 };
  const barras = o.series.filter(s => s.tipo === 'barra');
  const series = [...o.series].sort((a, b) => orden[a.tipo] - orden[b.tipo]);

  for (const s of series) {
    if (s.tipo === 'banda') {
      // Un polígono por tramo continuo (sin huecos)
      let tramo = [];
      const cerrar = () => {
        if (tramo.length > 1) {
          const arriba = tramo.map(i => `${X(i)},${Y(s.max[i])}`);
          const abajo = tramo.slice().reverse().map(i => `${X(i)},${Y(s.min[i])}`);
          svg += `<polygon points="${arriba.concat(abajo).join(' ')}" fill="${s.color}" opacity=".22"/>`;
        } else if (tramo.length === 1) {
          const i = tramo[0];
          svg += `<line x1="${X(i)}" x2="${X(i)}" y1="${Y(s.max[i])}" y2="${Y(s.min[i])}"
                   stroke="${s.color}" stroke-width="6" opacity=".25"/>`;
        }
        tramo = [];
      };
      for (let i = 0; i < n; i++) (ok(s.min[i]) && ok(s.max[i])) ? tramo.push(i) : cerrar();
      cerrar();
    } else if (s.tipo === 'barra') {
      const k = barras.length, j = barras.indexOf(s);
      const g = Math.min(bw * 0.72, 46), w = g / k;
      s.valores.forEach((v, i) => {
        if (!ok(v)) return;
        const x = X(i) - g / 2 + j * w;
        const y = Y(+v);
        svg += `<rect x="${x}" y="${Math.min(y, y0)}" width="${Math.max(w - 1, 1)}"
                 height="${Math.max(Math.abs(y0 - y), +v === 0 ? 0 : 1)}" rx="2" fill="${s.color}"/>`;
      });
    } else {
      // Línea o área: se corta donde no hay dato
      let d = '', abierto = false, puntos = [];
      s.valores.forEach((v, i) => {
        if (!ok(v)) { abierto = false; return; }
        d += `${abierto ? 'L' : 'M'}${X(i)},${Y(+v)}`;
        abierto = true;
        puntos.push(i);
      });
      if (s.tipo === 'area' && puntos.length) {
        // Relleno hasta el cero, tramo por tramo
        let tramo = [];
        const cerrar = () => {
          if (tramo.length) {
            const p = tramo.map(i => `${X(i)},${Y(+s.valores[i])}`).join(' ');
            svg += `<polygon points="${X(tramo[0])},${y0} ${p} ${X(tramo[tramo.length - 1])},${y0}"
                     fill="${s.color}" opacity=".18"/>`;
          }
          tramo = [];
        };
        s.valores.forEach((v, i) => ok(v) ? tramo.push(i) : cerrar());
        cerrar();
      }
      svg += `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="${s.grosor || 2.2}"
               stroke-linejoin="round" stroke-linecap="round"${s.punteada ? ' stroke-dasharray="5 4"' : ''}/>`;
      if (n <= 45 && !s.sinPuntos) {
        for (const i of puntos) {
          svg += `<circle cx="${X(i)}" cy="${Y(+s.valores[i])}" r="${n <= 16 ? 3.2 : 2.3}" fill="${s.color}"/>`;
        }
      }
    }
  }

  // Columnas invisibles para el recuadro al pasar el mouse
  for (let i = 0; i < n; i++) {
    const lineas = [o.detalle?.[i] || o.etiquetas[i]];
    for (const s of o.series) {
      const u = s.unidad ?? o.unidad ?? '';
      if (s.tipo === 'banda') {
        lineas.push(`${s.nombre}: ${fmt(s.min[i], s.dec ?? 1)} a ${fmt(s.max[i], s.dec ?? 1)} ${u}`);
      } else {
        lineas.push(`${s.nombre}: ${fmt(s.valores[i], s.dec ?? 1)} ${u}`);
      }
    }
    if (o.extra) for (const e of o.extra(i)) lineas.push(e);
    svg += `<rect class="hov" x="${m.l + bw * i}" y="${m.t}" width="${bw}" height="${altoU}">
             <title>${esc(lineas.join('\n'))}</title></rect>`;
  }

  const leyenda = o.series.filter(s => s.nombre).map(s => `<span>
      <i style="background:${s.color};${s.tipo === 'banda' ? 'opacity:.35;' : ''}${
        s.tipo === 'linea' || s.tipo === 'area' ? 'height:3px;vertical-align:3px;width:16px;' : ''}"></i>${esc(s.nombre)}</span>`).join('');

  return `<svg class="chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet"
            role="img">${svg}</svg>
          ${leyenda ? `<div class="leg">${leyenda}</div>` : ''}`;
}


// ─── Rosa de vientos ─────────────────────────────────────────────────────────

const RUMBOS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE',
                'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
// En español el oeste es O
const RUMBOS_ES = RUMBOS.map(r => r.replace(/W/g, 'O'));
export const COLORES_VIENTO = ['#c7e9c0', '#74c476', '#31a354', '#e6a817', '#e0651a'];

/**
 * @param {object} datos  {direcciones:[{dir, c0..c4, total}], total_min, calma_min}
 * @param {Array} clases  [{desde, hasta}] en m/s
 */
export function rosa(datos, clases) {
  const S = 360, c = S / 2, R = 150;
  const total = +datos.total_min || 0;
  const porDir = Object.fromEntries((datos.direcciones || []).map(d => [d.dir, d]));
  const pct = (v) => total ? 100 * (+v || 0) / total : 0;

  const totales = RUMBOS.map(r => pct(porDir[r]?.total));
  const maxPct = Math.max(...totales, 0);
  if (!total || !maxPct) {
    return `<div class="vacio" style="padding:30px">Sin datos de dirección del viento en
      estas fechas: la estación estuvo en calma o sin anemómetro.</div>`;
  }
  const E = escala(0, maxPct, 4);
  const r = v => R * Math.sqrt(v / E.max);          // área proporcional al porcentaje

  let svg = '';
  for (const t of E.marcas.slice(1)) {
    svg += `<circle cx="${c}" cy="${c}" r="${r(t)}" class="g"/>`;
    svg += `<text x="${c + 3}" y="${c - r(t) - 3}" class="un">${fmt(t, E.dec)} %</text>`;
  }
  RUMBOS.forEach((_, i) => {
    const a = (i * 22.5 - 90) * Math.PI / 180;
    svg += `<line x1="${c}" y1="${c}" x2="${c + R * Math.cos(a)}" y2="${c + R * Math.sin(a)}" class="g"/>`;
  });

  const sector = (i, r0, r1) => {
    const a0 = (i * 22.5 - 90 - 9) * Math.PI / 180, a1 = (i * 22.5 - 90 + 9) * Math.PI / 180;
    const p = (rr, a) => `${c + rr * Math.cos(a)},${c + rr * Math.sin(a)}`;
    return `M${p(r0, a0)} L${p(r1, a0)} A${r1},${r1} 0 0 1 ${p(r1, a1)} L${p(r0, a1)}`
         + (r0 > 0 ? ` A${r0},${r0} 0 0 0 ${p(r0, a0)}` : '') + 'Z';
  };

  RUMBOS.forEach((rumbo, i) => {
    const d = porDir[rumbo];
    if (!d) return;
    let acum = 0;
    const lineas = [`${RUMBOS_ES[i]}: ${fmt(pct(d.total), 1)} % del tiempo`];
    clases.forEach((cl, k) => {
      const v = pct(d['c' + k]);
      if (v <= 0) return;
      svg += `<path d="${sector(i, r(acum), r(acum + v))}" fill="${COLORES_VIENTO[k]}"
               stroke="#fff" stroke-width=".8"/>`;
      acum += v;
      lineas.push(`  ${rangoTexto(cl)}: ${fmt(v, 1)} %`);
    });
    svg += `<path d="${sector(i, 0, Math.max(r(acum), 14))}" class="hov"><title>${esc(lineas.join('\n'))}</title></path>`;
  });

  ['N', 'E', 'S', 'O'].forEach((t, k) => {
    const a = (k * 90 - 90) * Math.PI / 180;
    svg += `<text x="${c + (R + 14) * Math.cos(a)}" y="${c + (R + 14) * Math.sin(a) + 4}"
             text-anchor="middle" class="v">${t}</text>`;
  });

  const leyenda = clases.map((cl, k) =>
    `<span><i style="background:${COLORES_VIENTO[k]}"></i>${rangoTexto(cl)}</span>`).join('');
  return `<svg class="chart rosa" viewBox="-20 -20 ${S + 40} ${S + 40}" role="img">${svg}</svg>
          <div class="leg" style="justify-content:center">${leyenda}</div>`;
}

export function rangoTexto(cl) {
  const f = v => String(v).replace('.', ',');
  return cl.hasta == null ? `${f(cl.desde)} m/s o más` : `${f(cl.desde)} a ${f(cl.hasta)} m/s`;
}
