"""Income tax for a salaried individual under both regimes."""
from .model import (OTHER_INCOME, TAX_TYPES, ProfileError, check, classify_gain, day, expand_grant, fd_interest,
                    load_rules, month, months_between, tax_year_of)

GAIN_BUCKETS = ("slab", "st196", "lt197", "lt198")
PAY = ("basic", "da", "hra", "special_allowance", "other_taxable", "taxable_perquisites")


def slab_tax(income, slabs):
    tax, lower = 0, 0
    for upper, rate in slabs:
        if income <= lower:
            break
        tax += (min(income, upper) if upper else income) * rate - lower * rate
        lower = upper
    return tax


def slabs_for(regime, age, rules):
    slabs = [list(s) for s in rules[regime]["slabs"]]
    if regime == "old" and age >= 60:
        slabs[0][0] = rules["old"]["senior_exemption"]
    if regime == "old" and age >= 80:
        slabs = [[rules["old"]["super_senior_exemption"], 0]] + slabs[2:]
    return slabs


def _base(inc, regime, person, rules):
    """Tax before surcharge as (tax on ordinary income, tax on income whose surcharge is capped)."""
    c, r = rules["capital_gains"], rules[regime]
    slabs = slabs_for(regime, person.get("age", 0), rules)
    resident = person.get("resident", True)
    normal, st, l7, l8 = inc["normal"], inc["st196"], inc["lt197"], inc["lt198"]
    total = normal + st + l7 + l8 + inc["flat30"]
    if resident:  # unused basic exemption can absorb these gains
        spare = max(0, slabs[0][0] - normal)
        use = min(spare, st); st -= use; spare -= use
        use = min(spare, l7); l7 -= use; spare -= use
        l8 -= min(spare, l8)
    slab = slab_tax(normal, slabs)
    st_tax = st * c["stcg_equity_rate"]
    l7_tax = max(0, l7 * c["ltcg_rate"] - inc["relief"])
    l8_tax = max(0, l8 - c["ltcg_equity_exemption"]) * c["ltcg_rate"]
    rebate, limit = 0, r["rebate_income_limit"]
    if resident and regime == "new":
        if total <= limit:
            rebate = min(slab, r["rebate_max"])
        else:  # marginal relief: slab tax cannot exceed the income above the limit
            rebate = max(0, slab - (total - limit))
    elif resident and total <= limit:
        rebate = min(slab + st_tax + l7_tax, r["rebate_max"])
    dividend_tax = slab * min(1, inc["dividend"] / normal) if normal > 0 else 0
    capped = dividend_tax + st_tax + l7_tax + l8_tax
    ordinary = slab - dividend_tax + inc["flat30"] * c["vda_and_winnings_rate"]
    off = min(rebate, ordinary)
    return ordinary - off, capped - (rebate - off), rebate, total


def _with_surcharge(inc, regime, person, rules):
    ordinary, capped, rebate, total = _base(inc, regime, person, rules)
    bands, cap = rules["surcharge_bands"], rules["surcharge_cap_gains_dividend"]
    uncapped_income = total - inc["st196"] - inc["lt197"] - inc["lt198"] - min(inc["dividend"], inc["normal"])
    # The two lower bands look at total income; 25% and 37% ignore dividends and these gains.
    crossed = [(limit, rate, total if i < 2 else uncapped_income) for i, (limit, rate) in enumerate(bands)]
    crossed = [x for x in crossed if x[2] > x[0]]
    if not crossed:
        return ordinary + capped, 0, rebate, total
    limit, rate, measured = crossed[-1]
    lower = crossed[-2][1] if len(crossed) > 1 else 0
    top = rules[regime]["max_surcharge"]
    rate, lower = min(rate, top), min(lower, top)
    surcharge = ordinary * rate + capped * min(rate, cap)
    excess = measured - limit
    at = dict(inc)
    left = excess
    for key in ("normal", "flat30", "st196", "lt197", "lt198"):
        use = min(left, at[key]); at[key] -= use; left -= use
    at["dividend"] = min(at["dividend"], at["normal"])
    o2, c2, _, _ = _base(at, regime, person, rules)
    ceiling = o2 * (1 + lower) + c2 * (1 + min(lower, cap)) + excess
    return ordinary + capped, max(0, min(surcharge, ceiling - ordinary - capped)), rebate, total


