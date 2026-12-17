import { radar, histogram, priceBars, stripRows, dotRows, barRows, esc, BUYER_VAR, BUYER_LABEL } from "./charts.js";
import * as L from "./lbo.js";

const S = {};
const $main = document.getElementById("main");
const tip = document.getElementById("tip");

/* ---------- formatting ---------- */
const ok = (x) => x != null && isFinite(x);
const pct = (x, d = 0) => (ok(x) ? (x * 100).toFixed(d) + "%" : "–");
const mult = (x) => (ok(x) ? x.toFixed(1) + "x" : "–");
const cur = (c) => (c === "USD" ? "US$" : "C$");
const money = (v, c = "CAD") => (ok(v) ? cur(c) + v.toFixed(2) : "–");
const bigM = (m, c = "CAD") => (!ok(m) ? "–" : Math.abs(m) >= 1000 ? `${cur(c)}${(m / 1000).toFixed(1)}B` : `${cur(c)}${Math.round(m)}M`);
const day = (iso) => (iso ? new Date(iso.slice(0, 10) + "T12:00:00").toLocaleDateString("en-CA", { year: "numeric", month: "short", day: "numeric" }) : "–");
const month = (iso) => (iso ? new Date(iso.slice(0, 10) + "T12:00:00").toLocaleDateString("en-CA", { year: "numeric", month: "short" }) : "–");
const SHORT = { "GDI Integrated Facility Services": "GDI", "Converge Technology Solutions": "Converge", "Titanium Transportation": "Titanium", "Innergex Renewable Energy": "Innergex", "Neighbourly Pharmacy": "Neighbourly" };
const shortName = (n) => { const b = String(n || "").replace(/,? (Inc\.?|Corporation|Corp\.?|Ltd\.?|Limited|Holdings|Group|Company|Co\.)$/i, "").replace(/,? (Inc\.?|Corporation|Ltd\.?)$/i, ""); return SHORT[b] || b; };
const swatch = (b) => `<span class="swatch" style="background:${BUYER_VAR[b] || "var(--ink-3)"}"></span>`;
const companyHash = (t) => "#company-" + String(t).replace(/\./g, "--");
const buyerTag = (b) => (b ? `<span class="buyer">${swatch(b)}${esc(BUYER_LABEL[b] || b)}</span>` : "–");

/* ---------- tooltip ---------- */
function showTip(el, x, y) {
  const t = el.getAttribute("data-tip");
  if (!t) return;
  tip.innerHTML = t;
  tip.hidden = false;
  const r = tip.getBoundingClientRect();
  let left = x + 14, top = y + 14;
  if (left + r.width > innerWidth - 8) left = x - r.width - 14;
  if (top + r.height > innerHeight - 8) top = y - r.height - 14;
  tip.style.left = Math.max(8, left) + "px";
  tip.style.top = Math.max(8, top) + "px";
}
document.addEventListener("mousemove", (e) => {
  const el = e.target.closest?.("[data-tip]");
  if (el) showTip(el, e.clientX, e.clientY); else tip.hidden = true;
});
document.addEventListener("focusin", (e) => {
  const el = e.target.closest?.("[data-tip]");
  if (el) { const r = el.getBoundingClientRect(); showTip(el, r.right, r.top); }
});
document.addEventListener("focusout", () => (tip.hidden = true));
document.addEventListener("scroll", () => (tip.hidden = true), { passive: true });

/* ---------- width-aware charts ---------- */
let slots = [], onResize = null, rsT = 0;
const slot = (fn, cls = "") => { const id = "slot" + slots.length; slots.push([id, fn]); return `<div class="chart-slot ${cls}" id="${id}"></div>`; };
const widthOf = (el) => Math.max(300, Math.round(el.getBoundingClientRect().width));
function drawSlots() { for (const [id, fn] of slots) { const el = document.getElementById(id); if (el) el.innerHTML = fn(widthOf(el)); } }
addEventListener("resize", () => { clearTimeout(rsT); rsT = setTimeout(() => { drawSlots(); if (onResize) onResize(); }, 150); });

/* ---------- data ---------- */
async function load() {
  const get = (f) => fetch(`data/${f}`, { cache: "no-cache" }).then((r) => { if (!r.ok) throw new Error(`${f}: ${r.status}`); return r.json(); });
  const [radarD, deals, analytics, backtest] = await Promise.all([get("radar.json"), get("deals.json"), get("deal_analytics.json"), get("backtest.json")]);
  S.meta = radarD.meta;
  S.all = radarD.companies.map((c) => ({ ...c, short: shortName(c.name) }));
  S.ranked = S.all.filter((c) => ok(c.score)).sort((a, b) => a.rank - b.rank);
  S.deals = deals; S.an = analytics; S.bt = backtest;
  S.cfg = { buyers: S.meta.buyers, regimes: S.meta.regimes };
  const cr = S.meta.credit;
  document.getElementById("foot-meta").textContent = `Prices to ${day(S.ranked[0]?.price_date)}; credit data to ${day(cr.as_of)}; rebuilt ${day(S.meta.generated_at)}.`;
}

/* ---------- router ---------- */
function setNav(key) {
  document.querySelectorAll("nav a").forEach((a) => a.toggleAttribute("aria-current", a.dataset.nav === key) || a.removeAttribute("aria-current"));
  document.querySelectorAll("nav a").forEach((a) => { if (a.dataset.nav === key) a.setAttribute("aria-current", "page"); });
}
function route() {
  const h = location.hash.slice(1);
  const v = h.startsWith("company-") ? "company" : (h || "radar");
  const parts = [v, h.startsWith("company-") ? h.slice(8).replace(/--/g, ".") : ""];
  tip.hidden = true; slots = []; onResize = null;
  // Page-view analytics: hash routes don't change the URL path, so report each view explicitly.
  const path = v === "radar" ? "/" : v === "company" ? `/company/${parts[1]}` : `/${v}`;
  try { if (window.va) window.va("pageview", { path, route: v === "company" ? "/company/[ticker]" : path }); } catch (e) { /* analytics is optional */ }
  if (v === "radar") { setNav("radar"); viewRadar(); document.title = "TakePrivate Radar: which TSX companies could a buyer take private?"; }
  else if (v === "company") { setNav("radar"); viewCompany(parts[1]); }
  else if (v === "deals") { setNav("deals"); viewDeals(); document.title = "Canadian take-private deals, 2017–2026 | TakePrivate Radar"; }
  else if (v === "findings") { setNav("findings"); viewFindings(); document.title = "Findings | TakePrivate Radar"; }
  else if (v === "method") { setNav("method"); viewMethod(); document.title = "Method and limits | TakePrivate Radar"; }
  else { $main.innerHTML = `<p class="error">There's no page at this address. <a href="#">Go to the radar</a>.</p>`; }
  drawSlots();
}
addEventListener("hashchange", () => { route(); scrollTo(0, 0); $main.focus({ preventScroll: true }); });

