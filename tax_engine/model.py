"""Turns the interview answers (profile JSON) into dated income facts.

Every object is checked against a list of known keys: a misspelt key stops the
run, because silently dropping it would understate someone's tax.
"""
import calendar
import json
from datetime import date, timedelta
from pathlib import Path

RULES_DIR = Path(__file__).parent / "rules"

KEYS = {
    "profile": "tax_year as_of from_month no_income_before_from_month person salary salary_tds one_time "
               "rsu_grants previous_employer other_income fixed_deposits house_properties capital_gains holdings "
               "losses_brought_forward deductions rent taxes_paid foreign_tax adp_regime",
    "person": "age resident government_employee",
    "salary": "from to basic da hra special_allowance other_taxable employee_pf vpf professional_tax "
              "employer_pf employer_nps taxable_perquisites exempt_old_regime",
    "salary_tds": "month amount",
    "one_time": "type date amount note",
    "rsu_grants": "name plan company asset foreign currency grant_date units grant_value grant_price schedule "
                  "installment_dates actuals expected_price expected_fx sales",
    "schedule": "first_vest_after_months installments every_months percentages",
    "installment_dates": "date units",
    "actuals": "installment date units price fx sold_to_cover_units",
    "sales": "date units price fx installment expenses_inr",
    "previous_employer": "gross_salary exempt_old_regime professional_tax employee_pf tds employer_nps",
    "other_income": "type amount date tds note",
    "fixed_deposits": "bank principal rate start maturity compounding tds",
    "house_properties": "name type rent municipal_tax interest",
    "capital_gains": "name asset buy_date sell_date units cost sale_value expenses stt_paid fmv_31jan2018 "
                     "indexed_cost exemption",
    "holdings": "name asset buy_date units invested current_value",
    "losses_brought_forward": "short_term long_term house_property",
    "deductions": "s123_80c nps_own_80ccd1b health_self_80d health_parents_80d parents_senior "
                  "education_loan_80e donations_80g_eligible disability_80u_80dd disease_80ddb other_old_regime",
    "rent": "from to monthly city",
    "taxes_paid": "date type amount",
    "foreign_tax": "income tax",
}
LISTS = {"salary", "salary_tds", "one_time", "rsu_grants", "other_income", "fixed_deposits", "house_properties",
         "capital_gains", "holdings", "rent", "taxes_paid", "installment_dates", "actuals", "sales"}
OTHER_INCOME = {"fd_interest", "savings_interest", "bond_interest", "pf_interest_taxable", "dividend",
                "foreign_dividend", "crypto_gain", "winnings", "business", "other"}
TAX_TYPES = {"advance", "tcs", "self_assessment"}
# asset: (months after which it is long-term, long-term bucket, short-term bucket)
ASSETS = {
    "listed_equity": (12, "lt198", "st196"), "equity_mf": (12, "lt198", "st196"), "reit_invit": (12, "lt198", "st196"),
    "foreign_share": (24, "lt197", "slab"), "foreign_fund": (24, "lt197", "slab"),
    "unlisted_share": (24, "lt197", "slab"), "property": (24, "lt197", "slab"),
    "gold": (24, "lt197", "slab"), "gold_etf": (12, "lt197", "slab"),
    "sgb": (12, "lt197", "slab"), "sgb_original_redeemed": (12, "exempt", "slab"),
    "listed_bond": (12, "lt197", "slab"), "debt_mf": (24, "lt197", "slab"),
    "unlisted_bond": (None, None, "slab"), "market_linked_debenture": (None, None, "slab"),
}


class ProfileError(ValueError):
    pass


def check(obj, kind="profile"):
    if kind in LISTS:
        if not isinstance(obj, list):
            raise ProfileError(f"{kind} must be a list")
        rows = obj
    else:
        rows = [obj]
    allowed = set(KEYS[kind].split())
    for row in rows:
        if not isinstance(row, dict):
            raise ProfileError(f"{kind}: expected an object, got {row!r}")
        extra = set(row) - allowed
        if extra:
            raise ProfileError(f"{kind}: unknown field(s) {sorted(extra)}. Allowed: {sorted(allowed)}")
        for key, value in row.items():
            if key in KEYS and (kind == "profile" or isinstance(value, (list, dict))):
                check(value, key)
            elif isinstance(value, (int, float)) and not isinstance(value, bool) and value < 0:
                raise ProfileError(f"{kind}.{key} cannot be negative")


