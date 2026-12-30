// Reads an investment list from Excel or CSV in the browser. Nothing is sent to Claude.
// Works with one row per investment (with or without its sale) and with buy and sell rows, matched first in, first out.
const Sheet = (() => {
const FIELD = { name: "Name", type: "Type of investment", action: "Buy or sell", buy_date: "Date bought", units: "Units bought", buy_price: "Price per unit when bought", cost: "Total amount paid",
  value: "Total value now", now_price: "Price per unit now", sell_date: "Date sold", sell_units: "Units sold", sell_price: "Price per unit when sold", sale_value: "Total money from sale", expenses: "Charges",
  rate: "Interest rate, % a year", maturity: "Maturity date", currency: "Currency", fx: "Rupees for 1 unit of that currency" };
const OUT = "(sell|sold|sale|exit|redemption|redeem\\w*)", IN = "(buy|bought|purchase\\w*|acqui\\w*|invest\\w*|start|open\\w*|deposit|book\\w*)";
// The first pattern that fits a heading wins, so narrow ones come first.
const RULE = [["", /^(isin|folio|pan|account|a\/c|demat|sr|s\.? ?no|sl|#|remarks?|notes?|broker|platform|amc$|source|order|trade (id|no)|exchange$|xirr|returns?|p ?& ?l|p\/l|gain|profit|loss|unreali[sz]ed|reali[sz]ed|absolute|net chg|day chg|sub.?category|status|holding period|nominee)/],
  ["fx", /exchange rate|\bfx\b|forex|usd ?.? ?inr|conversion/], ["currency", /^(currency|ccy)/], ["action", /(transaction|trade|order|txn)s? ?type|buy ?(\/|or) ?sell|^(action|side|transaction)$/],
  ["maturity", /matur.*(date|on)|^maturity$|due date/], ["", /matur/], ["rate", /interest rate|rate of interest|^(roi|interest|coupon|rate)( ?\(?%.*)?$|% p\.?a/],
  ["sell_date", new RegExp(`${OUT}.*(date|\\bon\\b)|date.*${OUT}`)], ["sell_units", new RegExp(`${OUT}.*(qty|quantity|units|shares)`)], ["sell_price", new RegExp(`${OUT}.*(price|rate|nav|avg|average)`)], ["sale_value", new RegExp(`${OUT}.*(value|amount|amt|proceeds|total)|^proceeds|^(sale|sold|sold for)$`)],
  ["buy_date", new RegExp(`${IN}.*(date|\\bon\\b)|date.*${IN}|^(trade|transaction|txn)? ?date\\b|^bought$`)],
  ["now_price", /^(ltp|cmp)\b|(current|cur\.?|market|latest|last|closing|present).*(price|nav|rate)/], ["value", /(current|cur\.?|market|present|latest|closing).*(val|amount|worth)|value now|^(current|today|now)$|^value$/],
  ["buy_price", /(avg|average).*|((buy|purchase|cost|unit|per share).*(price|nav|rate))|(price|nav|cost) ?(per|\/)|^(price|nav)\b/], ["units", /qty|quantity|\bunits?\b|no\.? of|number of|^shares$/],
  ["expenses", /brokerage|charges|fees|expenses/], ["cost", /invested|principal|amount|\bamt\b|\bcost\b|(buy|purchase|book|investment).*value|^(investment|purchase|buy) ?(\(.*\))?$/],
  ["type", /type|category|class|segment|kind/], ["name", /name|symbol|scrip|script|stock|scheme|security|instrument|company|particular|holding|asset|investment|fund|bank|description/]];
const DATES = ["buy_date", "sell_date", "maturity"], TEXTS = ["name", "type", "action", "currency"];
const some = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== ""));
const norm = s => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const cents = x => x === undefined ? undefined : Math.round(x * 100) / 100, fine = x => Math.round(x * 1e6) / 1e6;

// The app's own column names always fit. They come first.
const heading = h => (Object.entries(FIELD).find(([, l]) => l.toLowerCase() === String(h).trim().toLowerCase()) || RULE.find(([, r]) => r.test(String(h).toLowerCase().replace(/[\s_]+/g, " ").trim())) || [""])[0];
function mapRow(row) {
  const out = row.map(c => typeof c === "string" ? heading(c) : "");
  return out.map((f, i) => f && out.indexOf(f) === i ? f : "");
}
// Finds the heading row of one sheet and what each column means.
function tab(name, rows, dollars) {
  rows = rows.map(r => Array.from(r, c => c ?? "")).filter(r => r.some(c => c !== ""));
  let best = -1, most = 1;
  rows.slice(0, 30).forEach((r, i) => { const n = mapRow(r).filter(Boolean).length; if (n > most) { most = n; best = i; } });
  const known = best >= 0, head = (rows[known ? best : 0] || []).map(String), body = rows.slice((known ? best : 0) + 1), map = mapRow(head);
  // A column called "Type" can hold buy and sell instead of the kind of investment.
  const t = map.indexOf("type"), said = body.map(x => String(x[t] ?? "").trim()).filter(Boolean);
  if (t >= 0 && !map.includes("action") && said.filter(x => /^(buy|sell|purchase|redemption|b|s)$/i.test(x)).length > said.length / 2) map[t] = "action";
  return { name, head, rows: body, map, on: known && body.length > 0 && map.includes("name") && ["cost", "units", "sale_value", "buy_price"].some(f => map.includes(f)), foreign: !!dollars || head.some(h => /\busd\b|\$/i.test(h)) };
}
const MON = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
function iso(y, m, d) {
  if (y < 100) y += y < 70 ? 2000 : 1900;
  const t = new Date(Date.UTC(y, m - 1, d));
  return y > 1900 && y < 2100 && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? t.toISOString().slice(0, 10) : undefined;
}
function date(c, monthFirst) {
  if (typeof c === "number") return c > 7000 && c < 73000 ? new Date(Date.UTC(1899, 11, 30) + Math.floor(c) * 864e5).toISOString().slice(0, 10) : undefined;
  const s = String(c).trim().toLowerCase();
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/); if (m) return iso(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{4}|\d{2})\b/); if (m) return monthFirst ? iso(+m[3], +m[1], +m[2]) : iso(+m[3], +m[2], +m[1]);
  m = s.match(/^(\d{1,2})(?:st|nd|rd|th)?[-/. ]*([a-z]{3})[a-z]*[-/., ']*(\d{4}|\d{2})\b/); if (m && MON.includes(m[2])) return iso(+m[3], MON.indexOf(m[2]) + 1, +m[1]);
  m = s.match(/^([a-z]{3})[a-z]*[-/. ]*(\d{1,2})(?:st|nd|rd|th)?[-/., ]+(\d{4})\b/); if (m && MON.includes(m[1])) return iso(+m[3], MON.indexOf(m[1]) + 1, +m[2]);
  return undefined;
}
// 04/25/2023 can only be month first. One such date settles the whole sheet; otherwise the Indian order is used.
const monthFirst = t => t.rows.some(r => t.map.some((f, i) => DATES.includes(f) && /^\d{1,2}[-/.](1[3-9]|2\d|3[01])[-/.]\d{2,4}/.test(String(r[i]))));
function num(c) {
  if (typeof c === "number") return Number.isFinite(c) ? c : undefined;
  const s = String(c).toLowerCase().replace(/₹|rs\.?|inr|usd|\$|,|\s|%/g, ""), m = s.match(/^\(?(-?\d*\.?\d+)\)?(k|l|lakhs?|lacs?|cr|crores?)?(\/-)?$/);
  return m ? Math.abs(+m[1] * ({ k: 1e3, l: 1e5, c: 1e7 }[m[2]?.[0]] || 1)) : undefined;
}

// Best guess of the app's investment type. "" means the person must choose; "skip" leaves it out.
function guess(name, type, sheet, foreign) {
  const t = norm(type), all = norm(`${type || ""} ${name || ""}`), s = norm(sheet), any = `${all} ${s}`;
  if (/\b(ppf|epf|vpf|nps|insurance|ulip|sukanya|nsc|savings|cash|crypto\w*|bitcoin|recurring|rd)\b/.test(`${t} ${s}`) || /\b(ppf|epf|nps|sukanya|bitcoin|ethereum)\b/.test(all)) return "skip";
  if (/\b(stocks?|shares?|equit(y|ies))\b/.test(t) && !/fund|\bmf\b|etf/.test(all)) return /unlisted|pre ipo/.test(t) ? "unlisted_share" : foreign || /\b(us|usa|foreign|international|global)\b/.test(t) ? "foreign_share" : "listed_equity";
  if (/\bfds?\b|(fixed|term|bank) deposits?/.test(any)) return "fd";
  if (/\bsgb|sovereign gold/.test(all)) return "sgb";
  if (/(gold|silver).*(etf|bees)|(etf|bees).*(gold|silver)/.test(all)) return "gold_etf";
  if (/\b(gold|silver)\b/.test(t) || /^(digital |physical )?(gold|silver)( fund.*| coins?| bars?| jewel.*)?$/.test(norm(name))) return "gold";
  if (/\b(reit|invit)\b/.test(all)) return "reit_invit";
  if (/market linked|\bmld\b/.test(all)) return "market_linked_debenture";
  if (/\b(property|land|flat|plot|house|real estate|apartment)\b/.test(`${t} ${s}`)) return "property";
  const F = /mutual|\bmfs?\b|\bsips?\b|\bfunds?\b|\belss\b|\betfs?\b|bees\b/, E = /\b(stocks?|shares?|equit(y|ies)|demat)\b/;
  const fund = F.test(all) || F.test(s) && !E.test(s);  // a sheet called "Stocks and funds" settles nothing
  if (fund && foreign) return "foreign_fund";
  if (fund && /hybrid|balanced|international|global|nasdaq|\bus\b|multi asset|fund of funds?|\bfof\b/.test(all)) return "";
  if (fund && /debt|liquid|gilt|overnight|money market|bond|duration|banking (and )?psu|credit risk|income fund/.test(all)) return "debt_mf";
  if (/\b(bonds?|ncds?|debentures?)\b/.test(any)) return "";
  if (fund) return "equity_mf";
  if (foreign) return "foreign_share";
  return E.test(s) && !F.test(s) ? "listed_equity" : "";
}

// Takes units out of the oldest purchases first. Returns the parts sold and the units that had no purchase.
function takeFirst(lots, units, day) {
  const parts = [];
  let left = units;
  for (const lot of lots.filter(l => l.units > 0 && l.buy_date && l.buy_date <= day).sort((a, b) => a.buy_date < b.buy_date ? -1 : a.buy_date > b.buy_date ? 1 : 0)) {
    if (left <= 0.0005) break;
    const n = Math.min(left, lot.units), all = lot.units - n <= 0.0005, cost = all ? lot.invested : cents(lot.invested * n / lot.units);
    if (lot.current_value !== undefined) lot.current_value = cents(lot.current_value * (1 - n / lot.units));
    parts.push({ lot, units: fine(n), cost }); lot.units = all ? 0 : fine(lot.units - n); lot.invested = all ? 0 : cents(lot.invested - cost); left = fine(left - n);
  }
  return { parts, left: left <= 0.0005 ? 0 : left };
}

// Turns the chosen sheets into investments held, sales, fixed deposits and rows left out.
// types: normalised name to investment type, chosen by the person. rate: rupees for 1 dollar when a row has none.
function items({ tabs, types = {}, rate }) {
  const held = [], sold = [], fds = [], left = [], names = new Map();
  let needRate = false;
  for (const t of tabs.filter(t => t.on)) {
    const at = f => t.map.indexOf(f), usa = monthFirst(t), trades = [];
    for (const row of t.rows) {
      const r = {};
      t.map.forEach((f, i) => { if (!f || row[i] === "" || row[i] === undefined) return; r[f] = TEXTS.includes(f) ? String(row[i]).trim() : DATES.includes(f) ? date(row[i], usa) : num(row[i]); });
      const name = (r.name || "").slice(0, 80);
      if (!name || /^(grand |sub ?)?totals?\b/i.test(name) || !["cost", "units", "sale_value", "value", "buy_price"].some(f => r[f])) continue;
      const cur = (r.currency || "").toUpperCase(), foreign = cur ? !/^(INR|RS\.?|₹|RUPEES?)$/.test(cur) : t.foreign, key = norm(name);
      if (!names.has(key)) names.set(key, { key, name, asset: guess(name, r.type, t.name, foreign) });
      const asset = types[key] ?? names.get(key).asset;
      if (asset === "skip") { left.push({ name, why: "Left out" }); continue; }
      if (foreign && !r.fx && !rate) needRate = true;
      const x = foreign ? r.fx || rate || 0 : 1, rs = v => v === undefined ? undefined : cents(v * x);
      if (at("action") >= 0) {
        const a = (r.action || "").toLowerCase();
        const kind = /^(b|buy|bought|purchase\w*|sip.*|invest\w*|subscription|switch ?in|allot\w*|ipo)\b/.test(a) ? "buy" : /^(s|sell|sold|sale|redemption|redeem\w*|switch ?out|withdraw\w*)\b/.test(a) ? "sell" : "";
        if (!kind) { left.push({ name, why: `The app does not know how to handle "${(r.action || "an empty buy or sell").slice(0, 30)}"` }); continue; }
        const day = r.buy_date || r.sell_date, n = r.units ?? r.sell_units;
        trades.push({ kind, key, name, asset, day, units: n, amount: rs((kind === "sell" ? r.sale_value : undefined) ?? r.cost ?? r.sale_value ?? r.value ?? (n && (r.buy_price ?? r.sell_price) !== undefined ? n * (r.buy_price ?? r.sell_price) : undefined)), expenses: rs(r.expenses) });
        continue;
      }
      const invested = rs(r.cost ?? (r.buy_price === undefined ? undefined : (r.units || 1) * r.buy_price));
      if (asset === "fd") { fds.push(some({ bank: name, principal: invested, rate: r.rate === undefined ? undefined : fine(r.rate < 1 ? r.rate * 100 : r.rate), start: r.buy_date, maturity: r.maturity, compounding: "quarterly" })); continue; }
      const lot = { name, asset, buy_date: r.buy_date, units: r.units, invested, current_value: rs(r.value ?? (r.now_price === undefined ? undefined : (r.units || 1) * r.now_price)) };
      const proceeds = rs(r.sale_value ?? (r.sell_price === undefined ? undefined : (r.sell_units ?? r.units ?? 1) * r.sell_price));
      if (!r.sell_date && !proceeds) { held.push(some(lot)); continue; }
      const part = r.sell_units && r.units && r.sell_units < r.units - 0.0005 ? r.sell_units / r.units : 1, cost = invested === undefined ? undefined : cents(invested * part);
      sold.push(some({ name, asset, buy_date: r.buy_date, sell_date: r.sell_date, units: r.sell_units ?? r.units, cost, sale_value: proceeds, expenses: r.expenses ? rs(r.expenses) : undefined }));
      if (part < 1) held.push(some({ ...lot, units: fine(r.units - r.sell_units), invested: invested === undefined ? undefined : cents(invested - cost) }));
    }
    trades.sort((a, b) => (a.day || "9") < (b.day || "9") ? -1 : (a.day || "9") > (b.day || "9") ? 1 : a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : 0);
    const lots = {};
    for (const d of trades) {
      if (d.kind === "buy") { (lots[d.key] ??= []).push({ name: d.name, asset: d.asset, buy_date: d.day, units: d.units, invested: d.amount === undefined ? undefined : cents(d.amount + (d.expenses || 0)) }); continue; }
      const { parts, left: over } = d.day && d.units ? takeFirst((lots[d.key] || []).filter(l => l.invested !== undefined), d.units, d.day) : { parts: [], left: d.units };
      const share = n => d.units ? n / d.units : 1, sale = (n, more) => sold.push(some({ name: d.name, asset: d.asset, sell_date: d.day, units: n, sale_value: d.amount === undefined ? undefined : cents(d.amount * share(n)), expenses: d.expenses ? cents(d.expenses * share(n)) : undefined, ...more }));
      parts.forEach(p => sale(p.units, { buy_date: p.lot.buy_date, cost: p.cost }));
      if (over || !parts.length) sale(over || d.units);
    }
    held.push(...Object.values(lots).flat().filter(l => l.units !== 0).map(some));
  }
  return { held, sold, fds, left, names: [...names.values()], needRate };
}

// Adds the items to the profile. Uploading a newer copy of the same sheet does not add anything twice,
// and an investment that the newer copy shows as sold moves from held to sold.
function merge(p, { held, sold, fds }) {
  const n = { held: 0, sold: 0, fds: 0, same: 0 }, key = r => `${norm(r.name)}|${r.buy_date || ""}`, near = (a, b) => Math.abs((a || 0) - (b || 0)) <= 1;
  const H = p.holdings || [], G = p.capital_gains || [], F = p.fixed_deposits || [], seen = new Set();
  for (const s of sold) {
    const old = G.find(g => !seen.has(g) && key(g) === key(s) && g.sell_date === s.sell_date && near(g.cost, s.cost) && near(g.sale_value, s.sale_value));
    if (old) { seen.add(old); n.same++; continue; }
    const h = s.cost === undefined ? undefined : H.find(h => key(h) === key(s) && h.invested >= s.cost - 1);
    if (h) {
      if (near(h.invested, s.cost)) H.splice(H.indexOf(h), 1);
      else { if (h.current_value !== undefined) h.current_value = cents(h.current_value * (1 - s.cost / h.invested)); if (h.units && s.units && h.units > s.units) h.units = fine(h.units - s.units); h.invested = cents(h.invested - s.cost); }
    }
    G.push(s); seen.add(s); n.sold++;
  }
  const room = {}, stay = [...H];
  for (const h of H) room[key(h)] = (room[key(h)] || 0) + (h.invested || 0);
  for (const g of G) if (!seen.has(g)) room[key(g)] = (room[key(g)] || 0) + (g.cost || 0);
  for (const h of held) {
    // The date may have been completed in the app since the sheet was made.
    const done = h.buy_date ? undefined : stay.find(x => x.buy_date && norm(x.name) === norm(h.name) && near(x.invested, h.invested) && room[key(x)] >= (h.invested || 0) - 1), k = key(done || h);
    if (k in room && room[k] >= (h.invested || 0) - 1) {
      room[k] -= h.invested || 0; n.same++;
      const mine = stay.find(x => key(x) === k && near(x.invested, h.invested));
      if (mine && h.current_value !== undefined) mine.current_value = h.current_value;
      if (mine && !mine.units && h.units) mine.units = h.units;
    } else { H.push(h); n.held++; }
  }
  for (const f of fds) if (F.some(x => norm(x.bank) === norm(f.bank) && x.start === f.start && near(x.principal, f.principal))) n.same++; else { F.push(f); n.fds++; }
  for (const [k, l] of [["holdings", H], ["capital_gains", G], ["fixed_deposits", F]]) if (l.length) p[k] = l; else delete p[k];
  return n;
}

const HEAD = ["Name", "Type", "Date bought", "Units bought", "Total amount paid", "Total value now", "Date sold", "Total money from sale", "Charges", "Interest rate", "Maturity date"];
const cell = v => { let s = String(v ?? ""); if (/^[=+\-@\t]/.test(s) && Number.isNaN(+s)) s = "'" + s; return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
// The same columns can be uploaded again. label turns a type into words.
function csv(p, label) {
  const rows = [...(p.holdings || []).map(h => [h.name, label(h.asset), h.buy_date, h.units, h.invested, h.current_value]), ...(p.capital_gains || []).map(g => [g.name, label(g.asset), g.buy_date, g.units, g.cost, "", g.sell_date, g.sale_value, g.expenses]),
    ...(p.fixed_deposits || []).map(f => [f.bank || "Bank", "Fixed deposit", f.start, "", f.principal, "", "", "", "", f.rate, f.maturity])];
  return "\ufeff" + [HEAD, ...rows].map(r => HEAD.map((_, i) => cell(r[i])).join(",")).join("\r\n") + "\r\n";
}
return { FIELD, tab, items, merge, takeFirst, guess, date, csv, norm };
})();
