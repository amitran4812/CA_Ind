"""The app's calculator (app/engine.js) must agree with tax_engine on many random profiles."""
import json
import random
import shutil
import subprocess
import unittest
from pathlib import Path

from tax_engine.compute import run
from tax_engine.model import ASSETS, KEYS, OTHER_INCOME

ROOT = Path(__file__).parent.parent
NODE = """
const fs=require('fs'),T=require('./app/engine.js'),rules=JSON.parse(fs.readFileSync('tax_engine/rules/2026-27.json'));
const pick=r=>({new:r.both.new.payable,old:r.both.old.payable,sn:r.both.new.surcharge,so:r.both.old.surcharge,ti:r.both.old.total_income,
 best:r.best,balance:r.balance,payroll:r.payroll_tax,outside:r.outside_payroll,left:r.months_left,rsu:r.facts.rsu_total,
 carry:r.both.new.carry_forward,buckets:r.facts.gains.map(g=>[g.bucket,g.gain]),months:r.facts.by_month,warnings:r.facts.warnings.length});
console.log(JSON.stringify(JSON.parse(fs.readFileSync(0)).map(p=>pick(T.run(p,rules)))));
"""


def pick(r):
    n, o = r["both"]["new"], r["both"]["old"]
    return {"new": n["payable"], "old": o["payable"], "sn": n["surcharge"], "so": o["surcharge"], "ti": o["total_income"],
            "best": r["best"], "balance": r["balance"], "payroll": r["payroll_tax"], "outside": r["outside_payroll"],
            "left": r["months_left"], "rsu": r["facts"]["rsu_total"], "carry": n["carry_forward"],
            "buckets": [[g["bucket"], g["gain"]] for g in r["facts"]["gains"]], "months": r["facts"]["by_month"],
            "warnings": len(dict.fromkeys(r["facts"]["warnings"]))}


