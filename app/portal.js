// The year-round portal: adding one event at a time, the activity list, and the tax at the end of each month.
// Everything is kept in the normal profile fields, so the steps, the result and the agent see the same entries.
const Portal = (() => {
const { ASSET, MONTHS } = Ask;
const HELD = Object.fromEntries(ASSET), ONE = [["STI", "STI bonus"], ["LTI", "LTI paid in cash"], ["JOINING_BONUS", "Joining bonus"], ["RETENTION_BONUS", "Retention bonus"], ["REFERRAL_BONUS", "Referral bonus"], ["OTHER", "Other one-time pay"]];
const TAXES = [["advance", "Advance tax"], ["self_assessment", "Self-assessment tax"], ["tcs", "TCS on money sent abroad"]];
const lastDay = m => { const [y, n] = m.split("-").map(Number); return `${m}-${String(new Date(Date.UTC(y, n, 0)).getUTCDate()).padStart(2, "0")}`; };
const START = MONTHS[0] + "-01", END = lastDay(MONTHS.at(-1));
const inYear = d => d >= START && d <= END;
const need = (ok, say) => { if (!ok) throw new Error(say); };
const some = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== ""));

// Purchases of the same investment, together. "units" is set only when every purchase is complete and has units.
function groups(p) {
  const out = new Map();
  (p.holdings || []).forEach((r, i) => { const k = `${Sheet.norm(r.name) || "#" + i}|${r.asset || ""}`; if (!out.has(k)) out.set(k, { name: r.name || HELD[r.asset] || "Investment", asset: r.asset, lots: [] }); out.get(k).lots.push({ r, i }); });
  return [...out.values()].map(g => ({ ...g, units: g.lots.every(l => l.r.units > 0 && l.r.asset && l.r.buy_date && l.r.invested !== undefined) ? g.lots.reduce((a, l) => a + l.r.units, 0) : 0 }));
}