def tax_on(inc, regime, person, rules):
    inc = {k: round(v / 10) * 10 if k != "relief" else v for k, v in inc.items()}
    base, surcharge, rebate, total = _with_surcharge(inc, regime, person, rules)
    cess = (base + surcharge) * rules["cess"]
    return {"tax": base, "surcharge": surcharge, "cess": cess, "rebate": rebate, "total_income": total,
            "total_tax": round((base + surcharge + cess) / 10) * 10}


def net_gains(gains, brought_forward, slab_rate_high):
    """Set losses against gains: short-term losses against anything, long-term losses only against long-term."""
    pos = {b: sum(g["gain"] for g in gains if g["bucket"] == b and g["gain"] > 0) for b in GAIN_BUCKETS}
    st_loss = -sum(g["gain"] for g in gains if g["gain"] < 0 and g["bucket"] in ("slab", "st196"))
    lt_loss = -sum(g["gain"] for g in gains if g["gain"] < 0 and g["bucket"] in ("lt197", "lt198"))
    first = ["slab", "st196"] if slab_rate_high else ["st196", "slab"]

    def absorb(loss, order):
        for b in order:
            use = min(loss, pos[b]); pos[b] -= use; loss -= use
        return loss
    lt_loss = absorb(lt_loss, ["lt197", "lt198"])
    st_loss = absorb(st_loss, first + ["lt197", "lt198"])
    lt_old = absorb(brought_forward.get("long_term", 0), ["lt197", "lt198"])
    st_old = absorb(brought_forward.get("short_term", 0), first + ["lt197", "lt198"])
    return pos, {"short_term": st_loss + st_old, "long_term": lt_loss + lt_old}


def hra_exempt(facts, rules):
    total = 0
    for m, pay in facts["salary_months"].items():
        rents = [r for r in facts["rent"] if month(r["from"]) <= month(m) <= month(r["to"])]
        base = pay.get("basic", 0) + pay.get("da", 0)
        for r in rents[:1]:
            share = 0.5 if r["city"].strip().lower() in rules["hra_50pct_cities"] else 0.4
            total += max(0, min(pay.get("hra", 0), share * base, r["monthly"] - 0.1 * base))
    return total


def rent_without_hra(facts):
    """Months and total rent that can count under s.134 (old 80GG). HRA in any month, or an own home lived in, rules it out."""
    if (any(m.get("hra", 0) > 0 for m in facts["salary_months"].values()) or facts["previous_employer"].get("exempt_old_regime", 0) > 0
            or facts["person"].get("resident", True) is False or any(h["type"] == "self_occupied" for h in facts["house_properties"])):
        return 0, 0
    start, end = day(facts["rules"]["start"]), day(facts["rules"]["end"])
    paid = {}
    for r in facts["rent"]:
        for m in months_between(month(r["from"]), month(r["to"])):
            if start <= month(m) <= end and r["monthly"] > 0:
                paid.setdefault(m, r["monthly"])
    return len(paid), sum(paid.values())


def house_income(houses, regime, brought_forward, rules):
    lim, let_out, own = rules["old_regime_limits"], 0, 0
    for h in houses:
        interest = h.get("interest", 0)
        if h["type"] == "self_occupied":
            own += interest if regime == "old" else 0
        elif h["type"] == "let_out":
            net = h.get("rent", 0) - h.get("municipal_tax", 0)
            let_out += net - 0.3 * max(0, net) - interest
        else:
            raise ProfileError("house_properties.type must be self_occupied or let_out")
    income = let_out - min(own, lim["self_occupied_interest"])
    if income > 0:
        return max(0, income - brought_forward), 0
    allowed = min(-income, lim["house_property_loss_setoff"]) if regime == "old" else 0
    return -allowed, -income - allowed


