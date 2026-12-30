"""Checks the app's quick entries and month-end tax. Needs Node. Figures are made up."""
import json
import shutil
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SCRIPT = """
const fs = require('fs');
const code = ['engine', 'questions', 'sheet', 'portal'].map(f => fs.readFileSync(`app/${f}.js`, 'utf8')).join('\\n');
const [Tax, Portal] = new Function('module', code + ';return [Tax, Portal]')({});
const rules = JSON.parse(fs.readFileSync('tax_engine/rules/2026-27.json')), today = '2026-12-30';
const full = p => ({ as_of: today, person: { age: 30 }, ...p });
const add = (p, kind, v) => { try { Portal.apply(p, kind, v); return ''; } catch (e) { return e.message; } };
const buy = { what: 'listed_equity', name: 'ABC', amount: 100000, date: '2024-01-10' };
const a = {}, b = {}; add(a, 'invest', buy); add(b, 'invest', buy);
add(a, 'sell', { what: 'h0', date: '2026-08-01', amount: 150000, part: 'all' });
add(b, 'sell', { what: 'h0', date: '2026-08-01', amount: 60000, part: 'some', cost: 40000 });
const year = { salary: [{ from: '2026-04', to: '2027-03', basic: 300000 }], one_time: [{ type: 'STI', date: '2026-09-10', amount: 400000 }],
  other_income: [{ type: 'dividend', date: '2026-12-05', amount: 10000 }], capital_gains: [{ asset: 'listed_equity', buy_date: '2026-05-01', sell_date: '2026-11-02', cost: 100000, sale_value: 200000 }],
  fixed_deposits: [{ principal: 500000, rate: 7, start: '2026-05-01', maturity: '2028-05-01' }], salary_tds: [{ month: '2026-04', amount: 50000 }, { month: '2026-10', amount: 50000 }],
  taxes_paid: [{ type: 'advance', date: '2026-12-14', amount: 9000 }] };
const list = Portal.months(full(year), rules, 'new'), whole = Tax.run(full(year), rules);
console.log(JSON.stringify({ a, b, events: Portal.events(b, null, rules, today).map(e => [e.kind, e.tag || '', e.amount]),
  late: add({}, 'sell', { what: 'new', asset: 'gold', buy: '2020-01-01', cost: 1, date: '2027-05-01', amount: 2 }), missing: add({}, 'invest', { what: 'fd', amount: 5 }),
  early: add({}, 'sell', { what: 'new', asset: 'gold', buy: '2026-09-01', cost: 1, date: '2026-05-01', amount: 2 }),
  tax: list.map(x => x.tax), added: list.reduce((s, x) => s + x.added, 0), paid: list.map(x => x.paid), gains: list.map(x => x.gains), whole: whole.both.new.payable }));
"""


@unittest.skipUnless(shutil.which("node"), "Node is not installed")
class PortalTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.r = json.loads(subprocess.run(["node", "-e", SCRIPT], cwd=ROOT, capture_output=True, text=True, check=True).stdout)

    def test_selling_moves_the_investment(self):
        self.assertNotIn("holdings", self.r["a"])
        self.assertEqual(self.r["a"]["capital_gains"][0]["cost"], 100000)
        self.assertEqual(self.r["b"]["holdings"][0]["invested"], 60000)
        self.assertEqual(self.r["b"]["capital_gains"][0]["cost"], 40000)
        self.assertEqual(self.r["events"], [["Sold", "Long-term gain", 60000], ["Invested", "", 60000]])

    def test_wrong_entries_are_refused(self):
        self.assertIn("April 2026 to March 2027", self.r["late"])
        self.assertTrue(self.r["missing"].startswith("Add:"))
        self.assertIn("before you bought", self.r["early"])

    def test_month_end_tax_grows_to_the_full_year(self):
        r = self.r
        self.assertEqual(r["tax"], sorted(r["tax"]))
        self.assertEqual(r["tax"][0], 0)
        self.assertEqual(r["tax"][-1], r["whole"])
        self.assertAlmostEqual(r["added"], r["whole"])
        self.assertEqual([r["paid"][i] for i in (0, 5, 6, 8)], [50000, 50000, 100000, 109000])
        self.assertEqual(r["gains"][7], 100000)


if __name__ == "__main__":
    unittest.main()