/* ---------- radar page ---------- */
const SHORT_SECTOR = { "Communication Services": "Telecom", "Consumer Discretionary": "Discret.", "Consumer Staples": "Staples", "Information Technology": "Tech", "Health Care": "Health", "Industrials": "Industrial" };
const SIZE = [["all", "Any size"], ["s", "Under C$1B EV"], ["m", "C$1B to 5B"], ["l", "C$5B to 25B"], ["xl", "Over C$25B"]];
const inSize = (c, k) => { const v = c.ev_cad_m; return k === "all" || (k === "s" && v < 1000) || (k === "m" && v >= 1000 && v < 5000) || (k === "l" && v >= 5000 && v < 25000) || (k === "xl" && v >= 25000); };
const COLS = [
  { k: "rank", label: "Rank", num: true },
  { k: "short", label: "Company" },
  { k: "sector", label: "Sector" },
  { k: "score", label: "Score", num: true, desc: true },
  { k: "req_growth_pe", label: "Growth a PE buyer needs", num: true },
  { k: "headroom_best", label: "Room to pay", num: true, desc: true },
  { k: "p_breach", label: "Debt stress", num: true },
  { k: "ev_ebitda", label: "EV / EBITDA", num: true },
  { k: "ev_cad_m", label: "Enterprise value", num: true, desc: true },
];
const tableState = { sort: "rank", dir: 1, q: "", sector: "all", buyer: "all", size: "all" };

function scoreStack(c) {
  const w = S.meta.weights, f = c.feasibility ?? 1;
  const segs = [["lbo", c.lbo_component * w.lbo * f, "var(--c-lbo)", "LBO math"], ["profile", (c.profile_component ?? 0.5) * w.profile * f, "var(--c-profile)", "Target profile"], ["sector", (c.sector_component ?? 0.5) * w.sector * f, "var(--c-sector)", "Sector record"]];
  const tipTxt = segs.map((s) => `${s[3]}: ${(s[1] * 100).toFixed(0)} pts`).join("<br>") + (f < 1 ? `<br>Size discount: ×${f.toFixed(2)}` : "");
  return `<div class="scorecell" data-tip="${esc(`<b>Score ${c.score.toFixed(0)}</b><br>${tipTxt}`)}"><b>${c.score.toFixed(0)}</b><div class="stack" aria-hidden="true">${segs.map((s) => `<span style="width:${(s[1] * 100).toFixed(1)}%;background:${s[2]}"></span>`).join("")}</div></div>`;
}

function viewRadar() {
  const m = S.meta, cr = m.credit, bt = S.bt.summary;
  const pe = m.required_growth_benchmark?.PE;
  $main.innerHTML = `
  <div class="hero">
    <div>
      <h1>Which TSX companies could a buyer take private?</h1>
      <p class="dek">Every non-financial company in the S&amp;P/TSX Composite, run through the buyout math that private equity, pension and infrastructure funds use, and checked against ${S.deals.length} Canadian take-privates since 2017.</p>
      <dl class="facts">
        <div><dt>Companies ranked</dt><dd>${m.n_ranked}</dd></div>
        <div><dt>Median premium, arm's-length deals</dt><dd>${pct(m.median_premium)}</dd></div>
        <div><dt>EBITDA growth past PE buyers needed</dt><dd>${pct(pe, 1)} a year</dd></div>
        <div><dt>Where past targets rank today</dt><dd>Top ${pct(1 - bt.median_percentile)}</dd></div>
      </dl>
      <p class="credit-line">Credit today: high-yield debt costs <strong>${pct(cr.hy_yield, 1)}</strong>, a spread of <strong>${(cr.hy_oas * 100).toFixed(2)}%</strong> over treasuries. The model treats that as <strong>${esc(m.regimes[cr.regime].label.toLowerCase())}</strong>.</p>
    </div>
    <div class="radar-wrap">
      ${slot((w) => radar(S.ranked.map((c) => ({ ticker: c.ticker, name: c.name, short: c.short, sector: w < 480 ? (SHORT_SECTOR[c.sector] || c.sector) : c.sector, score: c.score, rank: c.rank, best_buyer: c.best_buyer, ev_cad_m: c.ev_cad_m })), { size: Math.min(w, 720), labelTop: w < 480 ? 0 : 5, margin: w < 480 ? 62 : 92, compact: w < 480 }))}
      <div class="radar-legend"><span>Closer to the centre means a higher score. Colour shows the best-fit buyer; size shows enterprise value.</span></div>
      <div class="radar-legend">${["PE", "Pension", "Infrastructure"].map((b) => `<span class="key">${swatch(b)}${BUYER_LABEL[b]}</span>`).join("")}</div>
    </div>
  </div>
  <section aria-labelledby="rank-h">
    <h2 id="rank-h">The ranking</h2>
    <p class="muted">The score runs from 0 to 100: 45% LBO math, 35% how much the company looks like past targets did, and 20% how often its sector has seen take-privates. Very large companies are discounted because no Canadian take-private has come close to their size. Select a company to change the assumptions yourself.</p>
    <div class="toolbar">
      <label class="field">Search<input type="search" id="f-q" placeholder="Company or ticker" value="${esc(tableState.q)}"></label>
      <label class="field">Sector<select id="f-sector"><option value="all">All sectors</option>${[...new Set(S.ranked.map((c) => c.sector))].sort().map((s) => `<option ${tableState.sector === s ? "selected" : ""}>${esc(s)}</option>`).join("")}</select></label>
      <label class="field">Realistic buyer<select id="f-buyer"><option value="all">Any buyer</option>${["PE", "Pension", "Infrastructure"].map((b) => `<option value="${b}" ${tableState.buyer === b ? "selected" : ""}>${BUYER_LABEL[b]}</option>`).join("")}</select></label>
      <label class="field">Size<select id="f-size">${SIZE.map(([k, l]) => `<option value="${k}" ${tableState.size === k ? "selected" : ""}>${l}</option>`).join("")}</select></label>
      <span class="count" id="f-count" aria-live="polite"></span>
    </div>
    <div class="table-scroll"><table id="rank-table"><thead><tr>${COLS.map((c) => `<th class="${c.num ? "num" : ""}" scope="col"><button data-k="${c.k}">${c.label}</button></th>`).join("")}</tr></thead><tbody></tbody></table></div>
    <p class="note" style="margin-top:12px">Growth a PE buyer needs: the yearly EBITDA growth a fund targeting 20% would need after paying today's price plus the median premium. Room to pay: how far above today's price the best-fit buyer could go and still hit its target. Debt stress: share of 10,000 simulated scenarios that break a leverage or interest-cover test.</p>
    ${excludedBlock()}
  </section>`;
  drawSlots();
  const svg = $main.querySelector(".radar-wrap .chart-slot");
  svg.addEventListener("click", (e) => { const t = e.target.closest("[data-ticker]"); if (t) location.hash = companyHash(t.dataset.ticker); });
  svg.addEventListener("keydown", (e) => { const t = e.target.closest("[data-ticker]"); if (t && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); location.hash = companyHash(t.dataset.ticker); } });
  const bind = (id, key, ev = "change") => $main.querySelector(id).addEventListener(ev, (e) => { tableState[key] = e.target.value; renderRows(); });
  bind("#f-q", "q", "input"); bind("#f-sector", "sector"); bind("#f-buyer", "buyer"); bind("#f-size", "size");
  $main.querySelectorAll("th button").forEach((b) => b.addEventListener("click", () => {
    const col = COLS.find((c) => c.k === b.dataset.k);
    if (tableState.sort === col.k) tableState.dir *= -1; else { tableState.sort = col.k; tableState.dir = col.desc ? -1 : 1; }
    renderRows();
  }));
  $main.querySelector("#rank-table tbody").addEventListener("click", (e) => {
    const tr = e.target.closest("tr[data-ticker]");
    if (tr && !e.target.closest("a")) location.hash = companyHash(tr.dataset.ticker);
  });
  renderRows();
}