def compute(facts, regime, rules, salary_only=False):
    person, d = facts["person"], facts["deductions"]
    r, lim = rules[regime], rules["old_regime_limits"]
    months, prev = facts["salary_months"].values(), facts["previous_employer"]
    s = lambda key: sum(m.get(key, 0) for m in months)  # noqa: E731
    lines, deductions = [], []

    def deduct(name, amount):
        if amount > 0:
            deductions.append((name, amount))

    own_pay = sum(s(k) for k in PAY) + facts["one_time_total"] + facts["rsu_total"]
    employer_nps, employer_pf = s("employer_nps"), s("employer_pf")
    excess = max(0, employer_nps + employer_pf - rules["employer_retirement_cap"])
    gross = own_pay + employer_nps + excess + prev.get("gross_salary", 0) + prev.get("employer_nps", 0)
    exempt = 0
    if regime == "old":
        exempt = hra_exempt(facts, rules) + s("exempt_old_regime") + prev.get("exempt_old_regime", 0)
        exempt += min(lim["professional_tax"], s("professional_tax") + prev.get("professional_tax", 0))
    standard = min(r["standard_deduction"], max(0, gross - exempt))
    salary = max(0, gross - exempt - standard)
    lines += [("Gross salary, bonus and RSU", gross), ("Less old-regime exemptions (HRA, LTA, professional tax)", -exempt),
              ("Less standard deduction", -standard)]

    other = dict(facts["other_by_type"]) if not salary_only else {}
    house, house_unused = (0, 0) if salary_only else house_income(
        facts["house_properties"], regime, facts["bf"].get("house_property", 0), rules)
    dividend = other.get("dividend", 0) + other.get("foreign_dividend", 0)
    flat30 = other.pop("crypto_gain", 0) + other.pop("winnings", 0)
    gains, carry = ({b: 0 for b in GAIN_BUCKETS}, {}) if salary_only else net_gains(
        facts["gains"], facts["bf"], salary > (2000000 if regime == "new" else 1000000))
    normal = salary + sum(other.values()) + gains["slab"] + house
    if house < 0 and normal < 0:
        normal = 0
    lines += [("House property", house), ("Other income at slab rate", sum(other.values())),
              ("Capital gains at slab rate", gains["slab"])]

    pct = r.get("employer_nps_pct_government") if person.get("government_employee") else None
    pct = pct or r["employer_nps_pct"]
    wages = s("basic") + s("da")
    deduct("Employer NPS, s.124 (old 80CCD(2))",
           min(employer_nps, pct * wages) + (prev.get("employer_nps", 0)))
    if regime == "old":
        senior = person.get("age", 0) >= 60
        pf = s("employee_pf") + s("vpf") + prev.get("employee_pf", 0)
        deduct("PF, ELSS, PPF, insurance, home loan principal, s.123 (old 80C)", min(lim["s123_80c"], pf + d.get("s123_80c", 0)))
        deduct("Own NPS, s.124 (old 80CCD(1B))", min(lim["s124_nps_extra_80ccd1b"], d.get("nps_own_80ccd1b", 0)))
        cap = lambda old: lim["s126_80d_senior" if old else "s126_80d"]  # noqa: E731
        deduct("Health insurance, s.126 (old 80D)", min(cap(senior), d.get("health_self_80d", 0))
               + min(cap(d.get("parents_senior", False)), d.get("health_parents_80d", 0)))
        deduct("Education loan interest, s.129 (old 80E)", d.get("education_loan_80e", 0))
        deduct("Donations, s.133 (old 80G)", d.get("donations_80g_eligible", 0))
        deduct("Disability or treatment, s.127/128/154", d.get("disability_80u_80dd", 0) + d.get("disease_80ddb", 0))
        deduct("Other old-regime deductions", d.get("other_old_regime", 0))
        savings = other.get("savings_interest", 0)
        if senior:
            deduct("Deposit interest, s.153 (old 80TTB)", min(lim["s153_80ttb_senior"], savings + other.get("fd_interest", 0)))
        else:
            deduct("Savings interest, s.153 (old 80TTA)", min(lim["s153_80tta"], savings))
    if regime == "old" and not salary_only:
        # Claimed in the return, not through payroll. Last, because its limits use the income left after every other deduction. Gains taxed at special rates stay out.
        rent_months, rent_paid = rent_without_hra(facts)
        left = max(0, normal - sum(a for _, a in deductions))
        deduct("Rent without HRA, s.134 (old 80GG)", min(lim["s134_rent_monthly"] * rent_months, lim["s134_rent_income_share"] * left,
                                                         rent_paid - lim["s134_rent_over_income_share"] * left))
    total_deductions = min(max(0, normal), sum(a for _, a in deductions))
    normal = max(0, normal - total_deductions)
    relief = 0 if salary_only else sum(g["relief"] for g in facts["gains"])
    inc = {"normal": normal, "dividend": min(dividend, normal), "st196": gains["st196"], "lt197": gains["lt197"],
           "lt198": gains["lt198"], "flat30": flat30, "relief": relief}
    out = tax_on(inc, regime, person, rules)
    ftc = 0
    ft = facts["foreign_tax"]
    if ft and not salary_only and out["total_income"] > 0:
        ftc = min(ft["tax"], ft["income"] * out["total_tax"] / out["total_income"])
    out.update(regime=regime, lines=lines, deductions=deductions, deductions_total=total_deductions, income=inc,
               gross_salary=gross, foreign_tax_credit=ftc, carry_forward=carry, house_loss_unused=house_unused,
               payable=max(0, out["total_tax"] - ftc))
    return out


