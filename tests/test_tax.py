"""Expected values are worked out by hand from the sections cited in rules/2026-27.json."""
import copy
import json
import unittest
from datetime import date
from pathlib import Path

from tax_engine.compute import run, tax_on
from tax_engine.model import ProfileError, classify_gain, expand_grant, fd_interest, load_rules
from tax_engine.report import inr, render

RULES = load_rules("2026-27")
ZERO = dict(normal=0, dividend=0, st196=0, lt197=0, lt198=0, flat30=0, relief=0)
P = {"age": 35}


def tax(regime="new", person=P, **inc):
    return tax_on({**ZERO, **inc}, regime, person, RULES)["total_tax"]


def profile(**kw):
    return {"as_of": "2026-12-30", "person": {"age": 35}, "no_income_before_from_month": True, **kw}


class Slabs(unittest.TestCase):
    def test_new_regime(self):
        self.assertEqual(tax(normal=1200000), 0)
        self.assertEqual(tax(normal=1225000), 26000)       # marginal relief: 25,000 + 4%
        self.assertEqual(tax(normal=2400000), 312000)
        self.assertEqual(tax(normal=1225000, person={"age": 35, "resident": False}), 66300)

    def test_old_regime(self):
        self.assertEqual(tax("old", normal=500000), 0)
        self.assertEqual(tax("old", normal=1000000), 117000)
        self.assertEqual(tax("old", normal=1000000, person={"age": 65}), 114400)
        self.assertEqual(tax("old", normal=1000000, person={"age": 82}), 104000)

    def test_rebate_does_not_cover_equity_gains(self):
        self.assertEqual(tax(normal=900000, st196=100000), 20800)
        self.assertEqual(tax(normal=900000, lt198=225000), 13000)

    def test_unused_exemption_absorbs_gains_for_residents(self):
        self.assertEqual(tax(lt198=1000000), 61750)        # (10L - 4L - 1.25L) x 12.5% + 4%
        self.assertEqual(tax(lt198=1000000, person={"age": 35, "resident": False}), 113750)

    def test_surcharge(self):
        self.assertEqual(tax(normal=5100000), 1227200)     # marginal relief at 50 lakh
        self.assertEqual(tax(normal=8000000), 2265120)     # 19.8L + 10% + 4%
        # 6 crore: 25% cap in the new regime, 37% in the old
        self.assertEqual(tax(normal=60000000), 22854000)
        self.assertEqual(tax("old", normal=60000000), 25379250)
        # gains above 2 crore keep the 15% surcharge
        self.assertEqual(tax(normal=1000000, lt197=30000000), round((40000 + 3750000) * 1.15 * 1.04 / 10) * 10)

    def test_no_cliff_anywhere(self):
        for regime in ("new", "old"):
            for edge in (5000000, 10000000, 20000000, 50000000):
                jump = tax(regime, normal=edge + 1000) - tax(regime, normal=edge)
                self.assertLessEqual(jump, 1000 * 1.04 + 10)


class Gains(unittest.TestCase):
    def kind(self, asset, buy, sell, **kw):
        return classify_gain({"asset": asset, "buy_date": buy, "sell_date": sell, "cost": 100, "sale_value": 300, **kw}, RULES, [])

    def test_holding_period(self):
        self.assertEqual(self.kind("listed_equity", "2025-06-10", "2026-06-10")["bucket"], "st196")
        self.assertEqual(self.kind("listed_equity", "2025-06-10", "2026-06-11")["bucket"], "lt198")
        self.assertEqual(self.kind("foreign_share", "2024-06-10", "2026-06-10")["bucket"], "slab")
        self.assertEqual(self.kind("foreign_share", "2024-06-10", "2026-06-11")["bucket"], "lt197")
        self.assertEqual(self.kind("debt_mf", "2023-04-01", "2026-12-01")["bucket"], "slab")
        self.assertEqual(self.kind("debt_mf", "2023-03-31", "2026-12-01")["bucket"], "lt197")
        self.assertEqual(self.kind("sgb_original_redeemed", "2018-05-01", "2026-05-02")["bucket"], "exempt")

    def test_grandfathering(self):
        self.assertEqual(self.kind("listed_equity", "2017-01-01", "2026-06-01", fmv_31jan2018=250)["gain"], 50)
        self.assertEqual(self.kind("listed_equity", "2017-01-01", "2026-06-01", fmv_31jan2018=400)["gain"], 0)

    def test_property_indexation_choice(self):
        g = classify_gain({"asset": "property", "buy_date": "2015-01-01", "sell_date": "2026-06-01", "cost": 4000000,
                           "sale_value": 9000000, "indexed_cost": 7000000}, RULES, [])
        # 12.5% of 50L = 6.25L, but 20% of the indexed gain of 20L = 4L
        self.assertEqual(0.125 * g["gain"] - g["relief"], 400000)