function renderRows() {
  const t = tableState, q = t.q.trim().toLowerCase();
  let rows = S.ranked.filter((c) => (!q || c.name.toLowerCase().includes(q) || c.ticker.toLowerCase().includes(q)) &&
    (t.sector === "all" || c.sector === t.sector) && (t.buyer === "all" || (c.eligible_buyers || []).includes(t.buyer)) && inSize(c, t.size));
  rows.sort((a, b) => { const x = a[t.sort], y = b[t.sort]; if (typeof x === "string") return t.dir * x.localeCompare(y); return t.dir * ((ok(x) ? x : Infinity * t.dir) - (ok(y) ? y : Infinity * t.dir)); });
  $main.querySelector("#f-count").textContent = `${rows.length} of ${S.ranked.length} companies`;
  $main.querySelectorAll("th button").forEach((b) => b.toggleAttribute("aria-sort", false) || (b.dataset.k === t.sort && b.setAttribute("aria-sort", t.dir > 0 ? "ascending" : "descending")));
  const body = rows.map((c) => `<tr class="row-link" data-ticker="${esc(c.ticker)}">
    <td class="num">${c.rank}</td>
    <td class="co"><a href="${companyHash(c.ticker)}">${esc(c.short)}</a><span class="tick">${esc(c.ticker)}</span></td>
    <td>${esc(c.sector)}</td>
    <td class="num">${scoreStack(c)}</td>
    <td class="num">${c.req_growth_pe >= 0.6 ? "over 60%" : pct(c.req_growth_pe, 1)}</td>
    <td class="num" data-tip="${esc(`Best-fit buyer: ${BUYER_LABEL[c.best_buyer]}`)}">${swatch(c.best_buyer)} ${ok(c.headroom_best) ? (c.headroom_best >= 0 ? "+" : "") + pct(c.headroom_best) : `<span data-tip="No price clears any realistic buyer's target return">none</span>`}</td>
    <td class="num">${pct(c.p_breach)}</td>
    <td class="num">${mult(c.ev_ebitda)}</td>
    <td class="num">${bigM(c.ev_cad_m)}</td></tr>`).join("");
  $main.querySelector("#rank-table tbody").innerHTML = body || `<tr><td colspan="${COLS.length}" class="muted">No company matches these filters. Clear the search or pick another sector.</td></tr>`;
}

function excludedBlock() {
  const ex = S.all.filter((c) => !ok(c.score));
  if (!ex.length) return "";
  return `<details class="data"><summary>${ex.length} companies passed the data checks but are not ranked</summary>
  <div class="table-scroll" style="margin-top:8px"><table><thead><tr><th>Company</th><th>Why not ranked</th></tr></thead><tbody>
  ${ex.map((c) => `<tr><td class="co"><a href="${companyHash(c.ticker)}">${esc(c.short)}</a><span class="tick">${esc(c.ticker)}</span></td><td style="white-space:normal">${esc(c.excluded_reason)}</td></tr>`).join("")}
  </tbody></table></div></details>
  <p class="note">A further ${S.meta.n_universe - S.meta.n_in_model} Composite members are left out before scoring: banks, insurers, asset managers and REITs (a buyout model doesn't fit them), companies with negative EBITDA, and companies whose statement EBITDA disagrees with their trailing EBITDA by more than half, which usually means the business changed after its last annual report.</p>`;
}