// What each quick form asks. "v" holds the answers so far.
function fields(kind, v, p, vests) {
  const date = (k, label) => ({ k, label, t: "date" }), num = (k, label, hint) => ({ k, label, t: "num", hint }), sel = (k, label, options) => ({ k, label, t: "select", options }), text = (k, label) => ({ k, label, t: "text" });
  if (kind === "invest") {
    const what = sel("what", "What did you invest in?", [["fd", "Fixed deposit"], ...ASSET.filter(a => a[0] !== "sgb_original_redeemed"), ["80c", "PPF, life insurance or other 80C"], ["nps", "NPS, from my own money"]]);
    if (v.what === "80c" || v.what === "nps") return [what, num("amount", "Amount, ₹", "Counts only in the old regime")];
    if (v.what === "fd") return [what, text("name", "Bank"), num("amount", "Amount, ₹"), date("date", "Opened on"), num("rate", "Interest rate, % a year"), date("maturity", "Matures on")];
    return [what, text("name", "Name"), num("amount", "Amount you paid, ₹"), date("date", "Bought on"), num("units", "Units", "Leave empty if you don't know. With units, selling a part is easier.")];
  }
  if (kind === "edit") return [sel("asset", "What it is", ASSET), text("name", "Name"), date("buy_date", "Bought on"), num("invested", "Amount you paid, ₹"), num("units", "Units", "Leave empty if you don't know"), num("current_value", "Value now, ₹", "Leave empty if you don't know")];
  if (kind === "sell") {
    const own = groups(p).filter(g => g.units), whole = new Set(own.flatMap(g => g.lots.map(l => l.i)));
    const from = [...own.map(g => ["u" + g.lots[0].i, `${g.name}, ${+g.units.toFixed(4)} units`]), ...(p.holdings || []).map((h, i) => [`h${i}`, `${h.name || HELD[h.asset] || "Investment"}${h.buy_date ? `, bought ${new Date(h.buy_date + "T12:00").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}` : ""}`, h]).filter((x, i) => !whole.has(i) && x[2].asset && x[2].buy_date && x[2].invested).map(x => x.slice(0, 2)),
      ...(p.rsu_grants || []).map((g, i) => [`g${i}`, `RSU shares: ${Tax.grantName(g)}`]), ["new", "Something not in my list"]];
    const what = sel("what", "What did you sell?", from), w = v.what || "";
    if (w[0] === "u") { const g = own.find(g => "u" + g.lots[0].i === w), left = (g?.lots || []).filter(l => l.r.buy_date <= (v.date || "9")).reduce((a, l) => a + l.r.units, 0); return [what, date("date", "Sold on"), num("units", "Units you sold", `You had ${+left.toFixed(4)}. The oldest units count as sold first.`), num("amount", "Money you got in total, ₹"), num("expenses", "Charges, ₹", "Leave empty if none")]; }
    if (w[0] === "h") return [what, date("date", "Sold on"), num("amount", "Money you got, ₹"), sel("part", "How much of it did you sell?", [["all", "All of it"], ["some", "Only a part"]]), ...(v.part === "some" ? [num("cost", "What that part had cost you, ₹")] : []), num("expenses", "Charges, ₹", "Leave empty if none")];
    if (w[0] === "g") { const g = p.rsu_grants[+w.slice(1)], cur = g?.currency || "INR", left = (vests || []).filter(x => x.grant === Tax.grantName(g || {}) && x.date <= (v.date || "9")).reduce((a, x) => a + x.left, 0);
      return [what, date("date", "Sold on"), num("units", "Number of shares", v.date ? `${+left.toFixed(4)} vested and unsold` : ""), num("price", `Price per share, ${cur}`), ...(cur === "INR" ? [] : [num("fx", `Rupees for 1 ${cur}`)]), num("expenses", "Charges, ₹", "Leave empty if none")]; }
    if (w === "new") return [what, sel("asset", "What was it?", ASSET), text("name", "Name"), date("buy", "Bought on"), num("cost", "What it had cost you, ₹"), date("date", "Sold on"), num("amount", "Money you got, ₹"), num("expenses", "Charges, ₹", "Leave empty if none")];
    return [what];
  }
  if (kind === "income") {
    const what = sel("what", "What kind of income?", [...ONE.map(([k, t]) => ["one:" + k, t]), ...Object.entries(Tax.OTHER).map(([k, t]) => ["other:" + k, t])]);
    return !v.what ? [what] : [what, num("amount", "Amount before tax, ₹", v.what === "other:fd_interest" ? "Leave it out if you already added the FD. Its interest is counted for you." : ""), date("date", "Received on"), ...(v.what.startsWith("other:") ? [num("tds", "Tax already cut (TDS), ₹", "Leave empty if none")] : []), text("note", "Note")];
  }
  return [sel("what", "What did you pay?", TAXES), num("amount", "Amount, ₹"), date("date", "Paid on")];
}