def load_rules(year):
    path = RULES_DIR / f"{year}.json"
    if not path.exists():
        have = ", ".join(sorted(p.stem for p in RULES_DIR.glob("*.json")))
        raise ProfileError(f"No verified rules for tax year {year}. Available: {have}. Use the update-tax-rules skill.")
    return json.loads(path.read_text())


def day(text):
    try:
        return date.fromisoformat(text)
    except (TypeError, ValueError):
        raise ProfileError(f"Bad date {text!r}; use YYYY-MM-DD") from None


def month(text):
    return day(f"{text}-01")


def add_months(d, n):
    y, m = divmod(d.year * 12 + d.month - 1 + n, 12)
    return date(y, m + 1, min(d.day, calendar.monthrange(y, m + 1)[1]))


def months_between(first, last):
    out = []
    while first <= last:
        out.append(first.strftime("%Y-%m"))
        first = add_months(first, 1)
    return out


def tax_year_of(d):
    y = d.year if d.month >= 4 else d.year - 1
    return f"{y}-{(y + 1) % 100:02d}"


def long_term_from(asset, buy, rules):
    """First sale date that counts as long-term, or None if the asset never does."""
    if asset not in ASSETS:
        raise ProfileError(f"Unknown asset type {asset!r}. Use one of {sorted(ASSETS)}")
    months = ASSETS[asset][0]
    if asset == "debt_mf" and buy >= day(rules["capital_gains"]["debt_mf_cutoff"]):
        months = None
    # Must be held for MORE than N months, so the anniversary itself is still short-term.
    return None if months is None else add_months(buy, months) + timedelta(days=1)


def classify_gain(cg, rules, warnings):
    buy, sell = day(cg["buy_date"]), day(cg["sell_date"])
    name = cg.get("name", cg["asset"])
    if sell < buy:
        raise ProfileError(f"{name}: sold before it was bought")
    lt_from = long_term_from(cg["asset"], buy, rules)
    long_term = lt_from is not None and sell >= lt_from
    _, lt_bucket, st_bucket = ASSETS[cg["asset"]]
    bucket = lt_bucket if long_term else st_bucket
    if not cg.get("stt_paid", True):
        bucket = {"lt198": "lt197", "st196": "slab"}.get(bucket, bucket)
    cost = cg["cost"]
    if bucket == "lt198" and buy <= day(rules["capital_gains"]["equity_grandfather_date"]):
        if "fmv_31jan2018" in cg:
            cost = max(cost, min(cg["fmv_31jan2018"], cg["sale_value"]))
        else:
            warnings.append(f"{name}: bought on or before 31 Jan 2018. Give its total value on that date; "
                            "it can raise the cost and cut the tax.")
    gain = cg["sale_value"] - cost - cg.get("expenses", 0)
    if cg.get("exemption"):
        if gain > 0 and long_term:
            gain = max(0, gain - cg["exemption"])
            warnings.append(f"{name}: a reinvestment exemption was applied as entered. Have a CA confirm it.")
        else:
            warnings.append(f"{name}: the exemption was ignored because this is not a long-term gain.")
    relief = 0
    if (cg["asset"] == "property" and bucket == "lt197" and gain > 0
            and buy < day(rules["capital_gains"]["property_indexation_cutoff"])):
        if "indexed_cost" in cg:
            c = rules["capital_gains"]
            indexed = max(0, cg["sale_value"] - cg.get("expenses", 0) - cg["indexed_cost"] - cg.get("exemption", 0))
            relief = max(0, c["ltcg_rate"] * gain - c["property_indexed_rate"] * indexed)
        else:
            warnings.append(f"{name}: bought before 23 Jul 2024, so 20% with indexation may be cheaper. "
                            "Add indexed_cost to compare.")
    return {"name": name, "asset": cg["asset"], "buy": buy, "sell": sell, "long_term": long_term,
            "bucket": bucket, "gain": gain, "relief": relief, "cost": cost, "sale_value": cg["sale_value"]}