/* ---------- company page ---------- */
function viewCompany(ticker) {
  const c = S.all.find((x) => x.ticker === ticker);
  if (!c) { $main.innerHTML = `<p class="error">${esc(ticker)} isn't in the radar's universe. <a href="#">Back to the ranking</a>.</p>`; return; }
  document.title = `${c.short} (${c.ticker}) | TakePrivate Radar`;
  const fc = c.fin_currency, conv = c.price / c.price_fin;
  const ind = c.industry && c.industry !== c.sector ? String(c.industry).replace(new RegExp("^" + c.sector + "\\s*-\\s*"), "") : "";
  const head = `<p class="crumbs"><a href="#">Radar</a> / ${esc(c.ticker)}</p>
  <div class="co-head"><div><h1>${esc(c.name)}</h1>
    <p class="co-sub">${esc(c.ticker)} on the TSX. ${esc(c.sector)}${ind ? ` (${esc(ind.toLowerCase())})` : ""}. ${money(c.price)} at the close on ${day(c.price_date)}.</p></div>
    ${ok(c.score) ? `<div class="bigscore"><b>${c.score.toFixed(0)}</b><span>Rank ${c.rank} of ${S.ranked.length}</span></div>` : ""}</div>`;
  if (!c.lbo) {
    $main.innerHTML = `${head}<section><h2>Not ranked</h2><p>${esc(c.excluded_reason || "Missing data.")}</p>${numbersBlock(c)}</section>`;
    return;
  }
  const w = S.meta.weights;
  const parts = [
    ["LBO math", c.lbo_component, "var(--c-lbo)", `A PE buyer would need ${c.req_growth_pe >= 0.6 ? "over 60%" : pct(c.req_growth_pe, 1)} EBITDA growth a year at a typical premium; ${pct(c.p_breach)} of debt scenarios break a covenant.`],
    ["Target profile", c.profile_component, "var(--c-profile)", "How closely its size, margins, capex, leverage and valuation match past targets before their deals."],
    ["Sector record", c.sector_component, "var(--c-sector)", `${S.meta.sector_lifts[c.sector]?.deals ?? 0} past take-privates in ${esc(c.sector)} among ${S.meta.n_arm_deals} arm's-length deals.`],
    ["Size", c.feasibility, "var(--ink-3)", c.feasibility < 1 ? `At ${bigM(c.ev_cad_m)} EV, larger than any Canadian take-private so far; the score is discounted.` : `At ${bigM(c.ev_cad_m)} EV, within the range of past Canadian take-privates.`],
  ];
  const st = { buyer: c.best_buyer, premium: Math.round(S.meta.median_premium * 100), growth: S.meta.base_growth * 100, regime: S.meta.credit.regime, exit: "entry" };
  $main.innerHTML = `${head}
  <div class="parts">${parts.map(([t, v, col, d]) => `<div class="part"><h3>${t}: ${ok(v) ? Math.round(v * 100) : "–"}</h3><div class="bar"><span style="width:${ok(v) ? v * 100 : 0}%;background:${col}"></span></div><p>${d}</p></div>`).join("")}</div>
  ${c.data_flags ? `<p class="note flag">Data note: ${esc(c.data_flags)}.</p>` : ""}
  <section aria-labelledby="lbo-h"><h2 id="lbo-h">What a buyer could pay</h2>
  <p class="muted">The model buys the company at today's price plus a premium, funds it with as much debt as lenders allow, uses all spare cash to repay debt, and sells at the EBITDA multiple of the offer. Change the inputs to see how the answer moves.</p>
  <div class="lbo-grid">
    <form class="controls" onsubmit="return false">
      <div class="field"><span>Buyer</span><div class="seg" role="group" aria-label="Buyer type">${["PE", "Pension", "Infrastructure"].map((b) => `<button type="button" data-buyer="${b}" aria-pressed="${b === st.buyer}">${BUYER_LABEL[b]}</button>`).join("")}</div></div>
      <label class="field"><span>Premium to today's price <output id="o-prem"></output></span><input type="range" id="i-prem" min="0" max="100" step="1" value="${st.premium}"></label>
      <label class="field"><span>EBITDA growth a year <output id="o-growth"></output></span><input type="range" id="i-growth" min="-5" max="15" step="0.5" value="${st.growth}"></label>
      <div class="field"><span>Credit conditions</span><div class="seg" role="group" aria-label="Credit conditions">${["tight", "normal", "easy"].map((r) => `<button type="button" data-regime="${r}" aria-pressed="${r === st.regime}">${S.meta.regimes[r].label.replace(" credit", "")}</button>`).join("")}</div></div>
      <div class="field"><span>Exit multiple</span><div class="seg" role="group" aria-label="Exit multiple">${[["entry", "Offer multiple"], ["market", "Today's multiple"]].map(([k, l]) => `<button type="button" data-exit="${k}" aria-pressed="${k === st.exit}">${l}</button>`).join("")}</div></div>
      <p class="note" id="o-elig"></p>
    </form>
    <div><p class="answer" id="o-answer" aria-live="polite"></p><p class="note" id="o-cap"></p>
      <div class="chart"><p class="chart-title">The most each buyer type could pay per share</p><div id="c-price" class="chart-slot"></div></div></div>
  </div></section>
  <section aria-labelledby="mc-h"><h2 id="mc-h">How often the deal works</h2>
  <p class="muted">The same buyout run 10,000 times with EBITDA growth that swings around your growth input. The size of the swings comes from the stock's own volatility with the effect of its debt taken out (${pct(c.sigma)} a year here). Bad years tend to follow bad years.</p>
  <div id="c-mc" class="chart chart-slot"></div><dl class="stats" id="o-mc"></dl></section>
  <section aria-labelledby="prof-h"><h2 id="prof-h">Next to past targets</h2>
  <p class="muted">Each line runs from the lowest to the highest value in today's ranked universe. The dot is ${esc(c.short)}; the diamond is the median past target before its deal.</p>
  <div class="chart">${slot((w) => profileStrip(c, w))}</div></section>
  <section aria-labelledby="num-h"><h2 id="num-h">Numbers used</h2>${numbersBlock(c)}</section>`;

  const co = { ebitda: c.ebitda_m, capex: c.capex_m, net_debt: c.net_debt_m, shares: c.shares_m, price: c.price_fin, lease_principal: c.lease_principal_est_m || 0, growth: 0.03 };
  const kdOf = (r) => S.meta.credit.hy_yield + S.meta.regimes[r].spread_adj;
  let raf = 0;
  const update = () => {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => {
      const kd = kdOf(st.regime), g = st.growth / 100, prem = st.premium / 100;
      const cg = { ...co, growth: g, exit_cap: (co.price * (1 + prem) * co.shares + co.net_debt) / co.ebitda };
      const b = L.buyerFor(st.buyer, S.cfg, st.regime, { exit_mode: st.exit });
      const offer = co.price * (1 + prem);
      const out = L.runPath(cg, b, offer, kd, new Array(b.hold).fill(g));
      const rg = L.requiredGrowth(cg, b, offer, kd);
      const mp = L.maxPrice(cg, b, kd);
      $main.querySelector("#o-prem").textContent = `${st.premium}%`;
      $main.querySelector("#o-growth").textContent = `${st.growth.toFixed(1)}%`;
      const who = BUYER_LABEL[st.buyer].toLowerCase();
      $main.querySelector("#o-answer").innerHTML =
        `At a ${st.premium}% premium (${money(offer * conv)} a share), a ${esc(who)} earns <em>${pct(out.irr, 1)}</em> a year on its equity. ` +
        (rg == null ? `No realistic growth rate gets it to its ${pct(b.hurdle)} target. ` : rg <= 0 ? `It would reach its ${pct(b.hurdle)} target even if EBITDA shrank <em>${pct(-rg, 1)}</em> a year. ` : `To reach its ${pct(b.hurdle)} target, EBITDA would need to grow <em>${pct(rg, 1)}</em> a year. `) +
        (mp == null ? `No price clears that target under these inputs.` : `The most it could pay is <em>${money(mp * conv)}</em>, ${mp >= co.price ? pct(mp / co.price - 1) + " above" : pct(1 - mp / co.price) + " below"} today's price.`);
      $main.querySelector("#o-cap").textContent = `At that price: ${bigM(out.debt0, fc)} of new debt (${mult(out.debt0 / co.ebitda)} EBITDA) at ${pct(kd, 1)}, a ${bigM(out.equity0, fc)} equity cheque, ${b.hold}-year hold.`;
      const elig = c.eligible_buyers.includes(st.buyer);
      $main.querySelector("#o-elig").textContent = elig ? "" : `${BUYER_LABEL[st.buyer]}s rarely buy companies like this one; shown for comparison.`;
      const rows = ["PE", "Pension", "Infrastructure"].map((a) => {
        const bb = L.buyerFor(a, S.cfg, st.regime, { exit_mode: st.exit });
        const v = L.maxPrice(cg, bb, kd);
        return { label: BUYER_LABEL[a], value: v == null ? null : v * conv, color: BUYER_VAR[a], dim: !c.eligible_buyers.includes(a), tip: `${BUYER_LABEL[a]} targeting ${pct(bb.hurdle)} over ${bb.hold} years with up to ${bb.max_lev.toFixed(1)}x debt` };
      });
      const cp = $main.querySelector("#c-price");
      cp.innerHTML = priceBars(rows, [{ x: co.price * conv, label: `Today ${money(co.price * conv)}`, dash: true }, { x: offer * conv, label: `Offer ${money(offer * conv)}` }], { fmt: (v) => money(v), w: widthOf(cp) });
      const mc = L.simulate(cg, b, offer, kd, c.sigma);
      const cm = $main.querySelector("#c-mc");
      cm.innerHTML = histogram(mc, b.hurdle, { w: widthOf(cm), h: Math.min(260, Math.max(200, widthOf(cm) * 0.3)) });
      $main.querySelector("#o-mc").innerHTML = [["Hit the target return", pct(mc.p_hit_hurdle)], ["Lose money", pct(mc.p_loss)], ["Break a debt covenant", pct(mc.p_breach)], ["Median IRR", pct(mc.irr_median, 1)], ["Middle half of outcomes", `${pct(mc.irr_p25)} to ${pct(mc.irr_p75)}`]].map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("");
    });
  };
  const form = $main.querySelector(".controls");
  form.addEventListener("click", (e) => {
    const bt = e.target.closest("button"); if (!bt) return;
    for (const k of ["buyer", "regime", "exit"]) if (bt.dataset[k]) { st[k] = bt.dataset[k]; form.querySelectorAll(`[data-${k}]`).forEach((x) => x.setAttribute("aria-pressed", x === bt)); }
    update();
  });
  form.querySelector("#i-prem").addEventListener("input", (e) => { st.premium = +e.target.value; update(); });
  form.querySelector("#i-growth").addEventListener("input", (e) => { st.growth = +e.target.value; update(); });
  onResize = update;
  update();
}

