// Small SVG chart builders. Each returns an SVG string; tooltips use data-tip attributes
// that app.js wires to one shared tooltip element.

export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export const BUYER_VAR = { PE: "var(--pe)", Pension: "var(--pension)", Infrastructure: "var(--infra)" };
export const BUYER_LABEL = { PE: "Private equity", Pension: "Pension fund", Infrastructure: "Infrastructure fund" };
const pct = (x, d = 0) => (x == null || isNaN(x) ? "–" : (x * 100).toFixed(d) + "%");

/* ---------- the radar (hero) ---------- */
export function radar(companies, { size = 640, labelTop = 5, margin = 64, compact = false } = {}) {
  const c = size / 2, R = size / 2 - margin;
  const secBoxes = [];
  const bySector = new Map();
  for (const co of companies) {
    if (!bySector.has(co.sector)) bySector.set(co.sector, []);
    bySector.get(co.sector).push(co);
  }
  const sectors = [...bySector.entries()].sort((a, b) => b[1].length - a[1].length);
  const total = companies.length, gap = 0.035;
  const span = 2 * Math.PI - gap * sectors.length;
  const rOf = (s) => R * Math.min(1, Math.max(0.06, (100 - s) / 100));
  const placed = [];
  const overlaps = (b) => placed.some((p) => !(b.x2 < p.x1 || b.x1 > p.x2 || b.y2 < p.y1 || b.y1 > p.y2));
  const maxEv = Math.max(...companies.map((d) => d.ev_cad_m || 0));
  const dotR = (ev) => 3 + 5.5 * Math.sqrt(Math.max(ev || 0, 0) / maxEv);
  let a0 = -Math.PI / 2, parts = [], labels = [], seps = [], blips = [];
  const ranked = [...companies].sort((a, b) => a.rank - b.rank).slice(0, labelTop).map((d) => d.ticker);
  for (const [sector, list] of sectors) {
    const w = span * (list.length / total);
    seps.push(a0 - gap / 2);
    const mid = a0 + w / 2;
    const anchor = Math.abs(Math.cos(mid)) < 0.25 ? "middle" : Math.cos(mid) > 0 ? "start" : "end";
    const tw = sector.length * (compact ? 6 : 7) + 6;
    for (const push of [18, 34, 50, 66]) {
      const lx = c + (R + push) * Math.cos(mid), ly = c + (R + push) * Math.sin(mid);
      const x1 = anchor === "start" ? lx : anchor === "end" ? lx - tw : lx - tw / 2;
      const box = { x1, x2: x1 + tw, y1: ly - 9, y2: ly + 9 };
      if (!secBoxes.some((p) => !(box.x2 < p.x1 || box.x1 > p.x2 || box.y2 < p.y1 || box.y1 > p.y2)) || push === 66) {
        secBoxes.push(box);
        labels.push(`<text x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="${anchor}" dominant-baseline="middle" class="r-sector">${esc(sector)}</text>`);
        break;
      }
    }
    const sorted = [...list].sort((a, b) => a.name.localeCompare(b.name));
    sorted.forEach((d, i) => {
      const ang = a0 + w * (i + 0.5) / sorted.length;
      const r = rOf(d.score);
      const x = c + r * Math.cos(ang), y = c + r * Math.sin(ang);
      const delay = (((ang + Math.PI / 2) / (2 * Math.PI)) * 1.6).toFixed(2);
      const tip = `<b>${esc(d.name)}</b> (${esc(d.ticker)})<br>Score ${d.score.toFixed(0)}, rank ${d.rank} of ${total}<br>Best-fit buyer: ${esc(BUYER_LABEL[d.best_buyer] || "–")}`;
      blips.push(`<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${dotR(d.ev_cad_m).toFixed(1)}" fill="${BUYER_VAR[d.best_buyer] || "var(--ink-3)"}" stroke="var(--radar-bg)" stroke-width="1.5" style="animation-delay:${delay}s" data-ticker="${esc(d.ticker)}" data-tip="${esc(tip)}" tabindex="0" role="link" aria-label="${esc(d.name)}, score ${d.score.toFixed(0)}"></circle>`);
      if (ranked.includes(d.ticker)) {
        const tw = d.short.length * 7.2 + 4, pr = Math.cos(ang) >= 0;
        const opts = [[pr, 0], [!pr, 0], [pr, -15], [pr, 15], [!pr, -15], [!pr, 15]];
        for (const [right, dy] of opts) {
          const tx = x + (right ? 9 : -9), ty = y + 4 + dy;
          const box = { x1: right ? tx : tx - tw, x2: right ? tx + tw : tx, y1: ty - 11, y2: ty + 3 };
          if (!overlaps(box) || dy === 15 && right !== pr) {
            placed.push(box);
            parts.push(`<text x="${tx.toFixed(1)}" y="${ty.toFixed(1)}" text-anchor="${right ? "start" : "end"}" class="r-name">${esc(d.short)}</text>`);
            break;
          }
        }
      }
    });
    a0 += w + gap;
  }
  const rings = (compact ? [80, 40] : [80, 60, 40, 20]).map((s) => `<circle cx="${c}" cy="${c}" r="${rOf(s).toFixed(1)}" class="r-ring"/>` +
    `<text x="${(c + 4).toFixed(1)}" y="${(c - rOf(s) + 13).toFixed(1)}" class="r-ringlab">${s}</text>`).join("");
  const sepLines = seps.map((a) => `<line x1="${c}" y1="${c}" x2="${(c + R * Math.cos(a)).toFixed(1)}" y2="${(c + R * Math.sin(a)).toFixed(1)}" class="r-sep"/>`).join("");
  const sweepPath = `M0,0 L${R},0 A${R},${R} 0 0,0 ${(R * Math.cos(-0.5)).toFixed(1)},${(R * Math.sin(-0.5)).toFixed(1)} Z`;
  return `<svg viewBox="0 0 ${size} ${size}" role="img" aria-label="Radar of ${total} TSX companies: closer to the centre means a higher take-private score.">
  <style>.r-ring{fill:none;stroke:var(--radar-ring);stroke-width:1}.r-sep{stroke:var(--radar-ring);stroke-width:1}.r-ringlab{font:500 11px var(--body);fill:var(--ink-3)}.r-sector{font:500 ${compact ? 11 : 12.5}px var(--body);fill:var(--ink-2)}.r-name{font:600 12.5px var(--body);fill:var(--ink);paint-order:stroke;stroke:var(--radar-bg);stroke-width:3px}</style>
  <circle cx="${c}" cy="${c}" r="${R}" fill="var(--radar-bg)"/>
  ${rings}${sepLines}
  <g transform="translate(${c},${c})"><g class="sweep-arm" style="opacity:0"><path d="${sweepPath}" fill="var(--sweep)"/></g></g>
  <g class="blips">${blips.join("")}</g>${parts.join("")}${labels.join("")}
  <circle cx="${c}" cy="${c}" r="3" fill="var(--ink)"/>
</svg>`;
}