// Adds the event to the profile. Throws a plain sentence when something is missing.
function apply(p, kind, v, vests) {
  for (const f of fields(kind, v, p, vests)) if (!f.hint?.startsWith("Leave empty") && !["name", "note"].includes(f.k)) need(v[f.k] !== undefined && v[f.k] !== "", `Add: ${f.label.replace(/[?,].*$/, "").toLowerCase()}.`);
  need(!v.date || /^20\d\d-/.test(v.date), "Check the date.");
  if (kind === "edit") { need(/^(19|20)\d\d-/.test(v.buy_date) && v.buy_date <= END, "Check the date."); const { i, ...r } = v; p.holdings[i] = some({ ...p.holdings[i], ...r }); for (const k of ["units", "current_value", "name"]) if (r[k] === undefined) delete p.holdings[i][k]; return "holdings"; }
  if (kind === "invest") {
    if (v.what === "80c" || v.what === "nps") { const k = v.what === "80c" ? "s123_80c" : "nps_own_80ccd1b"; p.deductions = { ...p.deductions, [k]: (p.deductions?.[k] || 0) + v.amount }; return "deductions"; }
    need(v.date <= END, "This app covers dates up to 31 March 2027.");
    if (v.what === "fd") { need(v.maturity > v.date, "The FD must mature after it was opened."); need(v.rate >= 1 && v.rate < 30, "Enter the rate as a percentage, such as 7."); (p.fixed_deposits ??= []).push(some({ bank: v.name, principal: v.amount, rate: v.rate, start: v.date, maturity: v.maturity, compounding: "quarterly" })); return "fixed_deposits"; }
    (p.holdings ??= []).push(some({ name: v.name, asset: v.what, buy_date: v.date, units: v.units, invested: v.amount })); return "holdings";
  }
  need(inYear(v.date), "This app counts tax for April 2026 to March 2027, so the date must fall in that year.");
  if (kind === "sell") {
    if (v.what[0] === "g") { const g = p.rsu_grants[+v.what.slice(1)]; (g.sales ??= []).push(some({ date: v.date, units: v.units, price: v.price, fx: v.fx, expenses_inr: v.expenses })); return "rsu_grants"; }
    if (v.what[0] === "u") {
      const g = groups(p).find(g => "u" + g.lots[0].i === v.what); need(g && v.units > 0, "Enter the units you sold.");
      const { parts, left } = Sheet.takeFirst(g.lots.map(l => l.r), v.units, v.date); need(!left, `You had only ${+(v.units - left).toFixed(4)} units on that date.`);
      let got = v.amount, paid = v.expenses || 0;  // the last part takes what rounding leaves
      parts.forEach((x, n) => { const last = n === parts.length - 1, part = t => Math.round(t * x.units / v.units * 100) / 100, a = last ? got : part(v.amount), e = last ? paid : part(v.expenses || 0); got = +(got - a).toFixed(2); paid = +(paid - e).toFixed(2);
        (p.capital_gains ??= []).push(some({ name: x.lot.name, asset: x.lot.asset, buy_date: x.lot.buy_date, sell_date: v.date, units: x.units, cost: x.cost, sale_value: a, expenses: e || undefined })); });
      p.holdings = p.holdings.filter(h => h.units !== 0); if (!p.holdings.length) delete p.holdings;
      return "capital_gains";
    }
    let sale = { name: v.name, asset: v.asset, buy_date: v.buy, cost: v.cost };
    if (v.what[0] === "h") {
      const i = +v.what.slice(1), h = p.holdings[i], part = v.part === "some";
      need(!part || v.cost < h.invested, "The part you sold must have cost less than the whole investment.");
      sale = { name: h.name, asset: h.asset, buy_date: h.buy_date, cost: part ? v.cost : h.invested };
      if (part) { if (h.current_value) h.current_value = Math.round(h.current_value * (1 - v.cost / h.invested)); h.invested = +(h.invested - v.cost).toFixed(2); } else p.holdings.splice(i, 1);
      if (!p.holdings.length) delete p.holdings;
    }
    need(v.date >= sale.buy_date, "The sale date is before you bought it.");
    (p.capital_gains ??= []).push(some({ ...sale, sell_date: v.date, sale_value: v.amount, expenses: v.expenses })); return "capital_gains";
  }
  const [group, type] = v.what.split(":");
  if (kind === "tax") { (p.taxes_paid ??= []).push({ type: v.what, amount: v.amount, date: v.date }); return "taxes_paid"; }
  if (group === "one") { (p.one_time ??= []).push(some({ type, date: v.date, amount: v.amount, note: v.note })); return "one_time"; }
  (p.other_income ??= []).push(some({ type, date: v.date, amount: v.amount, tds: v.tds, note: v.note })); return "other_income";
}