function profileStrip(c, w) {
  const feats = S.meta.profile_features;
  const pool = S.ranked;
  const rankIn = (f, v) => { const vals = pool.map((x) => x.profile_vals?.[f]).filter(ok).sort((a, b) => a - b); if (!ok(v) || !vals.length) return null; const below = vals.filter((x) => x < v).length, eq = vals.filter((x) => x === v).length; return (below + eq / 2) / vals.length; };
  const fmtF = { ev_ebitda: mult, fcf_yield: (v) => pct(v, 1), net_leverage: mult, log_ev: (v) => bigM(Math.exp(v)), ebitda_margin: (v) => pct(v), capex_to_ebitda: (v) => pct(v), vs_52w_high: (v) => pct(v), dual_class: (v) => (v ? "yes" : "no") };
  const rows = Object.entries(feats).filter(([f, v]) => f !== "dual_class" && v.n_targets > 0).map(([f, v]) => {
    const val = c.profile_vals?.[f];
    return { label: v.label, pct: rankIn(f, val), target: rankIn(f, v.target_median), tip: `${esc(c.short)}: ${fmtF[f](val)}`, targetTip: `Median past target: ${fmtF[f](v.target_median)} (${v.n_targets} deals)` };
  });
  return stripRows(rows, { w });
}

function numbersBlock(c) {
  const fc = c.fin_currency;
  const items = [["Revenue", bigM(c.revenue_m, fc)], ["EBITDA (operating profit + D&A)", bigM(c.ebitda_m, fc)], ["Capex", bigM(c.capex_m, fc)], ["Free cash flow", `${bigM(c.fcf_m, fc)}${c.fcf_basis === "estimated lease principal" ? " (lease payments estimated)" : ""}`],
    ["Debt, excluding leases", bigM(c.debt_ex_leases_m, fc)], ["Lease liabilities", bigM(c.lease_liabilities_m, fc)], ["Cash", bigM(c.cash_m, fc)], ["Market value of equity", bigM(c.market_cap_m, fc)],
    ["Enterprise value", bigM(c.ev_m, fc)], ["EV / EBITDA", mult(c.ev_ebitda)], ["Net debt / EBITDA", mult(c.net_leverage)], ["Insider ownership", ok(c.insider_pct) ? pct(c.insider_pct / 100, 1) : "–"], ["Share price vs 52-week high", pct(c.drawdown_52w)]];
  return `<dl class="kv" style="max-width:520px">${items.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("")}</dl>
  <p class="note" style="margin-top:14px">Latest annual statements from Yahoo Finance, put through the same rules as the deal database. ${fc === "USD" ? "This company reports in US dollars; figures are in US$ and the share price is converted at the Bank of Canada rate." : "Figures in Canadian dollars."}</p>`;
}

/* ---------- deals page ---------- */
function viewDeals() {
  const d = [...S.deals].sort((a, b) => (b.announce_date || "").localeCompare(a.announce_date || ""));
  const s = S.an;
  $main.innerHTML = `<section><h1 style="max-width:18ch">Canadian take-privates, 2017 to 2026</h1>
  <p class="dek" style="max-width:60ch">${d.length} deals where a financial buyer agreed to take a TSX-listed company private: private equity, pension and infrastructure funds, Fairfax and insider-led groups. Capital Power is still pending, and Dorel's deal was called off before the vote. Each has its terms from the deal documents and the target's last annual report before the news broke.</p>
  <dl class="stats"><div><dt>Median premium</dt><dd>${pct(s.premium.median)}</dd></div><div><dt>Median EV / EBITDA paid, reported</dt><dd>${mult(s.ev_ebitda_std_paid.median)}</dd></div><div><dt>Same, on company-adjusted EBITDA</dt><dd>${mult(s.ev_ebitda_adj_paid.median)}</dd></div><div><dt>Management rolled equity</dt><dd>${pct(s.rollover_share)}</dd></div><div><dt>Median days to close</dt><dd>${Math.round(s.days_to_close.median)}</dd></div></dl>
  <div class="table-scroll" style="margin-top:24px"><table id="deal-table"><thead><tr><th>Company</th><th>Announced</th><th>Buyer</th><th class="num">Premium</th><th class="num">EV / EBITDA paid</th><th class="num">On adjusted EBITDA</th><th class="num">Growth needed</th><th>Outcome</th></tr></thead><tbody>
  ${d.map((x) => `<tr class="row-link" data-id="${x.deal_id}" tabindex="0" aria-expanded="false"><td class="co"><b>${esc(x.company)}</b><span class="tick">${esc(x.ticker)}</span></td><td>${month(x.announce_date)}</td><td style="white-space:normal;min-width:180px">${swatch(x.archetype)} ${esc(x.buyer)}</td><td class="num">${pct(x.premium)}</td><td class="num">${mult(x.ev_ebitda_std_paid)}</td><td class="num">${mult(x.ev_ebitda_adj_paid)}</td><td class="num">${x.status === "ok" ? pct(x.required_growth_std, 1) : `<span class="muted" data-tip="${esc(x.status)}">–</span>`}</td><td>${esc(x.outcome)}</td></tr>
  <tr class="detail" data-for="${x.deal_id}" hidden><td colspan="8"><div class="detail-grid"><div><p>${esc(x.notes)}</p><p class="small"><a href="${esc(x.source_url)}" rel="noopener" target="_blank">Deal source</a>${x.fin_source_url && x.fin_source_url.startsWith("http") ? ` and <a href="${esc(x.fin_source_url)}" rel="noopener" target="_blank">financials source</a>` : ""}</p></div>
  <dl class="kv"><dt>Offer</dt><dd>${money(x.offer_price, x.currency)}</dd><dt>Unaffected price</dt><dd>${money(x.undisturbed_price, x.currency)}</dd><dt>Revenue</dt><dd>${bigM(x.revenue_m, x.fin_currency === "USD/CAD" ? "USD" : x.fin_currency)}</dd><dt>EBITDA, reported</dt><dd>${bigM(x.ebitda_m, x.fin_currency === "USD/CAD" ? "USD" : x.fin_currency)}</dd><dt>EBITDA, company-adjusted</dt><dd>${bigM(x.adj_ebitda_m, x.fin_currency === "USD/CAD" ? "USD" : x.fin_currency)}</dd><dt>Net debt / EBITDA</dt><dd>${mult(x.net_leverage)}</dd><dt>Return at the price paid*</dt><dd>${pct(x.implied_irr_std, 1)}</dd></dl></div></td></tr>`).join("")}
  </tbody></table></div>
  <p class="note" style="margin-top:12px">Growth needed and return at the price paid come from the same plain LBO used on the radar: today's leverage limits for that buyer type, the high-yield borrowing cost on the announcement date, margins held flat and an exit at the multiple paid. Deals where the buyer already controlled the company are left out of those two columns, since they weren't leveraged buyouts. A dash means the deal is missing a number the model needs.</p></section>`;
  const tb = $main.querySelector("#deal-table tbody");
  const toggle = (tr) => { const det = tb.querySelector(`tr[data-for="${tr.dataset.id}"]`); det.hidden = !det.hidden; tr.setAttribute("aria-expanded", String(!det.hidden)); };
  tb.addEventListener("click", (e) => { const tr = e.target.closest("tr[data-id]"); if (tr && !e.target.closest("a")) toggle(tr); });
  tb.addEventListener("keydown", (e) => { const tr = e.target.closest("tr[data-id]"); if (tr && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); toggle(tr); } });
}