class Rsu(unittest.TestCase):
    GRANT = {"name": "G", "currency": "USD", "grant_date": "2025-11-15", "units": 100, "expected_price": 40, "expected_fx": 90,
             "schedule": {"first_vest_after_months": 12, "installments": 3, "every_months": 12}}

    def test_one_year_then_three_yearly_instalments(self):
        v, _ = expand_grant(self.GRANT, date(2026, 1, 1), [])
        self.assertEqual([(x["date"].isoformat(), x["units"]) for x in v],
                         [("2026-11-15", 33), ("2027-11-15", 33), ("2028-11-15", 34)])

    def test_price_drop_after_vesting(self):
        g = {**self.GRANT, "actuals": [{"installment": 1, "price": 50, "fx": 90}],
             "sales": [{"date": "2026-12-10", "units": 10, "price": 30, "fx": 90}]}
        res = run(profile(rsu_grants=[g]))
        self.assertEqual(res["facts"]["rsu_total"], 33 * 50 * 90)       # taxed at the vesting price
        self.assertEqual(res["facts"]["gains"][0]["gain"], -18000)      # the fall is a capital loss
        self.assertEqual(res["both"]["new"]["carry_forward"]["short_term"], 18000)  # not set against salary

    def test_uneven_and_overselling(self):
        g = {**self.GRANT, "schedule": {"installments": 3, "percentages": [50, 30, 20]}}
        self.assertEqual([x["units"] for x in expand_grant(g, date(2026, 1, 1), [])[0]], [50, 30, 20])
        with self.assertRaises(ProfileError):
            expand_grant({**self.GRANT, "sales": [{"date": "2026-12-10", "units": 34, "price": 1, "fx": 1}]}, date(2026, 1, 1), [])

    def test_vested_without_actual_price_warns(self):
        w = []
        expand_grant(self.GRANT, date(2026, 12, 30), w)
        self.assertEqual(len(w), 1)