def random_profile(rnd):
    amt = lambda top: rnd.choice([0, rnd.randrange(top), rnd.randrange(top)])  # noqa: E731
    d = lambda a, b: f"{rnd.randint(a, b)}-{rnd.randint(1, 12):02d}-{rnd.randint(1, 28):02d}"  # noqa: E731
    year = lambda: rnd.choice([f"2026-{rnd.randint(4, 12):02d}-{rnd.randint(1, 28):02d}", f"2027-{rnd.randint(1, 3):02d}-{rnd.randint(1, 28):02d}"])  # noqa: E731
    size = rnd.choice([30000, 100000, 500000, 3000000])
    p = {"tax_year": "2026-27", "as_of": rnd.choice(["2026-12-30", "2026-05-02", "2027-03-20"]), "from_month": rnd.choice(["2026-04", "2026-10"]),
         "person": {"age": rnd.choice([30, 45, 61, 82]), "resident": rnd.random() < .9, "government_employee": rnd.random() < .2}}
    p["salary"] = [{"from": a, "to": b, "basic": amt(size), "hra": amt(size // 2), "special_allowance": amt(size), "employee_pf": amt(20000),
                    "employer_pf": amt(60000), "employer_nps": amt(40000), "professional_tax": 200, "exempt_old_regime": amt(5000)}
                   for a, b in rnd.choice([[("2026-04", "2027-03")], [("2026-04", "2026-08"), ("2026-09", "2027-03")], [("2026-08", "2027-03")]])]
    p["salary_tds"] = [{"month": m, "amount": amt(size)} for m in ("2026-04", "2026-09", "2026-12")]
    p["one_time"] = [{"type": "STI", "date": rnd.choice([year(), "2025-09-09"]), "amount": amt(size * 4)}]
    p["other_income"] = [{"type": t, "amount": amt(size * 3), "tds": amt(5000)} for t in rnd.sample(sorted(OTHER_INCOME), 3)]
    p["fixed_deposits"] = [{"principal": amt(2000000), "rate": 7.1, "start": d(2024, 2026), "maturity": d(2027, 2029), "compounding": rnd.choice(["quarterly", "payout"])}]
    p["capital_gains"] = []
    for _ in range(rnd.randint(0, 6)):
        g = {"asset": rnd.choice(sorted(ASSETS)), "buy_date": d(2016, 2025), "sell_date": year(), "cost": amt(size * 20), "sale_value": amt(size * 25), "expenses": amt(1000)}
        if rnd.random() < .3:
            g["fmv_31jan2018"] = amt(size * 20)
        if rnd.random() < .3:
            g["indexed_cost"] = amt(size * 25)
        if rnd.random() < .2:
            g["exemption"] = amt(size * 5)
        if rnd.random() < .1:
            g["stt_paid"] = False
        p["capital_gains"].append(g)
    n = rnd.randint(1, 5)
    p["rsu_grants"] = [{"name": "G", "currency": rnd.choice(["USD", "INR"]), "grant_date": d(2023, 2025), "units": rnd.randint(50, 2000),
                        "schedule": {"first_vest_after_months": 12, "installments": n, "every_months": rnd.choice([3, 6, 12])},
                        "expected_price": 40.5, "expected_fx": 89.3, "actuals": [{"installment": 1, "price": 51.25, "fx": 88.7, "sold_to_cover_units": 3}],
                        "sales": [{"date": "2027-03-10", "units": 5, "price": rnd.choice([20, 90]), "fx": 90.1, "expenses_inr": 100}]}]
    p["house_properties"] = [{"type": rnd.choice(["self_occupied", "let_out"]), "rent": amt(600000), "municipal_tax": amt(20000), "interest": amt(700000)}]
    p["rent"] = [{"from": "2026-06", "to": "2027-03", "monthly": amt(60000), "city": rnd.choice(["Pune", "Jaipur"])}]
    p["deductions"] = {"s123_80c": amt(200000), "nps_own_80ccd1b": amt(80000), "health_self_80d": amt(60000), "health_parents_80d": amt(60000),
                       "parents_senior": rnd.random() < .5, "education_loan_80e": amt(90000)}
    p["losses_brought_forward"] = {"short_term": amt(size), "long_term": amt(size), "house_property": amt(100000)}
    p["taxes_paid"] = [{"type": "advance", "amount": amt(size)}]
    p["foreign_tax"] = {"income": amt(100000), "tax": amt(25000)}
    if rnd.random() < .3:
        p["previous_employer"] = {"gross_salary": amt(size * 4), "tds": amt(size), "employee_pf": amt(50000)}
    if rnd.random() < .5:
        p["adp_regime"] = rnd.choice(["new", "old"])
    return p


@unittest.skipUnless(shutil.which("node"), "node is not installed")
class SameAnswers(unittest.TestCase):
    def test_random_profiles(self):
        rnd = random.Random(7)
        cases = [json.loads((ROOT / "examples/sample_foreign_rsu.json").read_text())] + [random_profile(rnd) for _ in range(1500)]
        out = subprocess.run(["node", "-e", NODE], input=json.dumps(cases), capture_output=True, text=True, cwd=ROOT, check=True)
        for i, (case, js) in enumerate(zip(cases, json.loads(out.stdout), strict=True)):
            py = pick(run(case))
            for key in py:
                self.same(py[key], js[key], f"case {i}: {key}")

    def test_same_fields(self):
        out = subprocess.run(["node", "-e", "console.log(JSON.stringify(require('./app/engine.js').KEYS))"],
                             capture_output=True, text=True, cwd=ROOT, check=True)
        self.assertEqual({k: v.split() for k, v in json.loads(out.stdout).items()}, {k: v.split() for k, v in KEYS.items()})

    def same(self, a, b, where):
        if isinstance(a, dict):
            self.assertEqual(sorted(a), sorted(b), where)
            for k in a:
                self.same(a[k], b[k], where)
        elif isinstance(a, list):
            self.assertEqual(len(a), len(b), where)
            for x, y in zip(a, b, strict=True):
                self.same(x, y, where)
        elif isinstance(a, float) or isinstance(b, float):
            self.assertAlmostEqual(a, b, 2, where)
        else:
            self.assertEqual(a, b, where)


if __name__ == "__main__":
    unittest.main()