def gather(profile):
    check(profile)
    rules = load_rules(profile.get("tax_year", "2026-27"))
    start, end, warnings = day(rules["start"]), day(rules["end"]), []
    if "as_of" not in profile:
        raise ProfileError("as_of (today's date) is required")
    as_of, first = day(profile["as_of"]), month(profile.get("from_month", rules["start"][:7]))
    if not start <= first <= end:
        raise ProfileError(f"from_month must fall inside tax year {rules['tax_year']}")
    in_year = lambda d: start <= d <= end  # noqa: E731
    if (as_of - day(rules["last_verified"])).days > 30:
        warnings.append(f"Tax rules were last verified on {rules['last_verified']}. Run the update-tax-rules skill first.")

    salary_months = {}
    for row in profile.get("salary", []):
        for m in months_between(month(row["from"]), month(row["to"])):
            if not in_year(month(m)):
                continue
            if m in salary_months:
                raise ProfileError(f"Two salary rows cover {m}")
            salary_months[m] = {k: v for k, v in row.items() if k not in ("from", "to")}
    by_month = {m: {"salary": sum(p.get(k, 0) for k in PAY), "bonus": 0, "rsu": 0} for m, p in salary_months.items()}

    def add(when, kind, amount):
        key = when.strftime("%Y-%m")
        by_month.setdefault(key, {"salary": 0, "bonus": 0, "rsu": 0})[kind] += amount

    one_time_total = 0
    for o in profile.get("one_time", []):
        if in_year(day(o["date"])):
            one_time_total += o["amount"]
            add(day(o["date"]), "bonus", o["amount"])
        else:
            warnings.append(f"{o['type']} on {o['date']} falls outside tax year {rules['tax_year']} and was left out.")

    vests, sales = [], []
    for g in profile.get("rsu_grants", []):
        v, sold = expand_grant(g, as_of, warnings)
        vests += v
        sales += sold
    rsu_total = 0
    for v in vests:
        if in_year(v["date"]):
            rsu_total += v["value"]
            add(v["date"], "rsu", v["value"])
        v["long_term_from"] = _lt(v, rules)
        v["tax_year"] = tax_year_of(v["date"])

    gains = []
    for cg in profile.get("capital_gains", []) + sales:
        if in_year(day(cg["sell_date"])):
            gains.append(classify_gain(cg, rules, warnings))
        else:
            warnings.append(f"Sale of {cg.get('name', cg['asset'])} on {cg['sell_date']} is outside this tax year and was left out.")

    other, other_tds = {}, 0
    for o in profile.get("other_income", []):
        if o["type"] not in OTHER_INCOME:
            raise ProfileError(f"other_income.type must be one of {sorted(OTHER_INCOME)}")
        if "date" in o and not in_year(day(o["date"])):
            warnings.append(f"{o['type']} on {o['date']} is outside this tax year and was left out.")
            continue
        other[o["type"]] = other.get(o["type"], 0) + o["amount"]
        other_tds += o.get("tds", 0)
    fds = []
    for fd in profile.get("fixed_deposits", []):
        amount = fd_interest(fd, start, end)
        fds.append({**fd, "interest": amount})
        other["fd_interest"] = other.get("fd_interest", 0) + amount
        other_tds += fd.get("tds", 0)

    tds = {}
    for t in profile.get("salary_tds", []):
        if in_year(month(t["month"])):
            tds[t["month"]] = tds.get(t["month"], 0) + t["amount"]
        else:
            warnings.append(f"Salary TDS for {t['month']} is outside this tax year and was left out.")
    paid = {"advance": 0, "tcs": 0, "self_assessment": 0}
    for t in profile.get("taxes_paid", []):
        if t["type"] not in TAX_TYPES:
            raise ProfileError(f"taxes_paid.type must be one of {sorted(TAX_TYPES)}")
        paid[t["type"]] += t["amount"]

    prev = profile.get("previous_employer", {})
    earliest = min(by_month, default=None)
    if (earliest and earliest > rules["start"][:7] and not prev and not profile.get("no_income_before_from_month")):
        warnings.append(f"Income starts in {earliest}. Tax is charged on the whole year from April, so add earlier salary under "
                        "previous_employer, or set no_income_before_from_month if there was none.")
    pf = sum(p.get("employee_pf", 0) + p.get("vpf", 0) for p in salary_months.values()) + prev.get("employee_pf", 0)
    if pf > rules["employee_pf_interest_threshold"]:
        warnings.append("Your own PF and VPF exceed ₹2.5 lakh this year, so interest on the excess is taxable. "
                        "Add it as pf_interest_taxable.")
    if other.get("business"):
        warnings.append("Business, freelance or F&O income is only added at slab rates here. It needs ITR-3, it limits how often "
                        "you can switch regime, and a CA should review it.")
    if any(r["monthly"] > 0 for r in profile.get("rent", [])) and not any(m.get("hra", 0) > 0 for m in salary_months.values()):
        warnings.append("You pay rent but have no HRA entered. If the payslip shows HRA, add it. Without HRA, the old regime allows a smaller "
                        "rent deduction, but not if you, your spouse or your minor child own a home where you live or work, or if you got HRA "
                        "from another job this year. File Form 31 with your return to claim it.")
    if not profile.get("person", {}).get("resident", True):
        warnings.append("Non-resident rules are only partly covered. Have a CA review this.")
    if any(v["foreign"] and v["date"] <= as_of for v in vests) or any(g["asset"].startswith("foreign") for g in gains):
        warnings.append("Foreign shares held at any time in the calendar year must be shown in Schedule FA of ITR-2 or ITR-3, "
                        "even if nothing was sold.")
    if "age" not in profile.get("person", {}):
        raise ProfileError("person.age is required")
    return {"rules": rules, "warnings": warnings, "as_of": as_of, "first": first, "person": profile["person"],
            "salary_months": salary_months, "by_month": dict(sorted(by_month.items())), "one_time_total": one_time_total,
            "rsu_total": rsu_total, "vests": vests, "gains": gains, "other_by_type": other, "other_tds": other_tds,
            "fds": fds, "tds": tds, "paid": paid, "previous_employer": prev, "rent": profile.get("rent", []),
            "house_properties": profile.get("house_properties", []), "bf": profile.get("losses_brought_forward", {}),
            "deductions": profile.get("deductions", {}), "foreign_tax": profile.get("foreign_tax"),
            "holdings": profile.get("holdings", []), "one_time": profile.get("one_time", []),
            "adp_regime": profile.get("adp_regime")}