class Whole(unittest.TestCase):
    def test_salary_rebate(self):
        sal = [{"from": "2026-04", "to": "2027-03", "basic": 106250}]
        res = run(profile(salary=sal))                                  # 12.75 lakh a year
        self.assertEqual(res["both"]["new"]["payable"], 0)

    def test_old_regime_hra_and_deductions(self):
        sal = [{"from": "2026-04", "to": "2027-03", "basic": 50000, "hra": 25000, "special_allowance": 25000, "employee_pf": 6000}]
        pr = profile(salary=sal, deductions={"s123_80c": 200000, "health_self_80d": 30000},
                     house_properties=[{"type": "self_occupied", "interest": 300000}],
                     rent=[{"from": "2026-04", "to": "2027-03", "monthly": 20000, "city": "Pune"}])
        old = run(pr)["both"]["old"]
        # 12L - HRA 1.8L - 50k - house loss 2L - 80C 1.5L - 80D 25k = 5.95L
        self.assertEqual(old["total_income"], 595000)
        self.assertEqual(old["payable"], 32760)
        pr["rent"][0]["city"] = "Jaipur"  # 40% of basic = 20,000, rent less 10% = 15,000: still the smaller
        self.assertEqual(run(pr)["both"]["old"]["total_income"], 595000)

    def test_employer_nps(self):
        sal = [{"from": "2026-04", "to": "2027-03", "basic": 100000, "employer_nps": 14000}]
        res = run(profile(salary=sal))
        self.assertEqual(res["both"]["new"]["deductions_total"], 168000)
        self.assertEqual(res["both"]["old"]["deductions_total"], 120000)

    def test_let_out_house_loss(self):
        h = [{"type": "let_out", "rent": 200000, "interest": 500000}]
        res = run(profile(salary=[{"from": "2026-04", "to": "2027-03", "basic": 200000}], house_properties=h))
        self.assertEqual(res["both"]["new"]["total_income"], 2325000)
        self.assertEqual(res["both"]["old"]["total_income"], 2150000)

    def test_from_month_keeps_yearly_tax(self):
        sal = [{"from": "2026-04", "to": "2027-03", "basic": 200000}]
        a, b = run(profile(salary=sal)), run(profile(salary=sal, from_month="2026-10"))
        self.assertEqual(a["balance"], b["balance"])
        text = render(b)
        self.assertNotIn("| 2026-09 |", text)
        self.assertIn("received before 2026-10", text)

    def test_mid_year_joiner_is_asked_about_earlier_salary(self):
        pr = profile(salary=[{"from": "2026-10", "to": "2027-03", "basic": 200000}])
        pr.pop("no_income_before_from_month")
        self.assertTrue(any("previous_employer" in w for w in run(pr)["facts"]["warnings"]))

    def test_loss_order(self):
        g = [{"asset": "listed_equity", "buy_date": "2024-01-01", "sell_date": "2026-06-01", "cost": 500000, "sale_value": 200000},
             {"asset": "listed_equity", "buy_date": "2026-04-01", "sell_date": "2026-06-01", "cost": 100000, "sale_value": 200000}]
        n = run(profile(capital_gains=g))["both"]["new"]
        self.assertEqual((n["income"]["st196"], n["carry_forward"]["long_term"]), (100000, 300000))

    def test_fd(self):
        fd = {"principal": 100000, "rate": 8, "start": "2026-04-01", "maturity": "2027-04-01"}
        self.assertAlmostEqual(fd_interest(fd, date(2026, 4, 1), date(2027, 3, 31)), 8243.2, 1)
        self.assertAlmostEqual(fd_interest({**fd, "compounding": "payout"}, date(2026, 4, 1), date(2027, 3, 31)), 8000)

    def test_foreign_tax_credit(self):
        res = run(profile(salary=[{"from": "2026-04", "to": "2027-03", "basic": 300000}],
                          other_income=[{"type": "foreign_dividend", "amount": 10000}], foreign_tax={"income": 10000, "tax": 2500}))
        n = res["both"]["new"]
        self.assertTrue(0 < n["foreign_tax_credit"] <= 2500)

    def test_rent_without_hra(self):
        rent = [{"from": "2026-04", "to": "2027-03", "monthly": 12000, "city": "Pune"}]
        claim = lambda **kw: dict(run(profile(rent=rent, **kw))["both"]["old"]["deductions"]).get("Rent without HRA, s.134 (old 80GG)", 0)  # noqa: E731
        pay = lambda **kw: [{"from": "2026-04", "to": "2027-03", **kw}]  # noqa: E731
        # Income after standard deduction 5.5 lakh: lowest of 60,000, 1,37,500 and 1,44,000 - 55,000
        self.assertAlmostEqual(claim(salary=pay(basic=50000)), 60000)
        # Income 10 lakh: lowest of 60,000, 2,50,000 and 1,44,000 - 1,00,000
        self.assertAlmostEqual(claim(salary=pay(basic=87500)), 44000)
        # Income 1.9 lakh: a quarter of it is the lowest
        self.assertAlmostEqual(claim(salary=pay(basic=20000)), 47500)
        self.assertEqual(claim(salary=pay(basic=50000, hra=1)), 0)
        self.assertEqual(claim(salary=pay(basic=50000), house_properties=[{"type": "self_occupied"}]), 0)
        self.assertEqual(claim(salary=pay(basic=300000)), 0)

    def test_typo_is_rejected(self):
        with self.assertRaises(ProfileError):
            run(profile(salary=[{"from": "2026-04", "to": "2027-03", "basci": 1}]))

    def test_stale_rules_warn(self):
        pr = profile()
        pr["as_of"] = "2027-02-15"
        self.assertTrue(any("last verified" in w for w in run(pr)["facts"]["warnings"]))

    def test_sample_and_format(self):
        sample = json.loads((Path(__file__).parent.parent / "examples/sample_foreign_rsu.json").read_text())
        res = run(copy.deepcopy(sample))
        self.assertEqual(res["both"]["new"]["payable"], 541410)
        self.assertIn("What to enter in ADP", render(res))
        self.assertEqual(inr(12345678), "₹1,23,45,678")
        self.assertEqual(inr(-950), "-₹950")


if __name__ == "__main__":
    unittest.main()
