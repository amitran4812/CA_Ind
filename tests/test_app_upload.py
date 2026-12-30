"""Checks how the app combines uploaded payslips and yearly documents. Needs Node. Figures are made up."""
import json
import shutil
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SCRIPT = """
const fs = require('fs');
const code = ['engine', 'questions', 'upload'].map(f => fs.readFileSync(`app/${f}.js`, 'utf8')).join('\\n');
const [Tax, Slips] = new Function('module', code + ';return [Tax, Slips]')({});
const rules = JSON.parse(fs.readFileSync('tax_engine/rules/2026-27.json')), today = '2026-12-30';
const slip = (month, x) => ({ kind: 'payslip', month, payslip: { pay: { basic: '1,00,000', hra: 50000, special_allowance: 50000 }, gross_earnings: 200000, tds: 20000, ...x } });
const run = (docs, profile = {}) => {
  const S = { profile }, says = [], calc = () => Tax.run({ ...S.profile, as_of: today, person: { age: 30 } }, rules);
  for (const d of docs) says.push(...Slips.add(S, Slips.read(d), { today, vests: calc().facts.vests }).says);
  const r = calc();
  return { gross: r.both.new.gross_salary, tds: r.credits['Salary TDS so far'], est: Object.keys(S.auto.est), says, profile: S.profile, prior: S.auto.prior };
};
const sti = { one_time: [{ type: 'STI', amount: 300000 }], gross_earnings: 500000 };
const grant = { currency: 'USD', grant_date: '2025-11-15', units: 100, schedule: { installments: 1 }, expected_price: 50, expected_fx: 90 };
console.log(JSON.stringify({
  one: run([slip('2026-11', { ytd_tds: 200000 })]),
  twice: run([slip('2026-09', sti), slip('2026-09', sti)], { one_time: [{ type: 'STI', date: '2026-09-15', amount: 300000 }] }),
  order: ['2026-04', '2026-09', '2026-06'].map((_, i, a) => run([...a.slice(i), ...a.slice(0, i)].map(m => slip(m, m === '2026-04' ? { pay: { basic: 100000 }, gross_earnings: 100000 } : {}))).gross),
  shares: run([slip('2026-11', { rsu_value: 450000, gross_earnings: 650000 })], { rsu_grants: [grant] }),
  sharesOnly: run([slip('2026-11', { rsu_value: 450000, gross_earnings: 650000 })]),
  mismatch: run([slip('2026-11', { gross_earnings: 250000 })]),
  lastYear: run([slip('2026-03')]),
  sheet: run([{ kind: 'tax_sheet', tax_year: '2026-27', yearly: { gross_salary: 3000000, tds: 300000, as_of_month: '2026-11' } }, slip('2026-11')]),
  itr: run([{ kind: 'itr', tax_year: '2025-26', yearly: { gross_salary: 2500000, total_tax: '3,10,000' } }]),
}));
"""


@unittest.skipUnless(shutil.which("node"), "Node is not installed")
class UploadTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        out = subprocess.run(["node", "-e", SCRIPT], cwd=ROOT, capture_output=True, text=True, check=True).stdout
        cls.r = json.loads(out)

    def test_one_payslip_fills_the_year_and_uses_the_year_to_date_tax(self):
        r = self.r["one"]
        self.assertEqual(r["gross"], 2400000)
        self.assertEqual(len(r["est"]), 11)
        self.assertAlmostEqual(r["tds"], 200000, delta=5)

    def test_nothing_is_counted_twice(self):
        self.assertEqual(self.r["twice"]["gross"], 2700000)
        self.assertEqual(self.r["shares"]["gross"], self.r["sharesOnly"]["gross"])
        self.assertEqual(self.r["sharesOnly"]["gross"], 2850000)

    def test_upload_order_does_not_matter(self):
        self.assertEqual(self.r["order"], [2200000] * 3)

    def test_payslip_that_does_not_add_up_is_flagged(self):
        self.assertIn("add up to", self.r["mismatch"]["says"][0])

    def test_other_years_are_kept_out(self):
        self.assertEqual(self.r["lastYear"]["gross"], 0)
        self.assertEqual(self.r["itr"]["gross"], 0)
        self.assertEqual(self.r["itr"]["prior"]["total_tax"], 310000)

    def test_payslips_replace_the_yearly_sheet(self):
        self.assertEqual(self.r["sheet"]["gross"], 2400000)
        self.assertAlmostEqual(self.r["sheet"]["tds"], 300000, delta=5)


if __name__ == "__main__":
    unittest.main()