/* ---------- Monte Carlo IRR histogram ---------- */
export function histogram(mc, hurdle, { w = 640, h = 230 } = {}) {
  const m = { l: 12, r: 12, t: 24, b: 34 };
  const iw = w - m.l - m.r, ih = h - m.t - m.b;
  const edges = mc.hist_edges, counts = mc.hist_counts;
  const lo = edges[0], hi = edges[edges.length - 1];
  const x = (v) => m.l + ((v - lo) / (hi - lo)) * iw;
  const maxC = Math.max(...counts, 1);
  const y = (v) => m.t + ih - (v / maxC) * ih;
  const n = counts.reduce((a, b) => a + b, 0);
  let bars = "";
  counts.forEach((cnt, i) => {
    const x0 = x(edges[i]) + 1, x1 = x(edges[i + 1]) - 1, mid = (edges[i] + edges[i + 1]) / 2;
    const fill = mid < 0 ? "var(--ink-3)" : mid < hurdle ? "var(--c-profile)" : "var(--c-lbo)";
    const hh = Math.max(0, m.t + ih - y(cnt));
    const lab = i === 0 ? `below ${pct(edges[1])}, including losing the whole investment` : i === counts.length - 1 ? `above ${pct(edges[i])}` : `${pct(edges[i])} to ${pct(edges[i + 1])}`;
    bars += `<rect x="${x0.toFixed(1)}" y="${y(cnt).toFixed(1)}" width="${Math.max(0, x1 - x0).toFixed(1)}" height="${hh.toFixed(1)}" rx="${hh > 4 ? 2 : 0}" fill="${fill}" data-tip="${esc(`IRR ${lab}: ${pct(cnt / n, 1)} of scenarios`)}"/>`;
  });
  const ticks = [-0.4, -0.2, 0, 0.2, 0.4, 0.6].map((t) => `<line x1="${x(t)}" x2="${x(t)}" y1="${m.t + ih}" y2="${m.t + ih + 5}" stroke="var(--rule-strong)"/><text x="${x(t)}" y="${m.t + ih + 20}" text-anchor="middle" class="h-ax">${pct(t)}</text>`).join("");
  const hx = x(Math.min(Math.max(hurdle, lo), hi));
  return `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Distribution of equity IRR across ${n} simulated scenarios.">
  <style>.h-ax{font:500 12px var(--body);fill:var(--ink-2)}.h-lab{font:600 12.5px var(--body);fill:var(--ink)}</style>
  <line x1="${m.l}" x2="${m.l + iw}" y1="${m.t + ih}" y2="${m.t + ih}" stroke="var(--rule-strong)"/>
  ${bars}${ticks}
  <line x1="${hx}" x2="${hx}" y1="${m.t - 6}" y2="${m.t + ih}" stroke="var(--ink)" stroke-width="1.5" stroke-dasharray="4 3"/>
  <text x="${hx + 6}" y="${m.t - 8}" class="h-lab">Target return ${pct(hurdle)}</text>
  <text x="${m.l + iw}" y="${h - 2}" text-anchor="end" class="h-ax">Equity IRR over the hold</text>
</svg>`;
}