/* ---------- findings page ---------- */
const dataTable = (head, rows) => `<details class="data"><summary>Show the numbers</summary><div class="table-scroll"><table><thead><tr>${head.map((h, i) => `<th class="${i ? "num" : ""}">${h}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((v, i) => `<td class="${i ? "num" : ""}">${v}</td>`).join("")}</tr>`).join("")}</tbody></table></div></details>`;

function viewFindings() {
  const s = S.an, D = S.deals, bt = S.bt, meta = S.meta;
  const okD = D.filter((x) => x.status === "ok" && ok(x.required_growth_std)).sort((a, b) => b.required_growth_std - a.required_growth_std);
  const peReq = s.required_growth_std_by_archetype?.PE?.median;
  const uniReq = (() => { const v = S.ranked.map((c) => c.req_growth_pe).filter(ok).sort((a, b) => a - b); return v[Math.floor(v.length / 2)]; })();
  const both = D.filter((x) => ok(x.ev_ebitda_std_paid) && ok(x.ev_ebitda_adj_paid)).sort((a, b) => b.ev_ebitda_std_paid - a.ev_ebitda_std_paid);
  const prem = D.filter((x) => ok(x.premium)).sort((a, b) => b.premium - a.premium);
  const leak = D.filter((x) => ok(x.premium_priced_in_share) && x.premium_priced_in_share > 0.01).sort((a, b) => b.premium_priced_in_share - a.premium_priced_in_share);
  const feats = Object.entries(meta.profile_features).filter(([, v]) => v.n_targets >= 4 && ok(v.auc));
  const btD = bt.deals.filter((x) => x.status === "ok").sort((a, b) => b.percentile - a.percentile);
  const ctrl = s.premium_controlling;
  const featWords = { ev_ebitda: ["More expensive on EV / EBITDA", "Cheaper on EV / EBITDA"], fcf_yield: ["Higher free cash flow yield", "Lower free cash flow yield"], net_leverage: ["More debt relative to EBITDA", "Less debt relative to EBITDA"], log_ev: ["Larger", "Smaller"], ebitda_margin: ["Higher EBITDA margins", "Lower EBITDA margins"], capex_to_ebitda: ["More capital-intensive", "Less capital-intensive"], vs_52w_high: ["Closer to 52-week high", "Further below 52-week high"], dual_class: ["More often dual-class", "Less often dual-class"] };
  $main.innerHTML = `<section><h1 style="max-width:16ch">What ${D.length} Canadian take-privates show</h1>
  <p class="dek" style="max-width:60ch">Six findings from the deal database and the radar's backtest. The samples are small, so treat each one as a pattern worth checking, not a law.</p></section>

  <section class="finding"><div><h2>Buyers paid for growth they would have to create</h2>
  <p>Run each arm's-length deal through a plain LBO: today's debt limits, the high-yield borrowing cost on the announcement date, margins held flat and a sale at the multiple paid. To earn the 20% a year that private equity targets, PE buyers needed EBITDA to grow a median <b>${pct(peReq, 1)}</b> a year at the prices they paid.</p>
  <p>That is about five times the 3% the model assumes, so the gap is the buyer's plan: add-on acquisitions, cost cuts, margin expansion, or paying a premium because the buyer can use the business in ways the market can't. For comparison, the median company on today's radar would need ${pct(uniReq, 1)} at a typical premium.</p>
  <p class="callout">Infrastructure and pension buyers, who accept lower returns over longer holds, needed much less: ${pct(s.required_growth_std_by_archetype?.Infrastructure?.median, 1)} (${s.required_growth_std_by_archetype?.Infrastructure?.n} deals) and ${pct(s.required_growth_std_by_archetype?.Pension?.median, 1)} (${s.required_growth_std_by_archetype?.Pension?.n} deal${s.required_growth_std_by_archetype?.Pension?.n === 1 ? "" : "s"}).</p></div>
  <div class="chart"><p class="chart-title">Yearly EBITDA growth needed to hit the buyer's target return at the price paid</p>
  ${slot((w) => dotRows(okD.map((x) => ({ label: shortName(x.company), a: x.required_growth_std, color: BUYER_VAR[x.archetype], tip: `${esc(x.company)}: ${pct(x.required_growth_std, 1)} a year for a ${pct(x.hurdle_std)} target` })), { w, domain: [0, 0.25], ticks: [0, 0.05, 0.1, 0.15, 0.2, 0.25], fmt: (v) => pct(v), aLabel: "growth needed" }))}
  <div class="radar-legend">${["PE", "Pension", "Infrastructure"].map((b) => `<span class="key">${swatch(b)}${BUYER_LABEL[b]}</span>`).join("")}</div>
  ${dataTable(["Deal", "Buyer type", "Growth needed", "Return at 3% growth"], okD.map((x) => [esc(x.company), esc(x.buyer_type), pct(x.required_growth_std, 1), pct(x.implied_irr_std, 1)]))}</div></section>

  <section class="finding"><div><h2>Adjusted EBITDA does a lot of the work</h2>
  <p>On EBITDA built straight from the financial statements, buyers paid a median <b>${mult(s.ev_ebitda_std_paid.median)}</b>. On the adjusted EBITDA the companies reported themselves, the same deals look like <b>${mult(s.ev_ebitda_adj_paid.median)}</b>. Adjusted EBITDA was a median ${(s.adj_to_std_ebitda.median).toFixed(2)} times the reported figure.</p>
  <p>The gap is widest in software and post-merger companies, where restructuring, stock compensation and acquisition costs are added back. A screen that uses adjusted numbers makes these companies look much cheaper than the statements say.</p></div>
  <div class="chart"><p class="chart-title">EV / EBITDA paid: reported (filled) and company-adjusted (open)</p>
  ${slot((w) => dotRows(both.map((x) => ({ label: shortName(x.company), a: x.ev_ebitda_std_paid, b: x.ev_ebitda_adj_paid })), { w, domain: [0, 50], ticks: [0, 10, 20, 30, 40, 50], fmt: (v) => v.toFixed(1) + "x", aLabel: "reported", bLabel: "adjusted" }))}
  ${dataTable(["Deal", "Reported", "Adjusted", "Adjusted / reported EBITDA"], both.map((x) => [esc(x.company), mult(x.ev_ebitda_std_paid), mult(x.ev_ebitda_adj_paid), ok(x.adj_to_std_ebitda) ? x.adj_to_std_ebitda.toFixed(2) + "x" : "–"]))}</div></section>

  <section class="finding"><div><h2>A third over the market price, with a wide spread</h2>
  <p>The median premium to the unaffected share price was <b>${pct(s.premium.median)}</b>, and the middle half of deals fell between ${pct(s.premium.p25)} and ${pct(s.premium.p75)}.</p>
  <p>Buyers that already controlled the company paid a median ${pct(ctrl.controlling.median)} (${ctrl.controlling.n} deals), against ${pct(ctrl.other.median)} for everyone else. ${ctrl.controlling.median < ctrl.other.median ? "Minority holders have less leverage when the buyer already owns most of the votes." : "Control did not buy a discount: Canadian rules (MI 61-101) give the minority a separate vote and an independent valuation, and at Hudson's Bay activist pressure and a rival bid lifted the price from C$9.45 to C$11.00."}</p></div>
  <div class="chart"><p class="chart-title">Premium to the unaffected share price</p>
  ${slot((w) => dotRows(prem.map((x) => ({ label: shortName(x.company), a: x.premium, color: BUYER_VAR[x.archetype] || "var(--ink-3)" })), { w, domain: [0, 1.6], ticks: [0, 0.4, 0.8, 1.2, 1.6], fmt: (v) => pct(v), refs: [{ x: s.premium.median, label: `Median ${pct(s.premium.median)}` }], aLabel: "premium" }))}
  ${dataTable(["Deal", "Buyer", "Premium", "Buyer already held"], prem.map((x) => [esc(x.company), esc(x.buyer_type), pct(x.premium), ok(x.buyer_prior_stake_pct) ? x.buyer_prior_stake_pct + "%" : "–"]))}</div></section>

  <section class="finding"><div><h2>Some deals were priced in before they were signed</h2>
  <p>When a sale process leaks or is announced, the stock moves before the deal does. Measured from the unaffected price, this share of the final premium was already in the stock on the day before signing.</p>
  <p>Anyone who buys on the rumour gets the rest; anyone who waits for the announcement gets what's left. The radar uses each target's unaffected price, so these run-ups don't flatter the backtest.</p></div>
  <div class="chart"><p class="chart-title">Share of the premium already in the price before the deal was announced</p>
  ${slot((w) => barRows(leak.map((x) => ({ label: shortName(x.company), value: x.premium_priced_in_share })), { w, domain: [0, 1], fmt: (v) => pct(v) }))}
  ${dataTable(["Deal", "Unaffected price", "Day before signing", "Offer"], leak.map((x) => [esc(x.company), money(x.undisturbed_price, x.currency), money(x.pre_announce_close, x.currency), money(x.offer_price, x.currency)]))}</div></section>

  <section class="finding"><div><h2>What targets looked like before their deals</h2>
  <p>Comparing each target's pre-deal numbers with today's TSX universe shows which traits separate them. A bar to the right means targets had more of the trait than a typical TSX company; the length shows how cleanly it separates them (1 would be perfect separation).</p>
  <p>The radar's target-profile score uses these separations as its weights, shrunk toward zero when few deals have the number.</p></div>
  <div class="chart"><p class="chart-title">How strongly each trait separated targets from the TSX universe</p>
  ${slot((w) => barRows(feats.map(([f, v]) => ({ label: v.label, value: (v.auc - 0.5) * 2, color: v.auc >= 0.5 ? "var(--c-lbo)" : "var(--c-profile)", tip: `${featWords[f] ? featWords[f][v.auc >= 0.5 ? 0 : 1] : v.label} (${v.n_targets} targets)` })), { w, domain: [-1, 1], zero: 0, fmt: (v) => (v >= 0 ? "+" : "") + v.toFixed(2) }))}
  ${dataTable(["Trait", "Targets with data", "Median target", "Median TSX company", "Weight in score"], feats.map(([f, v]) => [esc(v.label), v.n_targets, ok(v.target_median) ? v.target_median.toFixed(2) : "–", ok(v.universe_median) ? v.universe_median.toFixed(2) : "–", pct(v.weight)]))}</div></section>

  <section class="finding"><div><h2>Does the radar find past targets?</h2>
  <p>Each past target with complete data was scored with its own pre-deal numbers and the credit conditions of its day, then ranked against today's universe. Its own deal was left out when setting the profile weights.</p>
  <p>The median past target lands at the <b>${Math.round(bt.summary.median_percentile * 100)}th</b> percentile; ${pct(bt.summary.top_quintile_share)} land in the top fifth, against 20% for a random pick. Ranking by cheapest EV / EBITDA puts the same companies at a median ${pct(bt.summary.cheapest_rule_median_percentile)}.</p>
  <p class="callout">This is an approximation with ${bt.summary.n_scored} deals: targets are ranked against today's companies, not the market of their time. A proper point-in-time backtest needs historical data for every TSX company and is the next version.</p></div>
  <div class="chart"><p class="chart-title">Percentile rank of past targets: radar score (filled) and cheapest-multiple screen (open)</p>
  ${slot((w) => dotRows(btD.map((x) => ({ label: `${shortName(x.company)} (${x.year})`, a: x.percentile, b: x.cheapness_percentile })), { w, domain: [0, 1], ticks: [0, 0.2, 0.4, 0.6, 0.8, 1], fmt: (v) => pct(v), refs: [{ x: 0.8, label: "Top fifth" }], aLabel: "radar percentile", bLabel: "cheapest-multiple percentile" }))}
  ${dataTable(["Deal", "Radar percentile", "Cheapest-multiple percentile", "Score"], btD.map((x) => [esc(x.company), pct(x.percentile), pct(x.cheapness_percentile), x.score.toFixed(0)]))}</div></section>`;
}

