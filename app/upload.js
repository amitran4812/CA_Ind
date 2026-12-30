// Turns what was read from ADP files into one tax year. Claude only copies figures from each file;
// everything here is plain arithmetic, so the same files always give the same result.
// "auto" remembers which months came from files and which were estimated, so later files can replace estimates.
const Slips = (() => {
const { YEAR, MONTHS, monthName } = Ask;
const isObj = v => !!v && typeof v === "object" && !Array.isArray(v);
const num = v => { const n = typeof v === "string" ? parseFloat(v.replace(/[₹,\s]/g, "")) : v; return typeof n === "number" && Number.isFinite(n) && n > 0 && n < 1e11 ? Math.round(n * 100) / 100 : 0; };
const PAY = ["basic", "da", "hra", "special_allowance", "other_taxable", "taxable_perquisites"];
const ROW = [...PAY, "employee_pf", "vpf", "professional_tax", "employer_pf", "employer_nps", "exempt_old_regime"];
const DED = ["s123_80c", "nps_own_80ccd1b", "health_self_80d", "health_parents_80d", "education_loan_80e", "donations_80g_eligible", "disability_80u_80dd", "disease_80ddb", "other_old_regime"];
const KIND = { payslip: "Payslip", tax_sheet: "ADP tax sheet", form16: "Form 16", itr: "Income tax return" };
const isMonth = m => typeof m === "string" && /^20\d\d-(0[1-9]|1[0-2])$/.test(m);
const pack = (o, keys) => Object.fromEntries(keys.map(k => [k, num(o?.[k])]).filter(x => x[1]));
const sum = (l, f) => l.reduce((a, x) => a + (f(x) || 0), 0);
const same = v => JSON.stringify(ROW.map(k => v?.[k] || 0));
const rs = n => (n < 0 ? "−₹" : "₹") + Math.round(Math.abs(n)).toLocaleString("en-IN");

// Keeps only known fields with sensible values. Returns null when the file is not one of the four kinds.
function read(raw) {
  if (!isObj(raw) || !KIND[raw.kind]) return null;
  if (raw.kind === "payslip") {
    if (!isMonth(raw.month)) return null;
    const p = raw.payslip || {};
    return { kind: "payslip", month: raw.month, pay: pack(p.pay, ROW), one: (Array.isArray(p.one_time) ? p.one_time : []).map(o => ({ type: String(o?.type || "OTHER").toUpperCase().replace(/[^A-Z]+/g, "_").slice(0, 30), amount: num(o?.amount) })).filter(o => o.amount),
      rsu: num(p.rsu_value), tds: num(p.tds), gross: num(p.gross_earnings), untaxed: num(p.not_taxable), ytd_tds: num(p.ytd_tds), joined: isMonth(p.joined) ? p.joined : "" };
  }
  const y = raw.yearly || {}, signed = v => { const neg = typeof v === "number" ? v < 0 : /^\s*[-(−]/.test(v || ""); const n = num(typeof v === "number" ? Math.abs(v) : String(v || "").replace(/[-()−]/g, "")); return neg ? -n : n; };
  return { kind: raw.kind, year: /^20\d\d-\d\d$/.test(raw.tax_year) ? raw.tax_year : "", as_of: isMonth(y.as_of_month) ? y.as_of_month : "", regime: ["new", "old"].includes(y.regime) ? y.regime : "",
    ...pack(y, ["gross_salary", "basic", "hra", "exempt_old_regime", "professional_tax", "employee_pf", "other_income", "total_income", "total_tax", "tds", "other_tax_paid", "refund", "tax_due", "previous_gross", "previous_tds", "loss_short_term", "loss_long_term", "loss_house"]),
    house: signed(y.house_property), deductions: pack(y.deductions, DED) };
}

const covers = (p, m) => (p.salary || []).find(r => r.from <= m && m <= r.to);
function drop(p, m) {
  p.salary = (p.salary || []).flatMap(r => {
    if (!r.from || !r.to || r.to < m || r.from > m) return [r];
    const i = MONTHS.indexOf(m), out = [];
    if (r.from < m) out.push({ ...r, to: MONTHS[i - 1] });
    if (r.to > m) out.push({ ...r, from: MONTHS[i + 1] });
    return out;
  });
}
function join(p) {
  const rows = (p.salary || []).sort((a, b) => (a.from || "") < (b.from || "") ? -1 : 1), out = [];
  for (const r of rows) {
    const prev = out.at(-1), next = prev && MONTHS[MONTHS.indexOf(prev.to) + 1];
    if (prev && r.from && next === r.from && same(prev) === same(r)) prev.to = r.to; else out.push({ ...r });
  }
  p.salary = out;
}
const note = m => `Payslip ${monthName(m)}`;
const tdsOf = s => sum([s.main, ...s.extra].filter(Boolean), x => x.tds);

function addPayslip(S, d, vests) {
  const p = S.profile, a = S.auto, says = [], m = d.month;
  if (!MONTHS.includes(m)) return { skipped: true, says: [`This payslip is for ${m}, outside April 2026 to March 2027, so it is not counted in this year's tax.`] };
  const s = a.slips[m] ??= { main: null, extra: [] }, { kind, month, ...slip } = d, key = JSON.stringify(slip);
  if ([s.main, ...s.extra].some(x => x && JSON.stringify(x) === key)) return { says: ["Already read, so it was not counted twice."] };
  if (sum(PAY, k => slip.pay[k]) > 0) { if (s.main) says.push(`Replaced the earlier payslip for ${monthName(m)}.`); s.main = slip; } else s.extra.push(slip);
  const parts = sum(PAY.slice(0, 5), k => slip.pay[k]) + sum(slip.one, o => o.amount) + slip.rsu + slip.untaxed;
  if (slip.gross && Math.abs(parts - slip.gross) > Math.max(5, slip.gross * 0.005) && Math.abs(parts + (slip.pay.taxable_perquisites || 0) - slip.gross) > Math.max(5, slip.gross * 0.005))
    says.push(`The lines I read add up to ${rs(parts)}, but the payslip total is ${rs(slip.gross)}. Please check this month.`);
  // Pay
  if (s.main) { drop(p, m); p.salary.push({ from: m, to: m, ...s.main.pay }); delete a.est[m]; }
  // Bonus and shares
  const all = [s.main, ...s.extra].filter(Boolean), ones = all.flatMap(x => x.one), rsu = sum(all, x => x.rsu), tag = note(m);
  const mine = (p.one_time || []).filter(o => o.note !== tag), kept = mine.filter(o => !((o.date || "").slice(0, 7) === m && ones.some(n => n.type === o.type || n.amount === o.amount)));
  if (kept.length < mine.length) says.push(`Your own bonus entry for ${monthName(m)} was replaced by the payslip.`);
  p.one_time = [...kept, ...ones.map(o => ({ type: o.type, date: m + "-28", amount: o.amount, note: tag }))];
  const vest = sum((vests || []).filter(v => v.date.slice(0, 7) === m), v => v.value);
  if (rsu && vest) { if (Math.abs(rsu - vest) > rsu * 0.02) says.push(`The payslip taxes shares worth ${rs(rsu)}, but your RSU entry gives ${rs(vest)}. Enter the real vesting price and rate under RSUs.`); }
  else if (rsu) p.one_time.push({ type: "RSU", date: m + "-28", amount: rsu, note: tag });
  if (!p.one_time.length) delete p.one_time;
  // Tax deducted
  p.salary_tds = [...(p.salary_tds || []).filter(t => t.month !== m), { month: m, amount: tdsOf(s) }];
  a.estTds = a.estTds.filter(x => x !== m);
  if (d.joined && d.joined > MONTHS[0] && d.joined <= m) a.joined = d.joined;
  fill(S, says);
  return { says };
}

// Months without a payslip use the nearest payslip, and are marked as estimates.
function fill(S, says = []) {
  const p = S.profile, a = S.auto, read = MONTHS.filter(m => a.slips[m]?.main);
  if (!read.length) return;
  for (const m in a.est) { const r = covers(p, m); if (r && same(r) === a.est[m]) drop(p, m); }
  a.est = {};
  const from = a.joined || (p.no_income_before_from_month || Object.keys(p.previous_employer || {}).length ? read[0] : MONTHS[0]);
  for (const m of MONTHS) if (m >= from && !covers(p, m)) {
    const near = read.filter(x => x < m).at(-1) || read[0], pay = a.slips[near].main.pay;
    p.salary.push({ from: m, to: m, ...pay }); a.est[m] = same(pay);
  }
  join(p);
  // Tax cut in months that have no payslip: use the year-to-date figure if the latest payslip shows one.
  const last = read.at(-1), before = MONTHS.filter(m => m < last && a.est[m] && !a.slips[m]), all = (p.salary_tds || []).filter(t => !a.estTds.includes(t.month));
  const known = sum(all.filter(t => t.month <= last), t => t.amount), ytd = a.slips[last].main.ytd_tds || (a.sheet?.as_of === last && a.sheet.tds) || 0, open = before.filter(m => !all.some(t => t.month === m));
  a.estTds = open;
  p.salary_tds = [...all, ...open.map(m => ({ month: m, amount: ytd ? Math.round(Math.max(0, ytd - known) / open.length) : a.slips[read.filter(x => x < m).at(-1) || read[0]].main.tds }))].sort((x, y) => x.month < y.month ? -1 : 1);
  if (ytd && !open.length && Math.abs(ytd - known) > Math.max(10, ytd * 0.01)) says.push(`ADP shows ${rs(ytd)} tax cut so far this year, but the monthly figures add up to ${rs(known)}. If you changed jobs, that may explain it.`);
}

const setDeductions = (p, d) => { const add = Object.entries(d.deductions).filter(([k]) => !p.deductions?.[k]); if (add.length) p.deductions = { ...p.deductions, ...Object.fromEntries(add) }; };
function addYearly(S, d, today) {
  const p = S.profile, a = S.auto, says = [], { kind, ...doc } = d;
  if (d.year !== YEAR) {
    a.prior = { kind, ...doc };
    if (kind === "itr" && d.year === "2025-26" && !Object.keys(p.losses_brought_forward || {}).length) {
      const l = Object.fromEntries([["short_term", d.loss_short_term], ["long_term", d.loss_long_term], ["house_property", d.loss_house]].filter(x => x[1]));
      if (Object.keys(l).length) { p.losses_brought_forward = l; says.push("The losses it carries forward were added to this year."); }
    }
    return { prior: true, says };
  }
  if (kind === "form16" && today <= MONTHS.at(-1) + "-31") {  // a certificate issued before the year ends comes from an employer you have left
    p.previous_employer = { gross_salary: d.gross_salary || 0, ...pick(d, "exempt_old_regime", "professional_tax", "employee_pf"), ...(d.tds ? { tds: d.tds } : {}) };
    fill(S, says);
    return { says: ["Added as your earlier company this year.", ...says] };
  }
  a.sheet = { kind, ...doc };
  setDeductions(p, d);
  if (d.previous_gross && !Object.keys(p.previous_employer || {}).length) p.previous_employer = { gross_salary: d.previous_gross, ...(d.previous_tds ? { tds: d.previous_tds } : {}) };
  if (d.other_income && !(p.other_income || []).length && !(p.fixed_deposits || []).length) p.other_income = [{ type: "other", amount: d.other_income, note: KIND[kind] }];
  if (d.house) says.push(`It shows house property ${d.house < 0 ? "loss" : "income"} of ${rs(Math.abs(d.house))}. Add the house under Home so that it is counted.`);
  const onlySheet = Object.keys(a.est).length && !MONTHS.some(m => a.slips[m]?.main);
  if (onlySheet) for (const m in a.est) { const r = covers(p, m); if (r && same(r) === a.est[m]) drop(p, m); }
  if (!(p.salary || []).length && d.gross_salary) {
    const m12 = v => Math.round(v / 12 * 100) / 100, basic = d.basic || 0, hra = d.hra || 0, row = { basic: m12(basic), hra: m12(hra), other_taxable: m12(Math.max(0, d.gross_salary - basic - hra)) };
    for (const k of ["employee_pf", "professional_tax"]) if (d[k]) row[k] = m12(d[k]);
    if (d.exempt_old_regime && !(p.rent || []).length) row.exempt_old_regime = m12(d.exempt_old_regime);
    for (const k in row) if (!row[k]) delete row[k];
    p.salary = [{ from: MONTHS[0], to: MONTHS.at(-1), ...row }];
    a.est = Object.fromEntries(MONTHS.map(m => [m, same(row)]));
    const at = MONTHS.includes(d.as_of) ? d.as_of : MONTHS.filter(m => m <= today.slice(0, 7)).at(-1);
    if (d.tds && !(p.salary_tds || []).some(t => !a.estTds.includes(t.month))) { p.salary_tds = [{ month: at, amount: d.tds }]; a.estTds = [at]; }
    says.push("Salary was taken from the yearly total. Add monthly payslips for a month by month view.");
  }
  fill(S, says);
  return { says };
}
const pick = (o, ...k) => Object.fromEntries(k.filter(x => o[x]).map(x => [x, o[x]]));

function add(S, d, { today, vests }) {
  S.auto = tidy(S.auto);
  return d.kind === "payslip" ? addPayslip(S, d, vests) : addYearly(S, d, today);
}
// The saved form is rebuilt field by field, because a restored copy can hold anything.
function tidy(a) {
  const out = { slips: {}, est: {}, estTds: [], joined: isMonth(a?.joined) ? a.joined : "" };
  const slip = (x, m) => { const r = isObj(x) && read({ kind: "payslip", month: m, payslip: { ...x, one_time: x.one, rsu_value: x.rsu, gross_earnings: x.gross, not_taxable: x.untaxed } }); if (!r) return null; const { kind, month, ...rest } = r; return rest; };
  for (const m of MONTHS) {
    const s = a?.slips?.[m];
    if (isObj(s)) out.slips[m] = { main: slip(s.main, m), extra: (Array.isArray(s.extra) ? s.extra : []).map(x => slip(x, m)).filter(Boolean) };
    if (typeof a?.est?.[m] === "string") out.est[m] = a.est[m];
    if (Array.isArray(a?.estTds) && a.estTds.includes(m)) out.estTds.push(m);
  }
  for (const k of ["sheet", "prior"]) { const x = a?.[k], r = isObj(x) && read({ kind: x.kind, tax_year: x.year, yearly: { ...x, as_of_month: x.as_of, house_property: x.house } }); if (r) out[k] = r; }
  return out;
}
// Last year's document: what the same income would cost under this year's rules.
function again(d, age, rules, today) {
  if (!d.gross_salary) return null;
  const p = { as_of: today, person: { age: age ?? 30 }, previous_employer: { gross_salary: d.gross_salary, ...pick(d, "exempt_old_regime", "professional_tax", "employee_pf") }, deductions: { ...d.deductions } };
  if (d.other_income) p.other_income = [{ type: "other", amount: d.other_income }];
  try { return Tax.run(p, rules); } catch { return null; }
}
// The same share income entered twice: once from a payslip and once as an award.
const doubled = (p, vests) => (p.one_time || []).filter(o => o.type === "RSU" && /^Payslip /.test(o.note || "") && vests.some(v => v.date.slice(0, 7) === o.date.slice(0, 7)));

const ASK = `Answer with JSON only, in this form:
{"kind": "payslip" | "tax_sheet" | "form16" | "itr" | "other", "document": "what it is and its period, without names or numbers of people", "tax_year": "2026-27", "month": "YYYY-MM", "payslip": {...}, "yearly": {...}, "changes": [...], "unsure": ["short sentences about figures you could not read"]}
Copy figures exactly as printed, as plain numbers in rupees. Leave out what is not shown. Never estimate or work out a figure.

"tax_year" is the year the income was earned in, April to March: FY 2026-27 is "2026-27", and AY 2026-27 is "2025-26". The new law calls it the tax year.

kind "payslip" (one month's salary slip): fill "month" and
"payslip": {"pay": {"basic", "da", "hra", "special_allowance", "other_taxable", "taxable_perquisites", "employee_pf", "vpf", "professional_tax", "employer_pf", "employer_nps", "exempt_old_regime"}, "one_time": [{"type": "STI"|"LTI"|"JOINING_BONUS"|"RETENTION_BONUS"|"REFERRAL_BONUS"|"LEAVE_ENCASHMENT"|"ARREARS"|"OTHER", "amount"}], "rsu_value", "not_taxable", "gross_earnings", "tds", "ytd_tds", "joined": "YYYY-MM"}
- Use this month's column only, never the year-to-date column, except for "ytd_tds", the income tax deducted so far this tax year.
- "pay" holds what is paid every month. Every other regular taxable allowance goes, added up, in "other_taxable". Bonuses, arrears and other one-off pay go in "one_time".
- "rsu_value" is the taxable value of shares, including "notional" or "perquisite" share lines, even if an equal amount is deducted again. Do not repeat it in "pay" or "one_time".
- "not_taxable" is any earning that is a tax-free reimbursement. "exempt_old_regime" is a part of the listed pay that is exempt only under the old regime, such as LTA; leave HRA out of it.
- "employer_pf" and "employer_nps" are the company's own share. "gross_earnings" is the printed total of earnings. "tds" is this month's income tax. "joined" is the month in the date of joining.

kind "tax_sheet" (ADP income tax projection, computation or worksheet), "form16" (Form 16 or 130) or "itr" (filed return, ITR-V or computation): fill "tax_year" and
"yearly": {"regime": "new"|"old", "as_of_month": "YYYY-MM", "gross_salary", "basic", "hra", "exempt_old_regime", "professional_tax", "employee_pf", "deductions": {"s123_80c", "nps_own_80ccd1b", "health_self_80d", "health_parents_80d", "education_loan_80e", "donations_80g_eligible", "disability_80u_80dd", "disease_80ddb", "other_old_regime"}, "house_property", "other_income", "total_income", "total_tax", "tds", "other_tax_paid", "refund", "tax_due", "previous_gross", "previous_tds", "loss_short_term", "loss_long_term", "loss_house"}
- "gross_salary" is the whole year's salary including perquisites, before exemptions and the standard deduction, and without the earlier employer, which goes in "previous_gross" and "previous_tds".
- "exempt_old_regime" is the total of exempt allowances, HRA included. "s123_80c" leaves out the PF you put in "employee_pf".
- "house_property" is negative for a loss. "total_income" is the final taxable income. "total_tax" includes surcharge and cess, before TDS. "tds" is the tax deducted from salary so far. "loss_..." are losses carried forward to later years.

kind "other" (anything else, such as an RSU statement, Form 26AS or 168, bank interest or capital gains): follow the skill file and fill "changes" only.
If one file holds several payslips, answer with {"files": [one such object for each payslip]}.`;
return { read, add, tidy, again, doubled, KIND, ASK };
})();