/* ---------- horizontal bars with reference lines (max price by buyer) ---------- */
export function priceBars(rows, refs, { w = 640, fmt = (v) => v.toFixed(2) } = {}) {
  const rowH = 44, m = { l: Math.min(150, w * 0.34), r: 70, t: 34, b: 10 };
  const h = m.t + rows.length * rowH + m.b;
  const vals = rows.map((r) => r.value || 0).concat(refs.map((r) => r.x));
  const max = Math.max(...vals) * 1.08 || 1;
  const x = (v) => m.l + (v / max) * (w - m.l - m.r);
  let out = "";
  rows.forEach((r, i) => {
    const yc = m.t + i * rowH + rowH / 2;
    out += `<text x="${m.l - 12}" y="${yc + 4}" text-anchor="end" class="pb-lab">${esc(r.label)}</text>`;
    out += `<rect x="${m.l}" y="${yc - 9}" width="${w - m.l - m.r}" height="18" fill="var(--wash)" rx="4"/>`;
    if (r.value != null) {
      const bw = Math.max(2, x(r.value) - m.l);
      out += `<rect x="${m.l}" y="${yc - 9}" width="${bw.toFixed(1)}" height="18" rx="4" fill="${r.color}" opacity="${r.dim ? 0.45 : 1}" data-tip="${esc(r.tip || "")}"/>`;
      out += `<text x="${(m.l + bw + 8).toFixed(1)}" y="${yc + 4}" class="pb-val">${esc(fmt(r.value))}</text>`;
    } else {
      out += `<text x="${m.l + 8}" y="${yc + 4}" class="pb-none">No price clears the target return</text>`;
    }
  });
  refs.forEach((r, i) => {
    const xx = x(r.x);
    out += `<line x1="${xx}" x2="${xx}" y1="${m.t - 8}" y2="${h - m.b}" stroke="var(--ink)" stroke-width="1.5" ${r.dash ? 'stroke-dasharray="4 3"' : ""}/>`;
    out += `<text x="${xx}" y="${m.t - 14 - (i % 2) * 0}" text-anchor="${i % 2 ? "start" : "end"}" dx="${i % 2 ? 4 : -4}" class="pb-ref">${esc(r.label)}</text>`;
  });
  return `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Highest price each buyer type could pay and still earn its target return.">
  <style>.pb-lab{font:500 14px var(--body);fill:var(--ink)}.pb-val{font:600 13.5px var(--body);fill:var(--ink)}.pb-none{font:500 13px var(--body);fill:var(--ink-2)}.pb-ref{font:500 12.5px var(--body);fill:var(--ink-2)}</style>${out}</svg>`;
}