def _lt(v, rules):
    from .model import long_term_from
    return long_term_from(v["asset"], v["date"], rules)


def run(profile):
    f = gather(profile)
    rules = f["rules"]
    both = {r: compute(f, r, rules) for r in ("new", "old")}
    best = "old" if both["old"]["payable"] < both["new"]["payable"] else "new"
    chosen = both[best]
    credits = {"Salary TDS so far": sum(f["tds"].values()), "Previous employer TDS": f["previous_employer"].get("tds", 0),
               "Bank and other TDS": f["other_tds"], "Advance tax paid": f["paid"]["advance"],
               "TCS": f["paid"]["tcs"], "Self-assessment tax": f["paid"]["self_assessment"]}
    balance = chosen["payable"] - sum(credits.values())
    end = day(rules["end"])
    after = max(f["first"], f["as_of"].replace(day=1))
    left = [m for m in months_between(after, end) if m not in f["tds"]]
    adp = f["adp_regime"] or best
    payroll = compute(f, adp, rules, salary_only=True)["total_tax"]
    payroll_left = max(0, payroll - credits["Salary TDS so far"] - credits["Previous employer TDS"])
    return {"facts": f, "both": both, "best": best, "credits": credits, "balance": balance, "months_left": left,
            "adp_regime": adp, "payroll_tax": payroll, "payroll_left": payroll_left,
            "outside_payroll": max(0, balance - payroll_left)}
