// Browser version of tax_engine. tests/test_app_engine.py checks that both give the same answers.
// Dates are ISO strings, which sort correctly as text.
const Tax = (() => {
  class ProfileError extends Error {}
  const PAY = ["basic", "da", "hra", "special_allowance", "other_taxable", "taxable_perquisites"];
  const BUCKETS = ["slab", "st196", "lt197", "lt198"];
  const ASSETS = {
    listed_equity: [12, "lt198", "st196"], equity_mf: [12, "lt198", "st196"], reit_invit: [12, "lt198", "st196"],
    foreign_share: [24, "lt197", "slab"], foreign_fund: [24, "lt197", "slab"], unlisted_share: [24, "lt197", "slab"],
    property: [24, "lt197", "slab"], gold: [24, "lt197", "slab"], gold_etf: [12, "lt197", "slab"],
    sgb: [12, "lt197", "slab"], sgb_original_redeemed: [12, "exempt", "slab"], listed_bond: [12, "lt197", "slab"],
    debt_mf: [24, "lt197", "slab"], unlisted_bond: [null, null, "slab"], market_linked_debenture: [null, null, "slab"],
  };
  // Allowed fields, the same as KEYS in tax_engine/model.py
  const KEYS = {
    profile: "tax_year as_of from_month no_income_before_from_month person salary salary_tds one_time rsu_grants previous_employer other_income fixed_deposits house_properties capital_gains holdings losses_brought_forward deductions rent taxes_paid foreign_tax adp_regime",
    person: "age resident government_employee",
    salary: "from to basic da hra special_allowance other_taxable employee_pf vpf professional_tax employer_pf employer_nps taxable_perquisites exempt_old_regime",
    salary_tds: "month amount",
    one_time: "type date amount note",
    rsu_grants: "name plan company asset foreign currency grant_date units grant_value grant_price schedule installment_dates actuals expected_price expected_fx sales",
    schedule: "first_vest_after_months installments every_months percentages",
    installment_dates: "date units",
    actuals: "installment date units price fx sold_to_cover_units",
    sales: "date units price fx installment expenses_inr",
    previous_employer: "gross_salary exempt_old_regime professional_tax employee_pf tds employer_nps",
    other_income: "type amount date tds note",
    fixed_deposits: "bank principal rate start maturity compounding tds",
    house_properties: "name type rent municipal_tax interest",
    capital_gains: "name asset buy_date sell_date units cost sale_value expenses stt_paid fmv_31jan2018 indexed_cost exemption",
    holdings: "name asset buy_date units invested current_value",
    losses_brought_forward: "short_term long_term house_property",
    deductions: "s123_80c nps_own_80ccd1b health_self_80d health_parents_80d parents_senior education_loan_80e donations_80g_eligible disability_80u_80dd disease_80ddb other_old_regime",
    rent: "from to monthly city",
    taxes_paid: "date type amount",
    foreign_tax: "income tax",
  };
  const sum = (list, f = x => x) => list.reduce((a, x) => a + (f(x) || 0), 0);
  // Python rounds halves to the even number; do the same.
  const round = x => { const f = Math.floor(x), d = x - f; return d > 0.5 || (d === 0.5 && f % 2 !== 0) ? f + 1 : f; };
  const pad = n => String(n).padStart(2, "0");
  const utc = s => { const [y, m, d] = s.split("-").map(Number); return Date.UTC(y, m - 1, d); };
  const days = (a, b) => Math.round((utc(b) - utc(a)) / 864e5);
  const nextDay = s => new Date(utc(s) + 864e5).toISOString().slice(0, 10);
  const last = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
  function addMonths(s, n) {
    const [y, m, d] = s.split("-").map(Number), t = y * 12 + m - 1 + n, Y = Math.floor(t / 12), M = t - Y * 12 + 1;
    return `${Y}-${pad(M)}-${pad(Math.min(d, last(Y, M)))}`;
  }
  function monthsBetween(a, b) {
    const out = [];
    for (let d = a.slice(0, 7) + "-01"; d.slice(0, 7) <= b.slice(0, 7); d = addMonths(d, 1)) out.push(d.slice(0, 7));
    return out;
  }
  const taxYear = d => { const [y, m] = d.split("-").map(Number), s = m >= 4 ? y : y - 1; return `${s}-${pad((s + 1) % 100)}`; };

  function longTermFrom(asset, buy, rules) {
    if (!ASSETS[asset]) throw new ProfileError(`Unknown asset type ${asset}`);
    let n = ASSETS[asset][0];
    if (asset === "debt_mf" && buy >= rules.capital_gains.debt_mf_cutoff) n = null;
    return n === null ? null : nextDay(addMonths(buy, n));
  }
  function classifyGain(cg, rules, warnings) {
    const c = rules.capital_gains, name = cg.name || cg.asset, exp = cg.expenses || 0;
    if (cg.sell_date < cg.buy_date) throw new ProfileError(`${name}: sold before it was bought`);
    const from = longTermFrom(cg.asset, cg.buy_date, rules), long = from !== null && cg.sell_date >= from;
    let bucket = ASSETS[cg.asset][long ? 1 : 2];
    if (cg.stt_paid === false) bucket = { lt198: "lt197", st196: "slab" }[bucket] || bucket;
    let cost = cg.cost;
    if (bucket === "lt198" && cg.buy_date <= c.equity_grandfather_date) {
      if (cg.fmv_31jan2018 !== undefined) cost = Math.max(cost, Math.min(cg.fmv_31jan2018, cg.sale_value));
      else warnings.push(`${name}: bought on or before 31 Jan 2018. Give its total value on that date; it can raise the cost and cut the tax.`);
    }
    let gain = cg.sale_value - cost - exp, relief = 0;
    if (cg.exemption) {
      if (gain > 0 && long) {
        gain = Math.max(0, gain - cg.exemption);
        warnings.push(`${name}: a reinvestment exemption was applied as entered. Have a CA confirm it.`);
      } else warnings.push(`${name}: the exemption was ignored because this is not a long-term gain.`);
    }
    if (cg.asset === "property" && bucket === "lt197" && gain > 0 && cg.buy_date < c.property_indexation_cutoff) {
      if (cg.indexed_cost !== undefined) {
        const indexed = Math.max(0, cg.sale_value - exp - cg.indexed_cost - (cg.exemption || 0));
        relief = Math.max(0, c.ltcg_rate * gain - c.property_indexed_rate * indexed);
      } else warnings.push(`${name}: bought before 23 Jul 2024, so 20% with indexation may be cheaper. Add the indexed cost to compare.`);
    }
    return { name, asset: cg.asset, buy: cg.buy_date, sell: cg.sell_date, long_term: long, bucket, gain, relief, cost, sale_value: cg.sale_value };
  }
  const grantName = g => g.name || `${g.company || "Company"} ${g.plan || "RSU"} ${g.grant_date || ""}`.trim();

  function expandGrant(g, asOf, warnings) {
    const name = grantName(g), inr = (g.currency || "INR") === "INR";
    if (!!g.schedule === !!g.installment_dates) throw new ProfileError(`${name}: give either schedule or installment_dates`);
    let rows = [];
    if (g.installment_dates) rows = g.installment_dates.map(i => [i.date, i.units]);
    else {
      let total = g.units;
      if (total === undefined) {
        if (!g.grant_value || !g.grant_price) throw new ProfileError(`${name}: give units, or grant_value and grant_price`);
        total = Math.trunc(g.grant_value / g.grant_price);
        warnings.push(`${name}: ${total} units estimated from the grant value. Replace with the units in your grant letter.`);
      }
      const s = g.schedule, n = s.installments;
      const shares = s.percentages && s.percentages.length ? s.percentages : Array(n).fill(100 / n);
      if (shares.length !== n || Math.abs(sum(shares) - 100) > 0.01) throw new ProfileError(`${name}: percentages must have ${n} entries adding up to 100`);
      let given = 0, run = 0;
      shares.forEach((pct, i) => {
        run += pct;
        const upto = i === n - 1 ? total : Math.trunc(total * run / 100 + 1e-9);
        rows.push([addMonths(g.grant_date, (s.first_vest_after_months ?? 12) + i * (s.every_months ?? 12)), upto - given]);
        given = upto;
      });
    }
    const foreign = g.foreign ?? !inr, actuals = {};
    for (const a of g.actuals || []) {
      if (!(a.installment >= 1 && a.installment <= rows.length) || actuals[a.installment])
        throw new ProfileError(`${name}: actuals need a unique installment number from 1 to ${rows.length}`);
      actuals[a.installment] = a;
    }
    const vests = rows.map(([when, units], i) => {
      const a = actuals[i + 1] || {};
      when = a.date || when; units = a.units ?? units;
      const price = a.price ?? g.expected_price, fx = a.fx ?? (inr ? 1 : g.expected_fx);
      if (price == null || fx == null) throw new ProfileError(`${name} part ${i + 1}: needs a share price and exchange rate`);
      const estimated = a.price === undefined || (!inr && a.fx === undefined);
      if (when <= asOf && estimated) warnings.push(`${name} part ${i + 1} vested on ${when} but uses an assumed price or exchange rate. Enter the figures from the vesting statement or payslip.`);
      const cover = a.sold_to_cover_units || 0;
      if (cover > units) throw new ProfileError(`${name} part ${i + 1}: more units sold to cover than vested`);
      return { grant: name, plan: g.plan || "RSU", n: i + 1, of: rows.length, date: when, units, price, fx, currency: g.currency || "INR",
        value: units * price * fx, estimated, left: units - cover, foreign, asset: g.asset || (foreign ? "foreign_share" : "listed_equity") };
    });
    const sales = [];
    for (const s of [...(g.sales || [])].sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0)) {
      let need = s.units;
      if (s.price === undefined || (!inr && s.fx === undefined)) throw new ProfileError(`${name}: a sale needs its price and exchange rate`);
      for (const v of [...vests].sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0)) {
        if (need <= 0) break;
        if (v.date > s.date || (s.installment !== undefined && s.installment !== v.n)) continue;
        const q = Math.min(need, v.left);
        if (q <= 0) continue;
        v.left -= q; need -= q;
        sales.push({ name: `${name} part ${v.n} (${+q.toFixed(4)} shares)`, asset: v.asset, buy_date: v.date, sell_date: s.date,
          cost: q * v.price * v.fx, sale_value: q * s.price * (s.fx ?? 1), expenses: (s.expenses_inr || 0) * q / s.units });
      }
      if (need > 1e-6) throw new ProfileError(`${name}: the sale on ${s.date} is for more shares than were vested and unsold`);
    }
    return [vests, sales];
  }
  function fdInterest(fd, start, end) {
    const lo = fd.start > start ? fd.start : start, stop = nextDay(end), hi = fd.maturity < stop ? fd.maturity : stop;
    if (hi <= lo) return 0;
    if (fd.rate < 1) throw new ProfileError(`FD rate ${fd.rate} looks like a fraction; enter 7 for 7%`);
    const r = fd.rate / 100, mode = fd.compounding || "quarterly";
    if (mode === "payout") return fd.principal * r * days(lo, hi) / 365;
    if (mode !== "quarterly") throw new ProfileError("FD compounding must be quarterly or payout");
    const worth = d => fd.principal * (1 + r / 4) ** (4 * days(fd.start, d) / 365);
    return worth(hi) - worth(lo);
  }

  function slabTax(income, slabs) {
    let tax = 0, lower = 0;
    for (const [upper, rate] of slabs) {
      if (income <= lower) break;
      tax += (upper ? Math.min(income, upper) : income) * rate - lower * rate;
      lower = upper;
    }
    return tax;
  }
  function slabsFor(regime, age, rules) {
    let slabs = rules[regime].slabs.map(s => [...s]);
    if (regime === "old" && age >= 60) slabs[0][0] = rules.old.senior_exemption;
    if (regime === "old" && age >= 80) slabs = [[rules.old.super_senior_exemption, 0], ...slabs.slice(2)];
    return slabs;
  }
  function base(inc, regime, person, rules) {
    const c = rules.capital_gains, r = rules[regime], slabs = slabsFor(regime, person.age || 0, rules), resident = person.resident ?? true;
    let { normal, st196: st, lt197: l7, lt198: l8 } = inc;
    const total = normal + st + l7 + l8 + inc.flat30;
    if (resident) {
      let spare = Math.max(0, slabs[0][0] - normal), use = Math.min(spare, st);
      st -= use; spare -= use;
      use = Math.min(spare, l7); l7 -= use; spare -= use;
      l8 -= Math.min(spare, l8);
    }
    const slab = slabTax(normal, slabs), stTax = st * c.stcg_equity_rate, l7Tax = Math.max(0, l7 * c.ltcg_rate - inc.relief);
    const l8Tax = Math.max(0, l8 - c.ltcg_equity_exemption) * c.ltcg_rate, limit = r.rebate_income_limit;
    let rebate = 0;
    if (resident && regime === "new") rebate = total <= limit ? Math.min(slab, r.rebate_max) : Math.max(0, slab - (total - limit));
    else if (resident && total <= limit) rebate = Math.min(slab + stTax + l7Tax, r.rebate_max);
    const divTax = normal > 0 ? slab * Math.min(1, inc.dividend / normal) : 0;
    const capped = divTax + stTax + l7Tax + l8Tax, ordinary = slab - divTax + inc.flat30 * c.vda_and_winnings_rate;
    const off = Math.min(rebate, ordinary);
    return [ordinary - off, capped - (rebate - off), rebate, total];
  }
  function taxOn(raw, regime, person, rules) {
    const inc = {};
    for (const k in raw) inc[k] = k === "relief" ? raw[k] : round(raw[k] / 10) * 10;
    const [ordinary, capped, rebate, total] = base(inc, regime, person, rules), cap = rules.surcharge_cap_gains_dividend;
    const plain = total - inc.st196 - inc.lt197 - inc.lt198 - Math.min(inc.dividend, inc.normal);
    const crossed = rules.surcharge_bands.map(([l, r], i) => [l, r, i < 2 ? total : plain]).filter(x => x[2] > x[0]);
    let surcharge = 0;
    if (crossed.length) {
      const top = rules[regime].max_surcharge, [limit, r0, measured] = crossed.at(-1);
      const rate = Math.min(r0, top), lower = Math.min(crossed.length > 1 ? crossed.at(-2)[1] : 0, top), excess = measured - limit, at = { ...inc };
      let left = excess;
      for (const k of ["normal", "flat30", "st196", "lt197", "lt198"]) { const use = Math.min(left, at[k]); at[k] -= use; left -= use; }
      at.dividend = Math.min(at.dividend, at.normal);
      const [o2, c2] = base(at, regime, person, rules);
      const ceiling = o2 * (1 + lower) + c2 * (1 + Math.min(lower, cap)) + excess;
      surcharge = Math.max(0, Math.min(ordinary * rate + capped * Math.min(rate, cap), ceiling - ordinary - capped));
    }
    const tax = ordinary + capped, cess = (tax + surcharge) * rules.cess;
    return { tax, surcharge, cess, rebate, total_income: total, total_tax: round((tax + surcharge + cess) / 10) * 10 };
  }
  function netGains(gains, bf, slabHigh) {
    const pos = {};
    for (const b of BUCKETS) pos[b] = sum(gains.filter(g => g.bucket === b && g.gain > 0), g => g.gain);
    const loss = bs => -sum(gains.filter(g => g.gain < 0 && bs.includes(g.bucket)), g => g.gain);
    let st = loss(["slab", "st196"]), lt = loss(["lt197", "lt198"]);
    const first = slabHigh ? ["slab", "st196"] : ["st196", "slab"], LT = ["lt197", "lt198"];
    const absorb = (l, order) => { for (const b of order) { const u = Math.min(l, pos[b]); pos[b] -= u; l -= u; } return l; };
    lt = absorb(lt, LT); st = absorb(st, [...first, ...LT]);
    const lo = absorb(bf.long_term || 0, LT), so = absorb(bf.short_term || 0, [...first, ...LT]);
    return [pos, { short_term: st + so, long_term: lt + lo }];
  }
  function hraExempt(f, rules) {
    let total = 0;
    for (const [m, pay] of Object.entries(f.salary_months)) {
      const r = f.rent.find(r => r.from <= m && m <= r.to);
      if (!r) continue;
      const b = (pay.basic || 0) + (pay.da || 0), share = rules.hra_50pct_cities.includes(r.city.trim().toLowerCase()) ? 0.5 : 0.4;
      total += Math.max(0, Math.min(pay.hra || 0, share * b, r.monthly - 0.1 * b));
    }
    return total;
  }
  // Months and total rent that can count under s.134 (old 80GG). HRA in any month, or an own home lived in, rules it out.
  function rentWithoutHra(f) {
    if (Object.values(f.salary_months).some(m => m.hra > 0) || f.previous_employer.exempt_old_regime > 0
      || f.person.resident === false || f.house_properties.some(h => h.type === "self_occupied")) return [0, 0];
    const paid = {};
    for (const r of f.rent) for (const m of monthsBetween(r.from, r.to)) if (m >= f.rules.start.slice(0, 7) && m <= f.rules.end.slice(0, 7) && r.monthly > 0) paid[m] ??= r.monthly;
    return [Object.keys(paid).length, sum(Object.values(paid))];
  }
  function houseIncome(houses, regime, bf, rules) {
    const lim = rules.old_regime_limits;
    let letOut = 0, own = 0;
    for (const h of houses) {
      const interest = h.interest || 0;
      if (h.type === "self_occupied") own += regime === "old" ? interest : 0;
      else if (h.type === "let_out") { const net = (h.rent || 0) - (h.municipal_tax || 0); letOut += net - 0.3 * Math.max(0, net) - interest; }
      else throw new ProfileError("House type must be self_occupied or let_out");
    }
    const income = letOut - Math.min(own, lim.self_occupied_interest);
    if (income > 0) return [Math.max(0, income - bf), 0];
    const allowed = regime === "old" ? Math.min(-income, lim.house_property_loss_setoff) : 0;
    return [-allowed, -income - allowed];
  }
  function compute(f, regime, rules, salaryOnly = false) {
    const { person, deductions: d, previous_employer: prev } = f, r = rules[regime], lim = rules.old_regime_limits;
    const months = Object.values(f.salary_months), s = k => sum(months, m => m[k]), deductions = [];
    const deduct = (name, amount) => { if (amount > 0) deductions.push([name, amount]); };
    const nps = s("employer_nps"), excess = Math.max(0, nps + s("employer_pf") - rules.employer_retirement_cap);
    const gross = sum(PAY, s) + f.one_time_total + f.rsu_total + nps + excess + (prev.gross_salary || 0) + (prev.employer_nps || 0);
    let exempt = 0;
    if (regime === "old") exempt = hraExempt(f, rules) + s("exempt_old_regime") + (prev.exempt_old_regime || 0)
      + Math.min(lim.professional_tax, s("professional_tax") + (prev.professional_tax || 0));
    const standard = Math.min(r.standard_deduction, Math.max(0, gross - exempt)), salary = Math.max(0, gross - exempt - standard);
    const other = salaryOnly ? {} : { ...f.other_by_type };
    const [house, houseUnused] = salaryOnly ? [0, 0] : houseIncome(f.house_properties, regime, f.bf.house_property || 0, rules);
    const dividend = (other.dividend || 0) + (other.foreign_dividend || 0), flat30 = (other.crypto_gain || 0) + (other.winnings || 0);
    delete other.crypto_gain; delete other.winnings;
    const [gains, carry] = salaryOnly ? [{ slab: 0, st196: 0, lt197: 0, lt198: 0 }, {}] : netGains(f.gains, f.bf, salary > (regime === "new" ? 2000000 : 1000000));
    const otherTotal = sum(Object.values(other));
    let normal = salary + otherTotal + gains.slab + house;
    if (house < 0 && normal < 0) normal = 0;
    const lines = [["Gross salary, bonus and RSU", gross], ["Less HRA, LTA and professional tax", -exempt], ["Less standard deduction", -standard],
      ["House property", house], ["Other income at slab rate", otherTotal], ["Capital gains at slab rate", gains.slab]];
    const pct = (person.government_employee && r.employer_nps_pct_government) || r.employer_nps_pct;
    deduct("Employer NPS, s.124 (old 80CCD(2))", Math.min(nps, pct * (s("basic") + s("da"))) + (prev.employer_nps || 0));
    if (regime === "old") {
      const senior = (person.age || 0) >= 60, cap = o => lim[o ? "s126_80d_senior" : "s126_80d"], savings = other.savings_interest || 0;
      deduct("PF, ELSS, PPF, insurance, home loan principal, s.123 (old 80C)",
        Math.min(lim.s123_80c, s("employee_pf") + s("vpf") + (prev.employee_pf || 0) + (d.s123_80c || 0)));
      deduct("Own NPS, s.124 (old 80CCD(1B))", Math.min(lim.s124_nps_extra_80ccd1b, d.nps_own_80ccd1b || 0));
      deduct("Health insurance, s.126 (old 80D)", Math.min(cap(senior), d.health_self_80d || 0) + Math.min(cap(d.parents_senior), d.health_parents_80d || 0));
      deduct("Education loan interest, s.129 (old 80E)", d.education_loan_80e || 0);
      deduct("Donations, s.133 (old 80G)", d.donations_80g_eligible || 0);
      deduct("Disability or treatment, s.127/128/154", (d.disability_80u_80dd || 0) + (d.disease_80ddb || 0));
      deduct("Other old-regime deductions", d.other_old_regime || 0);
      if (senior) deduct("Deposit interest, s.153 (old 80TTB)", Math.min(lim.s153_80ttb_senior, savings + (other.fd_interest || 0)));
      else deduct("Savings interest, s.153 (old 80TTA)", Math.min(lim.s153_80tta, savings));
    }
    if (regime === "old" && !salaryOnly) {  // claimed in the return, not through payroll; last, because its limits use the income left after every other deduction; gains taxed at special rates stay out
      const [n, paid] = rentWithoutHra(f), left = Math.max(0, normal - sum(deductions, x => x[1]));
      deduct("Rent without HRA, s.134 (old 80GG)", Math.min(lim.s134_rent_monthly * n, lim.s134_rent_income_share * left, paid - lim.s134_rent_over_income_share * left));
    }
    const totalDed = Math.min(Math.max(0, normal), sum(deductions, x => x[1]));
    normal = Math.max(0, normal - totalDed);
    const inc = { normal, dividend: Math.min(dividend, normal), st196: gains.st196, lt197: gains.lt197, lt198: gains.lt198, flat30,
      relief: salaryOnly ? 0 : sum(f.gains, g => g.relief) };
    const out = taxOn(inc, regime, person, rules), ft = f.foreign_tax;
    const ftc = ft && !salaryOnly && out.total_income > 0 ? Math.min(ft.tax || 0, (ft.income || 0) * out.total_tax / out.total_income) : 0;
    return { ...out, regime, lines, deductions, deductions_total: totalDed, income: inc, gross_salary: gross, foreign_tax_credit: ftc,
      carry_forward: carry, house_loss_unused: houseUnused, payable: Math.max(0, out.total_tax - ftc) };
  }
  function gather(p, rules) {
    const { start, end } = rules, warnings = [], asOf = p.as_of, first = p.from_month || start.slice(0, 7);
    if (!asOf) throw new ProfileError("as_of is required");
    if (!p.person || p.person.age === undefined) throw new ProfileError("Your age is needed");
    if (first < start.slice(0, 7) || first > end.slice(0, 7)) throw new ProfileError(`Start month must fall inside tax year ${rules.tax_year}`);
    const inYear = d => d >= start && d <= end, inYearM = m => inYear(m + "-01");
    const skipped = (what, when) => warnings.push(`${what} on ${when} is outside tax year ${rules.tax_year} and was left out.`);
    if (days(rules.last_verified, asOf) > 30) warnings.push(`Tax rules were last checked on ${rules.last_verified}. Look for changes before relying on this result.`);
    const salary_months = {}, by_month = {};
    for (const { from, to, ...pay } of p.salary || []) for (const m of monthsBetween(from, to)) {
      if (!inYearM(m)) continue;
      if (salary_months[m]) throw new ProfileError(`Two salary rows cover ${m}`);
      salary_months[m] = pay;
      by_month[m] = { salary: sum(PAY, k => pay[k]), bonus: 0, rsu: 0 };
    }
    const add = (d, kind, v) => { const m = d.slice(0, 7); (by_month[m] ||= { salary: 0, bonus: 0, rsu: 0 })[kind] += v; };
    let one_time_total = 0, rsu_total = 0, other_tds = 0;
    for (const o of p.one_time || []) {
      if (inYear(o.date)) { one_time_total += o.amount; add(o.date, "bonus", o.amount); } else skipped(o.type, o.date);
    }
    const vests = [], sales = [], gains = [];
    for (const g of p.rsu_grants || []) { const [v, s] = expandGrant(g, asOf, warnings); vests.push(...v); sales.push(...s); }
    for (const v of vests) {
      if (inYear(v.date)) { rsu_total += v.value; add(v.date, "rsu", v.value); }
      v.long_term_from = longTermFrom(v.asset, v.date, rules); v.tax_year = taxYear(v.date);
    }
    for (const cg of [...(p.capital_gains || []), ...sales]) {
      if (inYear(cg.sell_date)) gains.push(classifyGain(cg, rules, warnings)); else skipped(`Sale of ${cg.name || cg.asset}`, cg.sell_date);
    }
    const other = {};
    for (const o of p.other_income || []) {
      if (o.date && !inYear(o.date)) { skipped(o.type.replaceAll("_", " "), o.date); continue; }
      other[o.type] = (other[o.type] || 0) + o.amount; other_tds += o.tds || 0;
    }
    const fds = (p.fixed_deposits || []).map(fd => {
      const interest = fdInterest(fd, start, end);
      other.fd_interest = (other.fd_interest || 0) + interest; other_tds += fd.tds || 0;
      return { ...fd, interest };
    });
    const tds = {}, paid = { advance: 0, tcs: 0, self_assessment: 0 };
    for (const t of p.salary_tds || []) { if (inYearM(t.month)) tds[t.month] = (tds[t.month] || 0) + t.amount; else skipped("Salary TDS", t.month); }
    for (const t of p.taxes_paid || []) paid[t.type] += t.amount;
    const prev = p.previous_employer || {}, earliest = Object.keys(by_month).sort()[0];
    if (earliest > start.slice(0, 7) && !Object.keys(prev).length && !p.no_income_before_from_month)
      warnings.push(`Income starts in ${earliest}. Tax is charged on the whole year from April, so add earlier salary under previous employer, or confirm there was none.`);
    if (sum(Object.values(salary_months), m => (m.employee_pf || 0) + (m.vpf || 0)) + (prev.employee_pf || 0) > rules.employee_pf_interest_threshold)
      warnings.push("Your own PF and VPF exceed ₹2.5 lakh this year, so interest on the excess is taxable. Add it as taxable PF interest.");
    if (other.business) warnings.push("Business, freelance or F&O income is only added at slab rates here. It needs ITR-3, it limits how often you can switch regime, and a CA should review it.");
    if (p.rent?.some(r => r.monthly > 0) && !Object.values(salary_months).some(m => m.hra > 0))
      warnings.push("You pay rent but have no HRA entered. If your payslip shows HRA, add it. Without HRA, the old regime allows a smaller rent deduction, but not if you, your spouse or your minor child own a home where you live or work, or if you got HRA from another job this year. File Form 31 with your return to claim it.");
    if (p.person.resident === false) warnings.push("Non-resident rules are only partly covered. Have a CA review this.");
    if (vests.some(v => v.foreign && v.date <= asOf) || gains.some(g => g.asset.startsWith("foreign")))
      warnings.push("Foreign shares held at any time in the calendar year must be shown in Schedule FA of ITR-2 or ITR-3, even if nothing was sold.");
    const sorted = {};
    for (const k of Object.keys(by_month).sort()) sorted[k] = by_month[k];
    return { rules, warnings, as_of: asOf, first, person: p.person, salary_months, by_month: sorted, one_time_total, rsu_total, vests, gains,
      other_by_type: other, other_tds, fds, tds, paid, previous_employer: prev, rent: p.rent || [], house_properties: p.house_properties || [],
      bf: p.losses_brought_forward || {}, deductions: p.deductions || {}, foreign_tax: p.foreign_tax, holdings: p.holdings || [], adp_regime: p.adp_regime };
  }
  // Tax still to pay and how to pay it, if this regime is the one used.
  function settle(res, regime) {
    const f = res.facts, { rules } = f, paid = sum(Object.values(res.credits)), balance = res.both[regime].payable - paid;
    const outside_payroll = Math.max(0, balance - res.payroll_left), adv = rules.advance_tax, base = outside_payroll + res.credits["Advance tax paid"];
    const seniorExempt = (f.person.resident ?? true) && f.person.age >= 60 && !f.other_by_type.business;
    const advance = base >= adv.threshold && !seniorExempt ? adv.instalments.map(([date, share]) => ({ date, amount: base * share, passed: date < f.as_of })) : [];
    return { ...res, regime, balance, outside_payroll, advance };
  }
  function run(profile, rules) {
    const f = gather(profile, rules), both = { new: compute(f, "new", rules), old: compute(f, "old", rules) };
    const best = both.old.payable < both.new.payable ? "old" : "new";
    const credits = { "Salary TDS so far": sum(Object.values(f.tds)), "Previous employer TDS": f.previous_employer.tds || 0, "Bank and other TDS": f.other_tds,
      "Advance tax paid": f.paid.advance, "TCS": f.paid.tcs, "Self-assessment tax": f.paid.self_assessment };
    const now = f.as_of.slice(0, 7), months_left = monthsBetween((f.first > now ? f.first : now) + "-01", rules.end).filter(m => !(m in f.tds));
    const adp_regime = f.adp_regime || best, payroll_tax = compute(f, adp_regime, rules, true).total_tax;
    const payroll_left = Math.max(0, payroll_tax - credits["Salary TDS so far"] - credits["Previous employer TDS"]);
    f.warnings = [...new Set(f.warnings)];
    return settle({ facts: f, both, best, credits, months_left, adp_regime, payroll_tax, payroll_left }, best);
  }
  const OTHER = { fd_interest: "FD interest", savings_interest: "Savings account interest", bond_interest: "Bond interest", pf_interest_taxable: "Taxable PF interest",
    dividend: "Indian dividends", foreign_dividend: "Foreign dividends", crypto_gain: "Crypto gains", winnings: "Lottery or gaming winnings",
    business: "Business or freelance income", other: "Other income" };
  // Rows are {section, law, enter: number | text, proof}
  function adpRows(res) {
    const f = res.facts, old = res.adp_regime === "old", lim = f.rules.old_regime_limits, d = f.deductions, prev = f.previous_employer, rows = [];
    const row = (section, law, enter, proof) => rows.push({ section, law, enter, proof });
    row("Tax regime", "Form 124 declaration", old ? "Old regime" : "New regime", "None");
    if (Object.keys(prev).length) {
      row("Previous employer: taxable salary", "Form 122 (old 12B)", prev.gross_salary || 0, "Form 130 or final payslip");
      row("Previous employer: tax deducted", "Form 122 (old 12B)", prev.tds || 0, "Form 130 or final payslip");
    }
    for (const [k, v] of Object.entries(f.other_by_type)) if (v) row(`Other income: ${OTHER[k]}`, "Form 122 (optional)", v, "Interest certificate or statement");
    if (f.other_tds) row("Tax already deducted on other income", "Form 122 (optional)", f.other_tds, "Form 131 or Form 168");
    for (const h of f.house_properties) {
      const n = h.name ? ` (${h.name})` : "";
      if (h.type === "let_out") {
        row(`Let-out house${n}: yearly rent`, "Forms 122 and 124", h.rent || 0, "Rent agreement");
        if (h.municipal_tax) row(`Let-out house${n}: municipal tax`, "Forms 122 and 124", h.municipal_tax, "Tax receipt");
        if (h.interest) row(`Let-out house${n}: loan interest`, "s.22 (old 24b)", h.interest, "Bank interest certificate");
      } else if (old && h.interest) row(`Own house${n}: loan interest`, "s.22 (old 24b)", Math.min(h.interest, lim.self_occupied_interest), "Bank interest certificate");
    }
    if (old) {
      if (Object.values(f.salary_months).some(m => m.hra > 0)) for (const r of f.rent) row(`HRA: monthly rent in ${r.city}, ${r.from} to ${r.to}`, "Form 124 (old 12BB)", r.monthly, "Rent receipts, agreement, landlord PAN and relationship");
      for (const [k, a, b, c] of [["s123_80c", "Section 80C investments besides PF", "s.123 (old 80C)", "Policy, ELSS or PPF receipts"],
        ["nps_own_80ccd1b", "Own NPS contribution", "s.124 (old 80CCD(1B))", "NPS statement"],
        ["health_self_80d", "Health insurance: self and family", "s.126 (old 80D)", "Premium receipt"],
        ["health_parents_80d", "Health insurance: parents", "s.126 (old 80D)", "Premium receipt"],
        ["education_loan_80e", "Education loan interest", "s.129 (old 80E)", "Bank certificate"],
        ["donations_80g_eligible", "Donations, eligible amount", "s.133 (old 80G), usually claimed in the return", "Donation receipt"],
        ["disability_80u_80dd", "Disability", "s.127/154 (old 80DD/80U)", "Medical certificate"],
        ["disease_80ddb", "Specified disease", "s.128 (old 80DDB)", "Prescription and bills"],
        ["other_old_regime", "Other deductions", "As applicable", "Proof"]]) if (d[k]) row(a, b, d[k], c);
    }
    return rows;
  }
  return { run, settle, slabsFor, adpRows, expandGrant, longTermFrom, monthsBetween, addMonths, taxYear, grantName, ProfileError, ASSETS, OTHER, KEYS };
})();
if (typeof module !== "undefined") module.exports = Tax;
