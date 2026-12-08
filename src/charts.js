// Small SVG charts that follow the light/dark theme colours.
import { esc } from './util.js';

const W = 340;

export function lineChart(pts, { h = 170, fmt = v => String(Math.round(v)), date = t => new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) } = {}) {
  if (!pts.length) return '<div class="chart-empty">No data yet</div>';
  if (pts.length === 1) pts = [{ x: pts[0].x - 864e5, y: pts[0].y }, pts[0]];
  const pl = 8, pr = 8, pt = 22, pb = 22;
  const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
  let x0 = Math.min(...xs), x1 = Math.max(...xs); if (x1 === x0) x1 = x0 + 1;
  let y0 = Math.min(...ys), y1 = Math.max(...ys);
  const padY = (y1 - y0) * 0.15 || Math.max(1, y1 * 0.1);
  y0 -= padY; y1 += padY;
  const X = x => pl + (x - x0) / (x1 - x0) * (W - pl - pr);
  const Y = y => pt + (1 - (y - y0) / (y1 - y0)) * (h - pt - pb);
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${X(p.x).toFixed(1)},${Y(p.y).toFixed(1)}`).join('');
  const area = `${d}L${X(pts[pts.length - 1].x).toFixed(1)},${h - pb}L${X(pts[0].x).toFixed(1)},${h - pb}Z`;
  const maxI = ys.indexOf(Math.max(...ys));
  const last = pts[pts.length - 1];
  const id = 'g' + Math.random().toString(36).slice(2, 7);
  const grid = [0.25, 0.5, 0.75].map(f => `<line x1="${pl}" x2="${W - pr}" y1="${pt + f * (h - pt - pb)}" y2="${pt + f * (h - pt - pb)}" class="grid"/>`).join('');
  return `<svg class="chart" viewBox="0 0 ${W} ${h}" preserveAspectRatio="none">
    <defs><linearGradient id="${id}" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="var(--acc)" stop-opacity=".35"/><stop offset="1" stop-color="var(--acc)" stop-opacity="0"/></linearGradient></defs>
    ${grid}
    <path d="${area}" fill="url(#${id})"/>
    <path d="${d}" class="line"/>
    ${pts.length <= 40 ? pts.map(p => `<circle cx="${X(p.x).toFixed(1)}" cy="${Y(p.y).toFixed(1)}" r="2.6" class="dot"/>`).join('') : ''}
    <circle cx="${X(last.x).toFixed(1)}" cy="${Y(last.y).toFixed(1)}" r="4.5" class="dot big"/>
    <text x="${Math.min(W - 40, Math.max(30, X(pts[maxI].x))).toFixed(1)}" y="${Math.max(12, Y(pts[maxI].y) - 9).toFixed(1)}" class="lbl" text-anchor="middle">${esc(fmt(pts[maxI].y))}</text>
    <text x="${pl}" y="${h - 5}" class="axis">${esc(date(x0))}</text>
    <text x="${W - pr}" y="${h - 5}" class="axis" text-anchor="end">${esc(date(x1))}</text>
  </svg>`;
}

export function barChart(items, { h = 150, fmt = v => String(Math.round(v)), hi = -1 } = {}) {
  if (!items.length) return '<div class="chart-empty">No data yet</div>';
  const pt = 18, pb = 20, n = items.length, gap = 6;
  const bw = (W - gap * (n - 1)) / n;
  const max = Math.max(1, ...items.map(i => i.v));
  return `<svg class="chart" viewBox="0 0 ${W} ${h}" preserveAspectRatio="none">
    ${items.map((it, i) => {
      const bh = Math.max(it.v ? 3 : 0, it.v / max * (h - pt - pb));
      const x = i * (bw + gap), y = h - pb - bh;
      return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" rx="4" class="bar ${i === (hi < 0 ? n - 1 : hi) ? 'on' : ''}"/>
        ${it.v ? `<text x="${(x + bw / 2).toFixed(1)}" y="${(y - 5).toFixed(1)}" class="lbl" text-anchor="middle">${esc(fmt(it.v))}</text>` : ''}
        <text x="${(x + bw / 2).toFixed(1)}" y="${h - 5}" class="axis" text-anchor="middle">${esc(it.label)}</text>`;
    }).join('')}
  </svg>`;
}

export function hbars(items, { fmt = v => String(v) } = {}) {
  if (!items.length) return '<div class="chart-empty">No sets logged in the last 30 days</div>';
  const max = Math.max(...items.map(i => i[1]));
  return `<div class="hbars">${items.map(([k, v]) => `<div class="hbar"><span class="k">${esc(k)}</span><span class="track"><span style="width:${(v / max * 100).toFixed(1)}%"></span></span><span class="v">${esc(fmt(v))}</span></div>`).join('')}</div>`;
}
