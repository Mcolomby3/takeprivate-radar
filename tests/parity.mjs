// node tests/parity.mjs  -  JS engine must match the Python engine.
import fs from "node:fs";
import { maxPrice, irrAtPrice, requiredGrowth, simulate } from "../site/js/lbo.js";
const cases = JSON.parse(fs.readFileSync(new URL("./parity_fixture.json", import.meta.url)));
let worst = { price: 0, irr: 0, g: 0, breach: 0, hit: 0 }, fails = 0;
for (const c of cases) {
  const mp = maxPrice(c.co, c.buyer, c.kd), irr = irrAtPrice(c.co, c.buyer, c.typical, c.kd), rg = requiredGrowth(c.co, c.buyer, c.typical, c.kd);
  const mc = simulate({ ...c.co, growth: 0.03 }, c.buyer, c.typical, c.kd, c.sigma);
  const dp = (mp === null || c.max_price === null) ? (mp === c.max_price ? 0 : 1) : Math.abs(mp / c.max_price - 1);
  const dg = (rg === null || c.req_growth === null) ? (rg === c.req_growth ? 0 : 1) : Math.abs(rg - c.req_growth);
  const d = { price: dp, irr: Math.abs(irr - c.irr), g: dg, breach: Math.abs(mc.p_breach - c.p_breach), hit: Math.abs(mc.p_hit_hurdle - c.p_hit) };
  for (const k in d) worst[k] = Math.max(worst[k], d[k]);
  if (d.price > 1e-3 || d.irr > 1e-9 || d.g > 1e-4 || d.breach > 0.02 || d.hit > 0.02) { fails++; console.log("MISMATCH", c.ticker, c.archetype, d); }
}
console.log(`${cases.length} cases, ${fails} mismatches; worst gaps`, Object.fromEntries(Object.entries(worst).map(([k, v]) => [k, +v.toFixed(5)])));
process.exit(fails ? 1 : 0);
