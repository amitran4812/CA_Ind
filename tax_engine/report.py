"""Markdown report: what to enter in ADP, the yearly tax, and what to do next."""
from .model import day, long_term_from


def inr(x):
    x = round(x)
    sign, digits = ("-" if x < 0 else ""), str(abs(x))
    head, tail = digits[:-3], digits[-3:]
    parts = []
    while head:
        parts.insert(0, head[-2:])
        head = head[:-2]
    return f"{sign}₹{','.join(parts + [tail])}"


def table(head, rows):
    out = ["| " + " | ".join(head) + " |", "|" + "---|" * len(head)]
    out += ["| " + " | ".join(str(c).replace("|", "/").replace("\n", " ") for c in r) + " |" for r in rows]
    return out + [""]


def adp_rows(res):
    f, regime = res["facts"], res["adp_regime"]
    lim, d, prev = f["rules"]["old_regime_limits"], f["deductions"], f["previous_employer"]
    rows = [("Tax regime", "Form 124 declaration", f"{regime.title()} regime", "None")]
    if prev:
        rows += [("Previous employer: taxable salary", "Form 122 (old 12B)", inr(prev.get("gross_salary", 0)), "Form 130 or final payslip"),
                 ("Previous employer: tax deducted", "Form 122", inr(prev.get("tds", 0)), "Form 130 or final payslip")]
    other = f["other_by_type"]
    names = {"fd_interest": "FD interest", "savings_interest": "Savings interest", "bond_interest": "Bond interest",
             "pf_interest_taxable": "Taxable PF interest", "dividend": "Dividends", "foreign_dividend": "Foreign dividends",
             "crypto_gain": "Crypto gains", "winnings": "Winnings", "business": "Business income", "other": "Other income"}
    rows += [(f"Other income: {names[k]}", "Form 122 (optional)", inr(v), "Interest certificate or statement") for k, v in other.items() if v]
    if f["other_tds"]:
        rows.append(("Tax already deducted on other income", "Form 122 (optional)", inr(f["other_tds"]), "Form 131 or Form 168"))
    for h in f["house_properties"]:
        if h["type"] == "let_out":
            rows.append((f"Let-out house {h.get('name', '')}: rent / municipal tax / loan interest", "Forms 122 and 124",
                         " / ".join(inr(h.get(k, 0)) for k in ("rent", "municipal_tax", "interest")), "Rent agreement, tax receipt, bank certificate"))
        elif regime == "old":
            rows.append((f"Own house {h.get('name', '')}: loan interest", "s.22 (old 24b)",
                         inr(min(h.get("interest", 0), lim["self_occupied_interest"])), "Bank interest certificate"))
    if regime == "old":
        for r in f["rent"]:
            if not any(m.get("hra", 0) > 0 for m in f["salary_months"].values()):
                continue
            rows.append((f"HRA: monthly rent {r['from']} to {r['to']}, {r['city']}", "Form 124 (old 12BB)", inr(r["monthly"]),
                         "Rent receipts, agreement, landlord PAN and relationship"))
        spec = [("Your own s.123 investments besides PF", "s.123 (old 80C)", "s123_80c", "Policy, ELSS or PPF receipts"),
                ("Own NPS contribution", "s.124 (old 80CCD(1B))", "nps_own_80ccd1b", "NPS statement"),
                ("Health insurance: self and family", "s.126 (old 80D)", "health_self_80d", "Premium receipt"),
                ("Health insurance: parents", "s.126 (old 80D)", "health_parents_80d", "Premium receipt"),
                ("Education loan interest", "s.129 (old 80E)", "education_loan_80e", "Bank certificate"),
                ("Donations, eligible amount", "s.133 (old 80G), usually claimed in the ITR", "donations_80g_eligible", "Donation receipt"),
                ("Disability", "s.127/154", "disability_80u_80dd", "Medical certificate"),
                ("Specified disease", "s.128 (old 80DDB)", "disease_80ddb", "Prescription and bills"),
                ("Other deductions", "As applicable", "other_old_regime", "Proof")]
        rows += [(a, b, inr(d[k]), p) for a, b, k, p in spec if d.get(k)]
    return rows