/* ---------- percentile strip (company vs universe vs past targets) ---------- */
export function stripRows(rows, { w = 640 } = {}) {
  const rowH = 40, m = { l: Math.min(190, w * 0.4), r: 16, t: 26, b: 22 };
  const h = m.t + rows.length * rowH + m.b, iw = w - m.l - m.r;
  const x = (p) => m.l + p * iw;
  let out = `<text x="${x(0)}" y="14" class="s-ax">Lowest in TSX</text><text x="${x(1)}" y="14" text-anchor="end" class="s-ax">Highest</text>`;
  rows.forEach((r, i) => {
    const yc = m.t + i * rowH + rowH / 2;
    out += `<text x="${m.l - 14}" y="${yc + 4}" text-anchor="end" class="s-lab">${esc(r.label)}</text>`;
    out += `<line x1="${x(0)}" x2="${x(1)}" y1="${yc}" y2="${yc}" stroke="var(--rule-strong)" stroke-width="1"/>`;
    if (r.target != null) out += `<path d="M${x(r.target)},${yc - 7} l7,7 l-7,7 l-7,-7z" fill="none" stroke="var(--ink-2)" stroke-width="1.5" data-tip="${esc(r.targetTip)}"/>`;
    if (r.pct != null) out += `<circle cx="${x(r.pct)}" cy="${yc}" r="7" fill="var(--c-lbo)" stroke="var(--panel)" stroke-width="2" data-tip="${esc(r.tip)}"/>`;
  });
  return `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Where the company sits within the TSX universe on each feature, next to the median past target.">
  <style>.s-lab{font:500 13.5px var(--body);fill:var(--ink)}.s-ax{font:500 12px var(--body);fill:var(--ink-2)}</style>${out}</svg>`;
}