/* ---------- method page ---------- */
function viewMethod() {
  const m = S.meta, b = m.buyers, cr = m.credit;
  $main.innerHTML = `<section class="prose"><h1 style="max-width:14ch">How the radar works, and what it can't see</h1>
  <p class="dek">The model is deliberately plain so its assumptions are visible. Everything here is computed from public data and rebuilt with one command.</p>
  <h2>What counts as a take-private</h2>
  <p>A financial buyer (a private equity fund, a pension fund or an infrastructure fund, alone or with management) buying all the shares of a TSX-listed company so it stops trading. Sales to another operating company are left out: a strategic buyer pays for synergies this model can't see.</p>
  <h2>The universe</h2>
  <p>Members of the S&amp;P/TSX Composite, minus banks, insurers, asset managers and REITs, whose balance sheets don't fit a buyout model. Companies with negative EBITDA are left out, and so are companies whose statements disagree badly with their trailing numbers, because that usually means the business changed after the last annual report. ${m.n_universe} members, ${m.n_in_model} pass these checks, ${m.n_ranked} are ranked.</p>
  <h2>Data rules</h2>
  <ul><li>EBITDA is operating profit plus depreciation and amortization from the latest annual statements. Company-adjusted EBITDA is shown next to it but never used in the score.</li>
  <li>Debt excludes lease liabilities; cash excludes short-term investments. Where a company doesn't report lease payments, 15% of its lease liability is deducted from free cash flow as an estimate, and the company page says so.</li>
  <li>For past deals, the snapshot is the unaffected date in the deal documents: the last trading day before the first media report, strategic review or announcement. Financials come from the last annual report filed before that date.</li>
  <li>Where a number couldn't be found, it's left blank. Nothing is filled with a guess.</li></ul>
  <h2>The score</h2>
  <p>${Math.round(m.weights.lbo * 100)}% LBO math, ${Math.round(m.weights.profile * 100)}% target profile and ${Math.round(m.weights.sector * 100)}% sector record, multiplied by a size factor that is 1 up to C$${m.feasibility.full / 1000}B of enterprise value and falls to 0 at C$${m.feasibility.zero / 1000}B. Each part is a percentile within the ranked universe, so the score says how a company compares with its peers today.</p>
  <h3>LBO math</h3>
  <p>The average of three percentiles: the EBITDA growth a PE buyer would need at today's price plus the median premium (${pct(m.median_premium)}), how far above today's price the best-fit buyer could go, and how rarely the debt breaks a covenant in the Monte Carlo.</p>
  <h3>Target profile</h3>
  <p>Size, EBITDA margin, capex intensity, leverage, valuation, free cash flow yield and dual-class shares. Each trait's weight is how well it separated past targets from today's universe (the area under the ROC curve, shrunk toward no signal when few deals have the number).</p>
  <h3>Sector record</h3>
  <p>How often arm's-length take-privates happened in the sector relative to its share of the universe, smoothed so a sector with no deals isn't treated as impossible.</p>
  <h2>The LBO model</h2>
  <p>Annual model: buy at the offer price, refinance existing net debt, raise new debt up to the tightest of the leverage cap, an interest-cover floor and a minimum equity cheque, sweep all free cash flow into debt repayment, pay ${pct(0.265, 1)} cash tax, keep capex and lease payments at their current share of EBITDA, and sell at the multiple paid. A buyer that pays more than a typical offer (today's price plus the median premium) is assumed to sell at the typical offer's multiple, not its own higher one. Cost of debt is the ICE BofA US high-yield effective yield (${pct(cr.hy_yield, 1)} on ${day(cr.as_of)}); for deals before its history starts, Moody's Baa yield plus 2.0%.</p>
  <div class="table-scroll"><table><thead><tr><th>Buyer</th><th class="num">Target return</th><th class="num">Hold</th><th class="num">Max debt / EBITDA</th><th class="num">Min interest cover</th><th class="num">Min equity</th><th class="num">Fees</th></tr></thead><tbody>
  ${Object.entries(b).map(([k, v]) => `<tr><td>${swatch(k)} ${esc(v.label)}</td><td class="num">${pct(v.hurdle)}</td><td class="num">${v.hold} years</td><td class="num">${v.max_lev.toFixed(1)}x</td><td class="num">${v.min_cov.toFixed(2)}x</td><td class="num">${pct(v.min_equity)}</td><td class="num">${pct(v.fees)}</td></tr>`).join("")}
  </tbody></table></div>
  <p>Credit conditions follow the high-yield spread: below 3.5% is easy credit (+0.75x leverage, 0.75% cheaper), above 5% is tight (−1.0x leverage, 1.5% dearer). Today's spread is ${(cr.hy_oas * 100).toFixed(2)}%. Infrastructure funds are only treated as realistic buyers for utilities, pipelines, railways, telecom and similar assets; pension funds for those plus businesses whose de-levered volatility is 20% or less.</p>
  <h2>Monte Carlo</h2>
  <p>10,000 runs of the same buyout with yearly EBITDA growth drawn around ${pct(m.base_growth)} with persistent shocks (correlation 0.4 from one year to the next). The size of the swings is the stock's one-year volatility with the effect of debt removed, between 5% and 35%. A run breaks a covenant if debt goes above ${7}x EBITDA or EBITDA falls below 1.5x interest in any year.</p>
  <h2>What the radar can't see</h2>
  <ul><li>Private approaches, board appetite and founder intentions, which decide most deals.</li>
  <li>Regulatory limits such as foreign-ownership rules (airlines, telecom, broadcasting) and Investment Canada reviews.</li>
  <li>Operating plans: margin improvement, add-on acquisitions and synergies with a buyer's other companies. That's why the model shows the growth a buyer would need rather than a single price.</li>
  <li>Controlled companies: a family or founder with voting control can block any deal regardless of price.</li></ul>
  <h2>Sources</h2>
  <ul><li>Deal terms: company and buyer press releases, management information circulars and law-firm deal notes; each deal links its source.</li>
  <li>Which deals count: announced take-privates of TSX-listed companies by a financial buyer or a buyer group, including one called off before the shareholder vote (Dorel) and one still pending (Capital Power). The implied-return and required-growth figures leave out squeeze-outs by a holder that already owned more than half, and Fairfax's two deals, because a permanent-capital holding company has no fund hurdle to test. Fields that could not be found in a primary or reputable source are left blank, never estimated.</li>
  <li>Pre-deal financials: annual reports, SEC filings and earnings releases; recent deals and the live universe use Yahoo Finance's standardized statements.</li>
  <li>Credit and rates: ICE BofA US High Yield series and Moody's Baa yield via FRED; USD/CAD and the overnight rate from the Bank of Canada.</li></ul>
  <p>The code, data and tests are on <a href="https://github.com/Mcolomby3/takeprivate-radar">GitHub</a>.</p></section>`;
}

/* ---------- boot ---------- */
load().then(route).catch((e) => { $main.innerHTML = `<p class="error">The data didn't load (${esc(e.message)}). If you opened the file directly, serve the folder instead: <code>python3 -m http.server</code> inside <code>site/</code>.</p>`; });