def render(res):
    f, both, best = res["facts"], res["both"], res["best"]
    rules, chosen = f["rules"], both[best]
    other = "old" if best == "new" else "new"
    saving = both[other]["payable"] - chosen["payable"]
    out = [f"# Tax estimate for tax year {rules['tax_year']}", "",
           f"Estimated total tax: **{inr(chosen['payable'])}** in the **{best} regime**, "
           + (f"{inr(saving)} less than the {other} regime." if saving else "the same as the other regime."), "",
           (f"Still to pay after tax already deducted or paid: **{inr(res['balance'])}**." if res["balance"] >= 0
            else f"You appear to have overpaid by **{inr(-res['balance'])}**, which comes back as a refund after filing."), "",
           f"Calculated on {f['as_of']} using rules last verified on {rules['last_verified']}. "
           "This is an estimate, not a filed return or professional advice.", ""]
    if f["warnings"]:
        out += ["## Check these first", ""] + [f"- {w}" for w in dict.fromkeys(f["warnings"])] + [""]

    out += ["## What to enter in ADP", "",
            "Labels differ between employers, so match each row to the nearest section on your ADP screen. "
            "Salary, bonus and RSU amounts paid through payroll are already in ADP; do not enter them again.", ""]
    out += table(["ADP section", "Law or form", "Enter", "Proof"], adp_rows(res))
    if f["adp_regime"] and f["adp_regime"] != best:
        out += [f"Your ADP regime is set to {f['adp_regime']}, but {best} is cheaper. If payroll will not change it now, you can "
                "choose it in your return, provided you have no business income and file on time.", ""]
    if any(g["bucket"] != "exempt" for g in f["gains"]):
        taxable = sum(max(0, v) for v in (chosen["income"]["st196"], chosen["income"]["lt197"], chosen["income"]["lt198"]))
        out += [f"Capital gains with special rates ({inr(taxable)} after losses) usually have no ADP field. "
                "Pay advance tax on them. Capital losses cannot be used to reduce salary TDS.", ""]

    out += ["## Tax still to be collected", ""]
    n = len(res["months_left"])
    out += [f"- Expected payroll tax for the year on salary, bonus and RSUs ({res['adp_regime']} regime): {inr(res['payroll_tax'])}.",
            f"- Payroll still has to deduct {inr(res['payroll_left'])}"
            + (f", about {inr(res['payroll_left'] / n)} a month over {n} month(s). Months with a bonus or vesting will be higher." if n else "."),
            f"- Not covered by payroll: {inr(res['outside_payroll'])}. Declare the income in ADP so payroll collects it, or pay it as advance tax.", ""]
    adv = rules["advance_tax"]
    # Advance tax is measured on tax left after all TDS expected in the year.
    advance_base = max(0, res["outside_payroll"] + res["credits"]["Advance tax paid"])
    exempt_senior = f["person"].get("resident", True) and f["person"]["age"] >= 60 and not f["other_by_type"].get("business")
    if advance_base >= adv["threshold"] and not exempt_senior:
        out += table(["Advance tax due by", "Total paid by then", "Status"],
                     [(d, inr(advance_base * p), "Date passed" if day(d) < f["as_of"] else "Upcoming") for d, p in adv["instalments"]])
        out += ["Late instalments can attract interest of about 1% a month, which is not included above. No interest applies to gains "
                "or dividends that arose later if you pay in the next instalment.", ""]

    out += ["## Both regimes compared", ""]
    rows = [(a, inr(both["new"]["lines"][i][1]), inr(both["old"]["lines"][i][1])) for i, (a, _) in enumerate(both["new"]["lines"])]
    pick = lambda label, fn: rows.append((label, inr(fn(both["new"])), inr(fn(both["old"]))))  # noqa: E731
    pick("Less deductions", lambda x: -x["deductions_total"])
    pick("Short-term equity gains, 20%", lambda x: x["income"]["st196"])
    pick("Long-term gains, 12.5%", lambda x: x["income"]["lt197"] + x["income"]["lt198"])
    pick("Crypto and winnings, 30%", lambda x: x["income"]["flat30"])
    pick("Taxable income", lambda x: x["total_income"])
    pick("Tax after rebate", lambda x: x["tax"])
    pick("Surcharge", lambda x: x["surcharge"])
    pick("Cess, 4%", lambda x: x["cess"])
    pick("Less foreign tax credit", lambda x: -x["foreign_tax_credit"])
    pick("**Total tax**", lambda x: x["payable"])
    out += table(["", "New regime", "Old regime"], rows)
    if chosen["deductions"]:
        out += ["Deductions used: " + "; ".join(f"{n} {inr(a)}" for n, a in chosen["deductions"]) + ".", ""]

    out += ["## Tax already paid", ""] + table(["Source", "Amount"], [(k, inr(v)) for k, v in res["credits"].items() if v] or [("None entered", inr(0))])

    first = f["first"].strftime("%Y-%m")
    out += [f"## Income received from the company, from {first}", ""]
    rows = [(m, *(inr(v[k]) for k in ("salary", "bonus", "rsu")), inr(sum(v.values())), inr(f["tds"].get(m, 0)))
            for m, v in f["by_month"].items() if m >= first]
    out += table(["Month", "Salary", "STI, LTI and other bonus", "RSU", "Total", "TDS"], rows)
    before = sum(sum(v.values()) for m, v in f["by_month"].items() if m < first)
    if before:
        out += [f"{inr(before)} received before {first} is not listed but is included in the yearly tax, because slabs apply to the whole year.", ""]

    if f["vests"]:
        out += ["## RSU and share awards, by instalment", "",
                "Each instalment is taxed as salary at the price on its own vesting date. Later price changes matter only when you sell.", ""]
        rows = []
        for v in sorted(f["vests"], key=lambda x: x["date"]):
            price = f"{v['currency']} {v['price']:,.2f}" + ("" if v["currency"] == "INR" else f" x ₹{v['fx']:.2f}")
            rows.append((f"{v['grant']} ({v['n']} of {v['of']})", v["date"], v["tax_year"], f"{v['units']:g}", price,
                         inr(v["value"]) + (" (estimate)" if v["estimated"] else ""), v["long_term_from"]))
        out += table(["Award", "Vests", "Tax year", "Shares", "Price", "Taxed as salary", "Long-term if sold on or after"], rows)

    if f["gains"]:
        out += ["## Investments sold", ""]
        how = {"slab": "Slab rate", "st196": "20%", "lt197": "12.5%", "lt198": "12.5% above ₹1.25 lakh", "exempt": "Exempt"}
        out += table(["Investment", "Bought", "Sold", "Type", "Gain or loss", "Tax rate"],
                     [(g["name"], g["buy"], g["sell"], "Long-term" if g["long_term"] else "Short-term", inr(g["gain"]), how[g["bucket"]]) for g in f["gains"]])
        carry = chosen["carry_forward"]
        if any(carry.values()):
            out += [f"Losses to carry forward: short-term {inr(carry['short_term'])}, long-term {inr(carry['long_term'])}. "
                    "They last 8 years, but new losses count only if you file by the due date.", ""]
    if f["holdings"]:
        out += ["## Investments still held", ""]
        rows = []
        for h in f["holdings"]:
            lt = long_term_from(h["asset"], day(h["buy_date"]), rules)
            state = "Always short-term" if lt is None else "Long-term now" if f["as_of"] >= lt else f"Short-term until {lt}"
            cur = h.get("current_value")
            rows.append((h.get("name", h["asset"]), h["buy_date"], inr(h["invested"]), inr(cur) if cur is not None else "Not given", state))
        out += table(["Investment", "Bought", "Invested", "Value now", "Status"], rows)
        out += [f"Total invested in these: {inr(sum(h['invested'] for h in f['holdings']))}. Nothing is taxed until you sell.", ""]
    if f["fds"]:
        out += ["## Fixed deposits", ""]
        out += table(["Bank", "Invested", "Rate", "Interest this tax year", "TDS"],
                     [(x.get("bank", "FD"), inr(x["principal"]), f"{x['rate']}%", inr(x["interest"]), inr(x.get("tds", 0))) for x in f["fds"]])
    return "\n".join(out)