/* ---------- dot / dumbbell rows on a shared axis (findings) ---------- */
export function dotRows(rows, { domain, fmt = (v) => v, w = 680, refs = [], ticks = [], aLabel = "", bLabel = "" } = {}) {
  const rowH = 26, m = { l: Math.min(170, w * 0.38), r: 20, t: 30, b: 34 };
  const h = m.t + rows.length * rowH + m.b, iw = w - m.l - m.r;
  const [d0, d1] = domain;
  const x = (v) => m.l + ((Math.min(Math.max(v, d0), d1) - d0) / (d1 - d0)) * iw;
  let out = "";
  ticks.forEach((t) => { out += `<line x1="${x(t)}" x2="${x(t)}" y1="${m.t - 6}" y2="${h - m.b}" stroke="var(--rule)"/><text x="${x(t)}" y="${h - m.b + 18}" text-anchor="middle" class="d-ax">${esc(fmt(t))}</text>`; });
  refs.forEach((r) => { out += `<line x1="${x(r.x)}" x2="${x(r.x)}" y1="${m.t - 10}" y2="${h - m.b}" stroke="var(--ink)" stroke-width="1.5" stroke-dasharray="4 3"/><text x="${x(r.x) + 5}" y="${m.t - 14}" class="d-ref">${esc(r.label)}</text>`; });
  rows.forEach((r, i) => {
    const yc = m.t + i * rowH + rowH / 2;
    out += `<text x="${m.l - 12}" y="${yc + 4}" text-anchor="end" class="d-lab">${esc(r.label)}</text>`;
    if (r.b != null && r.a != null) out += `<line x1="${x(r.a)}" x2="${x(r.b)}" y1="${yc}" y2="${yc}" stroke="var(--rule-strong)" stroke-width="2"/>`;
    if (r.b != null) out += `<circle cx="${x(r.b)}" cy="${yc}" r="5" fill="var(--panel)" stroke="${r.colorB || "var(--ink-2)"}" stroke-width="2" data-tip="${esc(`${r.label}: ${bLabel} ${fmt(r.b)}`)}"/>`;
    if (r.a != null) out += `<circle cx="${x(r.a)}" cy="${yc}" r="5.5" fill="${r.color || "var(--c-lbo)"}" stroke="var(--panel)" stroke-width="2" data-tip="${esc(r.tip || `${r.label}: ${aLabel} ${fmt(r.a)}`)}"/>`;
    if (r.a != null && (r.a > d1 || r.a < d0)) out += `<text x="${x(r.a) + (r.a > d1 ? -8 : 8)}" y="${yc - 8}" text-anchor="${r.a > d1 ? "end" : "start"}" class="d-ax">${esc(fmt(r.a))}</text>`;
  });
  return `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(aLabel)} by deal.">
  <style>.d-lab{font:500 13px var(--body);fill:var(--ink)}.d-ax{font:500 12px var(--body);fill:var(--ink-2)}.d-ref{font:600 12.5px var(--body);fill:var(--ink)}</style>${out}</svg>`;
}

/* ---------- simple horizontal bars (findings) ---------- */
export function barRows(rows, { domain, fmt = (v) => v, w = 680, zero = 0 } = {}) {
  const rowH = 28, m = { l: Math.min(190, w * 0.4), r: 64, t: 10, b: 10 };
  const h = m.t + rows.length * rowH + m.b, iw = w - m.l - m.r;
  const [d0, d1] = domain;
  const x = (v) => m.l + ((v - d0) / (d1 - d0)) * iw;
  let out = `<line x1="${x(zero)}" x2="${x(zero)}" y1="${m.t}" y2="${h - m.b}" stroke="var(--rule-strong)"/>`;
  rows.forEach((r, i) => {
    const yc = m.t + i * rowH + rowH / 2;
    const a = x(Math.min(zero, r.value)), b = x(Math.max(zero, r.value));
    out += `<text x="${m.l - 12}" y="${yc + 4}" text-anchor="end" class="b-lab">${esc(r.label)}</text>`;
    out += `<rect x="${a.toFixed(1)}" y="${yc - 7}" width="${Math.max(1.5, b - a).toFixed(1)}" height="14" rx="3" fill="${r.color || "var(--c-lbo)"}" data-tip="${esc(r.tip || `${r.label}: ${fmt(r.value)}`)}"/>`;
    out += `<text x="${(r.value >= zero ? b + 6 : a - 6).toFixed(1)}" y="${yc + 4}" text-anchor="${r.value >= zero ? "start" : "end"}" class="b-val">${esc(fmt(r.value))}</text>`;
  });
  return `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Bar chart."><style>.b-lab{font:500 13px var(--body);fill:var(--ink)}.b-val{font:600 12.5px var(--body);fill:var(--ink-2)}</style>${out}</svg>`;
}