const isLong = (asset, buy, sell, rules) => { const from = Tax.longTermFrom(asset, buy, rules); return from !== null && sell >= from; };
// Every dated entry, newest first. "k" and "i" point to the profile entry; entries without them come from salary or vesting.
function events(p, res, rules, today) {
  const out = [], put = (date, kind, title, amount, more = {}) => out.push({ date: date || "", kind, title, amount: amount || 0, ...more }), each = (k, f) => (p[k] || []).forEach((r, i) => f(r, { k, i }));
  each("holdings", (r, at) => put(r.buy_date, "Invested", r.name || HELD[r.asset] || "Investment", r.invested, { ...at, page: "held" }));
  each("fixed_deposits", (r, at) => put(r.start, "Invested", r.bank ? `FD, ${r.bank}` : "Fixed deposit", r.principal, { ...at, page: "fd" }));
  each("capital_gains", (r, at) => { let tag = ""; if (r.asset && r.buy_date && r.sell_date && r.cost !== undefined && r.sale_value !== undefined) { const g = r.sale_value - r.cost - (r.expenses || 0); try { tag = `${isLong(r.asset, r.buy_date, r.sell_date, rules) ? "Long" : "Short"}-term ${g < 0 ? "loss" : "gain"}`; } catch { /* unfinished entry */ } put(r.sell_date, "Sold", r.name || HELD[r.asset], r.sale_value, { ...at, page: "sold", tag, gain: g }); } else put(r.sell_date, "Sold", r.name || "Investment", r.sale_value, { ...at, page: "sold" }); });
  each("one_time", (r, at) => put(r.date, "Income", (ONE.find(o => o[0] === r.type) || [0, r.type === "RSU" ? "Shares taxed on payslip" : r.type || "Bonus"])[1], r.amount, { ...at, page: "bonus" }));
  each("other_income", (r, at) => put(r.date, "Income", Tax.OTHER[r.type] || "Income", r.amount, { ...at, page: "income" }));
  each("taxes_paid", (r, at) => put(r.date, "Tax paid", (TAXES.find(t => t[0] === r.type) || [0, "Tax"])[1], r.amount, { ...at, page: "other-tax" }));
  (p.rsu_grants || []).forEach(g => (g.sales || []).forEach(s => { if (s.date && s.units && s.price) put(s.date, "Sold", Tax.grantName(g), s.units * s.price * (s.fx || 1), { page: "awards" }); }));
  if (res) {
    for (const v of res.facts.vests) if (v.date <= today) put(v.date, "Income", `${v.grant}: ${+v.units.toFixed(4)} shares vested`, v.value, { page: "awards" });
    for (const m in res.facts.by_month) if (m <= today.slice(0, 7) && res.facts.by_month[m].salary) put(lastDay(m), "Income", "Salary", res.facts.by_month[m].salary, { page: "salary" });
  }
  return out.sort((a, b) => a.date < b.date ? 1 : a.date > b.date ? -1 : 0);
}

// The tax if the year had stopped at the end of month m: only what was received by then is counted.
function monthEnd(p, m, rules, regime) {
  const end = lastDay(m), q = JSON.parse(JSON.stringify(p));
  delete q.from_month;
  if (q.taxes_paid) q.taxes_paid = q.taxes_paid.filter(t => !t.date || t.date <= end);
  const r = Tax.run(q, { ...rules, end }), f = r.facts, day = (l, k, d) => l.filter(x => (x[k] || "").slice(0, 7) === m).reduce((a, x) => a + d(x), 0), c = f.by_month[m] || { salary: 0, bonus: 0, rsu: 0 };
  return { m, tax: r.both[regime].payable, paid: Object.values(r.credits).reduce((a, x) => a + x, 0), company: c.salary + c.bonus + c.rsu, other: day(q.other_income || [], "date", x => x.amount || 0), gains: day(f.gains, "sell", x => x.gain) };
}
function months(p, rules, regime) {
  let before = 0;
  return MONTHS.map(m => { const x = monthEnd(p, m, rules, regime); x.added = x.tax - before; before = x.tax; x.aside = Math.max(0, x.tax - x.paid); return x; });
}
return { groups, fields, apply, events, months, lastDay };
})();