def expand_grant(g, as_of, warnings):
    """All instalments of a grant, each valued at the price on its own vesting date."""
    name = g.get("name") or f"{g.get('company', 'Company')} {g.get('plan', 'RSU')} {g.get('grant_date', '')}".strip()
    if ("schedule" in g) == ("installment_dates" in g):
        raise ProfileError(f"{name}: give either schedule or installment_dates")
    if "installment_dates" in g:
        rows = [(day(i["date"]), i["units"]) for i in g["installment_dates"]]
    else:
        total = g.get("units")
        if total is None:
            if not g.get("grant_value") or not g.get("grant_price"):
                raise ProfileError(f"{name}: give units, or grant_value and grant_price")
            total = int(g["grant_value"] / g["grant_price"])
            warnings.append(f"{name}: {total} units estimated from the grant value. Replace with the units in your grant letter.")
        s, n = g["schedule"], g["schedule"]["installments"]
        shares = s.get("percentages") or [100 / n] * n
        if len(shares) != n or abs(sum(shares) - 100) > 0.01:
            raise ProfileError(f"{name}: percentages must have {n} entries adding up to 100")
        rows, given, run = [], 0, 0
        for i, pct in enumerate(shares):
            run += pct
            upto = total if i == n - 1 else int(total * run / 100 + 1e-9)
            rows.append((add_months(day(g["grant_date"]),
                                    s.get("first_vest_after_months", 12) + i * s.get("every_months", 12)), upto - given))
            given = upto
    foreign = g.get("foreign", g.get("currency", "INR") != "INR")
    is_inr = g.get("currency", "INR") == "INR"
    actuals = {}
    for a in g.get("actuals", []):
        if not 1 <= a.get("installment", 0) <= len(rows) or a["installment"] in actuals:
            raise ProfileError(f"{name}: actuals need a unique installment number from 1 to {len(rows)}")
        actuals[a["installment"]] = a
    vests = []
    for i, (when, units) in enumerate(rows, 1):
        a = actuals.get(i, {})
        when = day(a["date"]) if "date" in a else when
        units = a.get("units", units)
        price, fx = a.get("price", g.get("expected_price")), a.get("fx", 1 if is_inr else g.get("expected_fx"))
        if price is None or fx is None:
            raise ProfileError(f"{name} instalment {i}: needs a share price and exchange rate "
                               "(actuals.price/fx once vested, expected_price/expected_fx before)")
        estimated = "price" not in a or (not is_inr and "fx" not in a)
        if when <= as_of and estimated:
            warnings.append(f"{name} instalment {i} vested on {when} but uses an assumed price or exchange rate. "
                            "Enter the figures from the vesting statement or payslip.")
        cover = a.get("sold_to_cover_units", 0)
        if cover > units:
            raise ProfileError(f"{name} instalment {i}: more units sold to cover than vested")
        vests.append({"grant": name, "plan": g.get("plan", "RSU"), "n": i, "of": len(rows), "date": when, "units": units,
                      "price": price, "fx": fx, "currency": g.get("currency", "INR"), "value": units * price * fx,
                      "estimated": estimated, "left": units - cover, "foreign": foreign,
                      "asset": g.get("asset", "foreign_share" if foreign else "listed_equity")})
    sales = []
    for s in sorted(g.get("sales", []), key=lambda x: x["date"]):
        sold, need = day(s["date"]), s["units"]
        if "price" not in s or (not is_inr and "fx" not in s):
            raise ProfileError(f"{name}: a sale needs its price and exchange rate")
        for v in sorted(vests, key=lambda x: x["date"]):
            if need <= 0:
                break
            if v["date"] > sold or ("installment" in s and s["installment"] != v["n"]):
                continue
            q = min(need, v["left"])
            if q <= 0:
                continue
            v["left"] -= q
            need -= q
            sales.append({"name": f"{name} instalment {v['n']} ({q:g} shares)", "asset": v["asset"],
                          "buy_date": v["date"].isoformat(), "sell_date": s["date"], "cost": q * v["price"] * v["fx"],
                          "sale_value": q * s["price"] * s.get("fx", 1),
                          "expenses": s.get("expenses_inr", 0) * q / s["units"]})
        if need > 1e-6:
            raise ProfileError(f"{name}: sale on {s['date']} is for more shares than were vested and unsold")
    return vests, sales


def fd_interest(fd, start, end):
    """Interest accrued inside the tax year. end is the last day of the year."""
    opened, matures = day(fd["start"]), day(fd["maturity"])
    lo, hi = max(opened, start), min(matures, end + timedelta(days=1))
    if hi <= lo:
        return 0
    if fd["rate"] < 1:
        raise ProfileError(f"FD rate {fd['rate']} looks like a fraction; enter 7 for 7%")
    r, p = fd["rate"] / 100, fd["principal"]
    mode = fd.get("compounding", "quarterly")
    if mode == "payout":
        return p * r * (hi - lo).days / 365
    if mode != "quarterly":
        raise ProfileError("FD compounding must be quarterly or payout")

    def worth(d):
        return p * (1 + r / 4) ** (4 * (d - opened).days / 365)
    return worth(hi) - worth(lo)
