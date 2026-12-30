// What the app asks, step by step, and what each tax word means.
const Ask = (() => {
const YEAR = "2026-27", MONTHS = Tax.monthsBetween("2026-04-01", "2027-03-01");
const monthName = m => new Date(m + "-15T12:00").toLocaleDateString("en-IN", { month: "short", year: "numeric" });
// ---------- What each screen asks ----------
const CUR = ["USD", "INR", "EUR", "GBP", "SGD", "JPY", "CHF", "CAD", "AUD"].map(c => [c, c]);
const ASSET = [["listed_equity", "Indian listed shares"], ["equity_mf", "Equity mutual fund or ETF"], ["debt_mf", "Debt mutual fund"], ["foreign_share", "Foreign shares"],
  ["foreign_fund", "Foreign fund or ETF"], ["gold", "Gold or gold fund"], ["gold_etf", "Gold ETF"], ["sgb", "Sovereign gold bond, sold or bought in the market"],
  ["sgb_original_redeemed", "Sovereign gold bond, bought at issue and held to maturity"], ["listed_bond", "Listed bond"], ["unlisted_bond", "Unlisted bond or debenture"],
  ["market_linked_debenture", "Market-linked debenture"], ["reit_invit", "REIT or InvIT"], ["unlisted_share", "Unlisted shares"], ["property", "Land or building"]];
const M = MONTHS.map(m => [m, monthName(m)]);
const money = (k, label, o = {}) => ({ k, label, t: "num", ...o }), date = (k, label, o = {}) => ({ k, label, t: "date", ...o });
const pick = (k, label, options, o = {}) => ({ k, label, t: "select", options, ...o }), text = (k, label, o = {}) => ({ k, label, t: "text", ...o }), tick = (k, label, o = {}) => ({ k, label, t: "bool", ...o });
const req = { req: true };
const MORE = new Set("da other_taxable taxable_perquisites vpf employer_nps exempt_old_regime".split(" "));  // rarer payslip lines, folded away
const LIST = {
  salary: { one: "Pay period", add: "Add another pay period", blank: { from: "2026-04", to: "2027-03" }, intro: "Use the monthly amounts on your payslip. If your pay changed during the year, add one period before the change and one after.",
    title: r => r.from && r.to ? `${monthName(r.from)} to ${monthName(r.to)}` : "Pay period", fields: [
    pick("from", "From", M, req), pick("to", "To", M, req), money("basic", "Basic, monthly"), money("da", "Dearness allowance"), money("hra", "HRA"), money("special_allowance", "Special allowance"),
    money("other_taxable", "Other taxable pay"), money("taxable_perquisites", "Taxable perquisites", { hint: "Car, home or other benefits. Leave RSUs out." }), money("employee_pf", "Your PF"), money("vpf", "Your voluntary PF"),
    money("employer_pf", "Employer PF"), money("employer_nps", "Employer NPS"), money("professional_tax", "Professional tax"), money("exempt_old_regime", "LTA and other exempt pay", { hint: "Only counts in the old regime" })] },
  one_time: { one: "Bonus", add: "Add another bonus", blank: { type: "STI" }, title: r => r.type || "Bonus", fields: [
    pick("type", "Type", [["STI", "STI (short-term incentive)"], ["LTI", "LTI paid in cash"], ["JOINING_BONUS", "Joining bonus"], ["RETENTION_BONUS", "Retention bonus"], ["REFERRAL_BONUS", "Referral bonus"], ["LEAVE_ENCASHMENT", "Leave encashment, taxable part"], ["ARREARS", "Arrears"], ["RSU", "Shares, as taxed on the payslip"], ["OTHER", "Other one-time pay"]], req),
    date("date", "Date paid or expected", req), money("amount", "Amount before tax", req), text("note", "Note")] },
  rsu_grants: { one: "Award", add: "Add another award", blank: { plan: "RSU", currency: "USD", schedule: { first_vest_after_months: 12, installments: 3, every_months: 12 } }, title: r => Tax.grantName(r), custom: true },
  fixed_deposits: { one: "Fixed deposit", add: "Add another FD", blank: { compounding: "quarterly" }, title: r => r.bank || "Fixed deposit", fields: [
    text("bank", "Bank"), money("principal", "Amount invested", req), money("rate", "Interest rate, % a year", { ...req, plain: true }), date("start", "Opened on", req), date("maturity", "Matures on", req),
    pick("compounding", "Interest is", [["quarterly", "Added to the deposit"], ["payout", "Paid out to me"]]), money("tds", "TDS deducted this year")] },
  other_income: { one: "Income", add: "Add another income", blank: {}, title: r => Tax.OTHER[r.type] || "Income", intro: "Leave out FDs you entered above.", fields: [
    pick("type", "Type", Object.entries(Tax.OTHER), req), money("amount", "Amount this year, in rupees", req), date("date", "Date, if one payment"), money("tds", "TDS deducted"), text("note", "Note")] },
  capital_gains: { one: "Sale", add: "Add another sale", blank: {}, title: r => r.name || "Investment sold", intro: "Add one entry per purchase date. Each SIP instalment has its own date. RSU sales go under Share awards.", fields: [
    text("name", "Name"), pick("asset", "What it was", ASSET, req), date("buy_date", "Bought on", req), money("units", "Units", { plain: true }), money("cost", "Amount invested", req), date("sell_date", "Sold on", req), money("sale_value", "Sale value", req), money("expenses", "Charges"),
    money("fmv_31jan2018", "Total value on 31 Jan 2018", { when: r => ["listed_equity", "equity_mf"].includes(r.asset) && r.buy_date && r.buy_date <= "2018-01-31" }),
    money("indexed_cost", "Indexed cost", { hint: "Lets the app compare 20% with indexation", when: r => r.asset === "property" && r.buy_date && r.buy_date < "2024-07-23" }),
    money("exemption", "Reinvestment exemption", { hint: "Ask a CA for this figure", when: r => r.asset === "property" }),
    tick("stt_paid", "Sold on a stock exchange with STT paid", { def: true, when: r => ["listed_equity", "equity_mf", "reit_invit"].includes(r.asset) })] },
  holdings: { one: "Holding", add: "Add another investment", blank: {}, title: r => r.name || "Investment held", fields: [
    text("name", "Name"), pick("asset", "What it is", ASSET, req), date("buy_date", "Bought on", req), money("units", "Units", { plain: true }), money("invested", "Amount invested", req), money("current_value", "Value now")] },
  house_properties: { one: "House", add: "Add another house", blank: { type: "self_occupied" }, title: r => r.name || "House", fields: [
    text("name", "Name"), pick("type", "Use", [["self_occupied", "I live in it"], ["let_out", "Rented out"]], req), money("interest", "Home loan interest this year"),
    money("rent", "Rent received this year", { when: r => r.type === "let_out" }), money("municipal_tax", "Municipal tax paid", { when: r => r.type === "let_out" })] },
  rent: { one: "Rented home", add: "Add another rented home", blank: { from: "2026-04", to: "2027-03" }, title: r => r.city ? `Rent in ${r.city}` : "Rented home", fields: [
    pick("from", "From", M, req), pick("to", "To", M, req), money("monthly", "Monthly rent", req), text("city", "City", req)] },
  taxes_paid: { one: "Payment", add: "Add another payment", blank: { type: "advance" }, title: r => ({ advance: "Advance tax", tcs: "TCS", self_assessment: "Self-assessment tax" })[r.type] || "Payment", fields: [
    pick("type", "Type", [["advance", "Advance tax"], ["tcs", "TCS on foreign remittance"], ["self_assessment", "Self-assessment tax"]], req), money("amount", "Amount", req), date("date", "Date")] },
};
const OBJ = {
  person: [money("age", "Your age by 31 March 2027", { ...req, plain: true }), pick("resident", "Resident in India for tax", [[true, "Yes"], [false, "No"]], { def: true }), pick("government_employee", "Employer", [[false, "Private company"], [true, "Government"]], { def: false })],
  previous_employer: [money("gross_salary", "Salary before standard deduction"), money("tds", "Tax deducted"), money("employee_pf", "Your PF"), money("professional_tax", "Professional tax"), money("employer_nps", "Employer NPS"), money("exempt_old_regime", "HRA, LTA and other exempt pay")],
  foreign_tax: [money("income", "Foreign income taxed abroad, in rupees"), money("tax", "Foreign tax paid on it, in rupees")],
  losses_brought_forward: [money("short_term", "Short-term capital loss"), money("long_term", "Long-term capital loss"), money("house_property", "House property loss")],
  deductions: [money("s123_80c", "80C investments besides PF", { hint: "PPF, ELSS, life insurance, tuition fees, home loan principal. Limit ₹1.5 lakh including PF." }), money("nps_own_80ccd1b", "Your own NPS", { hint: "Limit ₹50,000" }),
    money("health_self_80d", "Health insurance: you and family", { hint: "Limit ₹25,000, or ₹50,000 from age 60" }), money("health_parents_80d", "Health insurance: parents"), tick("parents_senior", "A parent is 60 or older", { def: false }),
    money("education_loan_80e", "Education loan interest"), money("donations_80g_eligible", "Donations, eligible amount"), money("disability_80u_80dd", "Disability deduction"), money("disease_80ddb", "Serious illness treatment"), money("other_old_regime", "Other deductions")],
};
const SECTION = { person: "About you", salary: "Salary", one_time: "Bonus", rsu_grants: "Share award", fixed_deposits: "Fixed deposit", other_income: "Other income", foreign_tax: "Foreign tax", capital_gains: "Investment sold", holdings: "Investment held",
  losses_brought_forward: "Losses carried forward", house_properties: "House", rent: "Rent paid", deductions: "Deductions", salary_tds: "Salary TDS", taxes_paid: "Tax paid", previous_employer: "Previous employer",
  from_month: "Show income from", adp_regime: "Regime in ADP", no_income_before_from_month: "No earlier income this year" };


// Plain-language meanings. Shown by the ? beside a field and on the Tax words page.
const WORDS = {
  age: ["Age", "People aged 60 and 80 get higher tax-free limits in the old regime."],
  resident: ["Resident for tax", "Usually yes if you lived in India for 182 days or more this tax year. This is about days spent in India, not citizenship."],
  basic: ["Basic pay", "The core part of your salary. PF and HRA relief are worked out from it. It is usually the first line on your payslip."],
  da: ["Dearness allowance (DA)", "Extra pay for rising prices, mostly in government jobs. Leave it empty if your payslip does not show it."],
  hra: ["House rent allowance (HRA)", "Money from your employer towards rent. If you pay rent, part of it can be tax-free in the old regime. If you get no HRA, up to ₹5,000 a month of rent may still count."],
  special_allowance: ["Special allowance", "The balancing part of your salary. It is fully taxable."],
  taxable_perquisites: ["Perquisites", "Benefits that are not cash, such as a car or a home from your company. Payslips call them perks or perquisites. Add RSUs in the RSU step instead."],
  employee_pf: ["Provident fund (PF)", "Retirement savings taken from your pay each month, usually 12% of basic. In the old regime it counts towards the 80C limit."],
  vpf: ["Voluntary PF (VPF)", "Extra PF that you choose to pay on top of the normal PF."],
  employer_pf: ["Employer PF", "The PF your company pays for you. It is not taxed until employer PF, NPS and similar payments pass ₹7.5 lakh a year."],
  employer_nps: ["Employer NPS", "Money your company puts into the National Pension System for you. It lowers your tax in both regimes, up to a limit."],
  professional_tax: ["Professional tax", "A small state tax taken from salary, up to ₹2,500 a year."],
  exempt_old_regime: ["LTA and exempt pay", "Pay that is tax-free with proof, such as leave travel allowance (LTA). It counts only in the old regime."],
  sti: ["STI", "Short-term incentive. A yearly or quarterly bonus for your work, taxed as salary in the month you receive it."],
  lti: ["LTI", "Long-term incentive. A reward paid over several years, in cash or in shares. It is taxed when you receive it."],
  rsu: ["RSU", "Restricted stock units. Company shares promised to you. They become yours in parts, and each part is taxed as salary on the day it becomes yours."],
  grant_date: ["Grant date", "The day the company promised you the shares. There is no tax on this day."],
  vest: ["Vesting", "The day a part of your shares becomes yours. That day's price is counted as salary."],
  first_vest_after_months: ["First part vests after", "How long you wait before the first shares are yours. It is often 12 months."],
  installments: ["Number of parts", "How many times you receive shares from this grant. Yearly for 3 years is 3 parts."],
  every_months: ["Months between parts", "Use 12 for yearly, 6 for half-yearly and 3 for quarterly."],
  expected_price: ["Assumed price", "A guess for parts that have not vested yet. Today's share price is a good start. You replace it when the part vests."],
  sold_to_cover_units: ["Sold for tax", "Shares the broker sold on vesting day to pay the tax. They still count as your income."],
  fx: ["Rupee rate", "Rupees for one dollar on that day. Use the rate your payslip or vesting statement shows."],
  principal: ["Amount invested", "The money you put into the deposit, without interest."],
  compounding: ["How interest is paid", "Added to the deposit means you get everything at the end. Paid out means the bank sends you interest every month or quarter."],
  tds: ["TDS", "Tax deducted at source. Someone, such as your company or bank, has already paid this tax for you."],
  sale_value: ["Sale value", "The total money you received when you sold."],
  stt_paid: ["STT", "Securities transaction tax. A tiny tax charged on sales through an Indian stock exchange. If you sold through an app or a fund house, leave this ticked."],
  ltcg: ["Long-term gain", "Profit on something you held long enough. It usually has a lower tax rate. For Indian shares that means more than 12 months, for foreign shares and property more than 24."],
  stcg: ["Short-term gain", "Profit on something you sold before it became long-term."],
  short_term: ["Short-term loss", "A loss from an earlier year, shown in your last tax return. It can reduce any capital gain."],
  long_term: ["Long-term loss", "A loss from an earlier year, shown in your last tax return. It can reduce only long-term gains."],
  interest: ["Home loan interest", "The interest part of your EMIs this year. Your bank gives a certificate with this figure."],
  municipal_tax: ["Municipal tax", "Property tax you paid to the city for a house you rent out."],
  s123_80c: ["80C investments", "Savings that lower tax in the old regime: PPF, ELSS funds, life insurance, school tuition fees and home loan principal. The new law calls this section 123."],
  nps_own_80ccd1b: ["Your own NPS", "Money you put into the National Pension System yourself. It has its own ₹50,000 limit in the old regime."],
  health_self_80d: ["Health insurance (80D)", "Premium you paid for yourself, your spouse and children. Do not include cover your company pays for."],
  education_loan_80e: ["Education loan interest (80E)", "The interest part of your education loan payments. It has no upper limit in the old regime."],
  donations_80g_eligible: ["Donations (80G)", "The part of your donation that can be deducted. The receipt shows whether it is 50% or 100%."],
  advance: ["Advance tax", "Tax you pay yourself during the year, when salary TDS does not cover everything."],
  tcs: ["TCS", "Tax collected by the bank when you send money abroad. You get credit for it."],
  regime: ["Tax regime", "India has two ways to calculate tax. New: lower rates, few deductions. Old: higher rates, but rent, 80C and other deductions count. You use one for the year."],
  slab: ["Tax slab", "Income is taxed in layers. A higher rate applies only to the money inside that layer, not to all your income."],
  standard_deduction: ["Standard deduction", "A flat amount removed from every salary before tax: ₹75,000 in the new regime and ₹50,000 in the old."],
  schedule_fa: ["Schedule FA", "A part of your tax return that lists foreign shares and accounts. You must fill it even if you sold nothing."],
};
// Which meaning belongs to which field.
const MEANING = { "rsu_grants.type": "rsu", fmv_31jan2018: "", "taxes_paid.type": "advance", "holdings.asset": "ltcg", "capital_gains.asset": "ltcg", "losses_brought_forward.house_property": "", "house_properties.interest": "interest" };

// Each step has its own colour. A question with a gate first asks yes or no.
const STEPS = [
  { id: "about", name: "You", c: "#ffd02f", qs: [
    { id: "you", q: "First, a little about you", lead: "Your age and where you live change your tax limits." },
    { id: "regime", q: "Which tax regime do you want?", lead: "Not sure? Pick “Show me the cheaper one”. You can switch at any time and see the difference." }] },
  { id: "pay", name: "Salary", c: "#5cc8ff", qs: [
    { id: "salary", gate: "salary", q: "Do you get a monthly salary?", lead: "Keep a payslip open. Copy one month and the app fills in the year.", yes: "Yes, I have a salary", no: "No salary this year" },
    { id: "jobs", gate: "previous_employer", q: "Did you change jobs after April 2026?", lead: "Tax counts the whole year, so your earlier company's salary matters too.", yes: "Yes, I changed jobs", no: "No, same company" }] },
  { id: "extra", name: "Bonus", c: "#ff9ad5", qs: [
    { id: "bonus", gate: "one_time", q: "Any bonus this year?", lead: "STI, LTI paid in cash, joining bonus or any one-time pay. Include bonuses you expect before 31 March 2027.", words: ["sti", "lti"], yes: "Yes, I got or expect one", no: "No bonus" }] },
  { id: "shares", name: "RSUs", c: "#c3f04d", qs: [
    { id: "awards", gate: "rsu_grants", q: "Does your company give you shares?", lead: "RSUs, or LTI paid in shares. Dollar shares are fine.", words: ["rsu", "vest"], yes: "Yes, I have RSUs", no: "No shares" }] },
  { id: "savings", name: "Interest", c: "#ffb03a", qs: [
    { id: "fd", gate: "fixed_deposits", q: "Do you have fixed deposits?", lead: "FD interest is taxed every year, even if the bank pays it only at the end.", yes: "Yes, I have FDs", no: "No FDs" },
    { id: "income", gate: "other_income", q: "Any other income?", lead: "Savings account interest, dividends, freelance work, crypto or winnings.", yes: "Yes, I have some", no: "Nothing else" },
    { id: "abroad", gate: "foreign_tax", q: "Was tax taken abroad?", lead: "For example, the US takes tax from dividends on your company shares. You can get credit for it here.", yes: "Yes, tax was taken", no: "No, or not sure" }] },
  { id: "invest", name: "Investments", c: "#2fe0b0", qs: [
    { id: "sold", gate: "capital_gains", q: "Did you sell any investment?", lead: "Shares, mutual funds, gold, property and so on, since April 2026. You enter the dates; the app decides long-term or short-term.", words: ["ltcg", "stcg"], yes: "Yes, I sold something", no: "I sold nothing" },
    { id: "held", gate: "holdings", q: "What do you still hold?", lead: "This adds no tax now. The app shows when each one becomes long-term, so you know the better time to sell.", yes: "Add my investments", no: "Skip this" },
    { id: "losses", gate: "losses_brought_forward", q: "Any losses from earlier years?", lead: "Old losses can cut tax on this year's gains. Look in last year's tax return.", yes: "Yes, I have losses", no: "No losses" }] },
  { id: "home", name: "Home", c: "#ff8a73", qs: [
    { id: "rent", gate: "rent", q: "Do you pay rent?", lead: "Rent can lower your tax in the old regime, even if you do not get HRA.", yes: "Yes, I pay rent", no: "No rent" },
    { id: "homes", gate: "house_properties", q: "Do you own a home?", lead: "Home loan interest and rent you receive both affect your tax.", yes: "Yes, I own one", no: "No" }] },
  { id: "save", name: "Savings", c: "#b9a5ff", qs: [
    { id: "deductions", gate: "deductions", q: "Do you have tax-saving investments or insurance?", lead: "PPF, ELSS, insurance, NPS and similar. They help only in the old regime, but the app needs them to compare fairly.", yes: "Yes, I have some", no: "None" }] },
  { id: "taxpaid", name: "Tax paid", c: "#6fe7e7", qs: [
    { id: "paid", gate: "salary_tds", q: "Has tax been cut from your salary?", lead: "Look for “Income tax” or “TDS” on each payslip.", words: ["tds"], yes: "Yes, enter it", no: "Not yet" },
    { id: "other-tax", gate: "taxes_paid", q: "Did you pay any tax yourself?", lead: "Advance tax, or tax the bank took when you sent money abroad.", words: ["advance", "tcs"], yes: "Yes, I paid some", no: "No" }] },
];
const QS = STEPS.flatMap((s, n) => s.qs.map(q => ({ ...q, step: n })));
return { YEAR, MONTHS, monthName, LIST, OBJ, MORE, SECTION, WORDS, MEANING, STEPS, QS, M, ASSET, CUR, pick, date, money, text, tick };
})();
