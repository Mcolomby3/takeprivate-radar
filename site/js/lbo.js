// Leveraged buyout engine - a line-for-line port of pipeline/lbo.py and pipeline/montecarlo.py,
// so the sliders on a company page give the same answers as the precomputed radar.
// tests/parity.mjs checks the two against each other.

export const TAX_RATE = 0.265;

export function entryDebt(co, b, entryEv, kd) {
  const byLev = b.max_lev * co.ebitda;
  const byCov = co.ebitda / (b.min_cov * kd);
  const byEq = (1 - b.min_equity) * entryEv * (1 + b.fees);
  return Math.max(0, Math.min(byLev, byCov, byEq));
}

// One growth path (array of annual EBITDA growth rates, length = hold).
export function runPath(co, b, price, kd, g) {
  const hold = b.hold;
  const entryEv = price * co.shares + co.net_debt;
  const debt0 = entryDebt(co, b, entryEv, kd);
  const equity0 = entryEv * (1 + b.fees) - debt0;
  const capexR = co.capex / co.ebitda, leaseR = co.lease_principal / co.ebitda;
  let e = co.ebitda, d = debt0, maxLev = debt0 / co.ebitda, minCov = Infinity;
  for (let t = 0; t < hold; t++) {
    e = e * (1 + g[t]);
    const interest = kd * Math.max(d, 0);
    const pos = Math.max(e, 0);
    const capex = capexR * pos, lease = leaseR * pos;
    const taxes = TAX_RATE * Math.max(e - capex - interest, 0);
    const fcf = e - capex - lease - interest - taxes;
    d = d - fcf;
    const lev = e > 0 ? d / e : Infinity;
    const cov = interest > 0 ? e / interest : Infinity;
    if (lev > maxLev) maxLev = lev;
    if (cov < minCov) minCov = cov;
  }
  const exitMultiple = b.exit_mode === "market" ? (co.price * co.shares + co.net_debt) / co.ebitda
    : Math.min(entryEv / co.ebitda, co.exit_cap ?? Infinity);
  const exitEquity = Math.max(exitMultiple * e - d, 0);
  const irr = exitEquity > 0 ? Math.pow(exitEquity / equity0, 1 / hold) - 1 : -1;
  return { irr, debt0, equity0, entryEv, exitMultiple, exitEbitda: e, exitDebt: d, maxLeverage: maxLev, minCoverage: minCov };
}

const flat = (g, hold) => new Array(hold).fill(g);

export function irrAtPrice(co, b, price, kd) {
  return runPath(co, b, price, kd, flat(co.growth, b.hold)).irr;
}

export function maxPrice(co, b, kd, loMult = 0.05, hiMult = 10.0, tol = 1e-4) {
  if (!(co.ebitda > 0)) return null;
  let lo = loMult * co.price, hi = hiMult * co.price;
  const f = (p) => irrAtPrice(co, b, p, kd) - b.hurdle;
  if (f(lo) < 0) return null;
  if (f(hi) >= 0) return hi;
  for (let i = 0; i < 100; i++) {
    const mid = 0.5 * (lo + hi);
    if (f(mid) >= 0) lo = mid; else hi = mid;
    if (hi - lo < tol * co.price) break;
  }
  return lo;
}

export function requiredGrowth(co, b, price, kd, lo = -0.2, hi = 0.6) {
  const c = { ...co };
  const f = (g) => { c.growth = g; return irrAtPrice(c, b, price, kd) - b.hurdle; };
  if (f(hi) < 0) return null;
  if (f(lo) >= 0) return lo;
  for (let i = 0; i < 80; i++) {
    const mid = 0.5 * (lo + hi);
    if (f(mid) >= 0) hi = mid; else lo = mid;
    if (hi - lo < 1e-5) break;
  }
  return hi;
}

// Seeded generator so a page shows the same simulation every time it loads.
function mulberry32(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function gaussFactory(seed) {
  const r = mulberry32(seed);
  let spare = null;
  return () => {
    if (spare !== null) { const s = spare; spare = null; return s; }
    let u = 0, v = 0;
    while (u === 0) u = r();
    v = r();
    const m = Math.sqrt(-2 * Math.log(u));
    spare = m * Math.sin(2 * Math.PI * v);
    return m * Math.cos(2 * Math.PI * v);
  };
}

// Monte Carlo: persistent EBITDA growth shocks (rho = 0.4), 10,000 paths by default.
export function simulate(co, b, price, kd, sigma, { n = 10000, rho = 0.4, seed = 7, covMaxLev = 7.0, covMinCov = 1.5 } = {}) {
  const gauss = gaussFactory(seed);
  const hold = b.hold, k = Math.sqrt(1 - rho * rho);
  const irr = new Float64Array(n);
  let hit = 0, breach = 0, loss = 0;
  const g = new Array(hold);
  for (let i = 0; i < n; i++) {
    let z = gauss();
    for (let t = 0; t < hold; t++) {
      if (t > 0) z = rho * z + k * gauss();
      g[t] = Math.max(co.growth + sigma * z, -0.95);
    }
    const out = runPath(co, b, price, kd, g);
    irr[i] = out.irr;
    if (out.irr >= b.hurdle) hit++;
    if (out.irr < 0) loss++;
    if (out.maxLeverage > covMaxLev || out.minCoverage < covMinCov) breach++;
  }
  const sorted = Float64Array.from(irr).sort();
  const q = (p) => sorted[Math.min(n - 1, Math.max(0, Math.round(p * (n - 1))))];
  const bins = 44, lo = -0.5, hi = 0.6, w = (hi - lo) / bins;
  const counts = new Array(bins).fill(0);
  for (const v of irr) {
    const c = Math.min(Math.max(v, lo), hi);
    counts[Math.min(bins - 1, Math.floor((c - lo) / w))]++;
  }
  return {
    p_hit_hurdle: hit / n, p_breach: breach / n, p_loss: loss / n,
    irr_p5: q(0.05), irr_p25: q(0.25), irr_median: q(0.5), irr_p75: q(0.75), irr_p95: q(0.95),
    hist_counts: counts, hist_edges: Array.from({ length: bins + 1 }, (_, i) => +(lo + i * w).toFixed(4)), n_paths: n, sigma,
  };
}

export function buyerFor(archetype, cfg, regime, overrides = {}) {
  const base = cfg.buyers[archetype];
  const b = { hurdle: base.hurdle, hold: base.hold, max_lev: base.max_lev + cfg.regimes[regime].lev_adj,
              min_cov: base.min_cov, fees: base.fees, min_equity: base.min_equity, exit_mode: "entry" };
  return { ...b, ...overrides };
}
