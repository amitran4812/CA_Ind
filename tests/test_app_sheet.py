"""Checks how the app reads an investment sheet. Needs Node. Figures are made up."""
import json
import shutil
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SCRIPT = """
const fs = require('fs');
const code = ['engine', 'questions', 'sheet', 'portal'].map(f => fs.readFileSync(`app/${f}.js`, 'utf8')).join('\\n');
const [Tax, Portal, Sheet] = new Function('module', code + ';return [Tax, Portal, Sheet]')({});
const rules = JSON.parse(fs.readFileSync('tax_engine/rules/2026-27.json'));
const read = (rows, o = {}, name = 'Sheet1') => Sheet.items({ tabs: [Sheet.tab(name, rows)], ...o });
const list = [['My investments', '', ''], [], ['Investment Name', 'Type', 'Purchase Date', 'Qty', 'Invested Amount', 'Current Value', 'Sale Date', 'Sale Amount'],
  ['ABC Ltd', 'Stock', 45000, 10, '1,00,000', 150000, '', ''], ['Flexi Cap Fund', 'Mutual Fund', '05/04/2024', '', '₹50,000', '', '', ''],
  ['XYZ Ltd', 'Stock', '10-Jan-2024', 5, 20000, '', '15/06/2026', 30000], ['Mystery', '', '', '', 7000, '', '', ''], ['Total', '', '', '', 177000, '', '', '']];
const a = read(list), trades = [['Symbol', 'Trade Date', 'Trade Type', 'Quantity', 'Price'],
  ['ABC', '2023-05-01', 'buy', 10, 100], ['ABC', '2026-02-01', 'buy', 10, 200], ['ABC', '2026-06-01', 'sell', 15, 300], ['DEF', '2026-06-01', 'sell', 2, 50]];
const b = read(trades, {}, 'Equity');
const p = {}, first = Sheet.merge(p, structuredClone(a)), again = Sheet.merge(p, structuredClone(a));
const dated = structuredClone(p); dated.holdings.find(h => h.name === 'Mystery').buy_date = '2024-03-03'; const completed = Sheet.merge(dated, structuredClone(read(list)));
list[3][6] = '2026-10-01'; list[3][7] = 160000; const update = Sheet.merge(p, structuredClone(read(list)));
const q = {}; Sheet.merge(q, structuredClone(read(trades.slice(0, 3), {}, 'Equity')));
Portal.apply(q, 'sell', { what: 'u0', date: '2026-06-01', units: 15, amount: 4500, expenses: 10 });
const afterApp = structuredClone(q), reupload = Sheet.merge(q, structuredClone(read(trades.slice(0, 3), {}, 'Equity')));
let tooMany = ''; try { Portal.apply(q, 'sell', { what: 'u0', date: '2026-06-02', units: 6, amount: 1 }); } catch (e) { tooMany = e.message; }
const usd = [['Stock name', 'Buy date', 'Cost (USD)'], ['Foo Inc', '2025-01-02', 100]];
const back = {}, rows = Sheet.csv(p, k => ({ listed_equity: 'Stock', equity_mf: 'Mutual fund' })[k] || '').replace('\\ufeff', '').trim().split('\\r\\n').map(r => r.split(','));
const round = Sheet.merge(structuredClone(p), read(rows, { types: { mystery: 'gold' } }));
const ran = Tax.run({ as_of: '2026-12-30', person: { age: 30 }, salary: [], holdings: q.holdings, capital_gains: q.capital_gains }, rules);
console.log(JSON.stringify({ a, b, first, again, completed, update, p, afterApp, reupload, tooMany, gains: ran.facts.gains.length, round,
  usd: [read(usd).needRate, read(usd, { rate: 85 }).held], us: read([['Name', 'Date', 'Amount'], ['A', '04/25/2023', 1], ['B', '05/06/2023', 1]]).held.map(x => x.buy_date),
  zerodha: Sheet.tab('Equity', [['Instrument', 'Qty.', 'Avg. cost', 'LTP', 'Invested', 'Cur. val', 'P&L', 'Net chg.'], ['ABC', 1, 2, 3, 2, 3, 1, 5]]).map,
  groww: Sheet.tab('x', [['Scheme Name', 'AMC', 'Category', 'Sub-category', 'Folio No.', 'Source', 'Units', 'Invested Value', 'Current Value', 'Returns', 'XIRR'], ['A', 'B', 'Equity', '', 1, '', 1, 1, 1, 1, 1]]).map,
  casual: Sheet.tab('x', [['Stock', 'Bought on', 'Buy price', 'Shares', 'Sold on', 'Sell price', 'Profit'], ['A', 1, 1, 1, 1, 1, 1]]).map,
  fd: read([['Bank', 'Deposit date', 'Principal', 'Interest rate', 'Maturity date', 'Maturity amount'], ['SBI', '2026-01-01', 100000, 0.07, '2027-01-01', 107000]], {}, 'Fixed deposits').fds,
  guess: [['Nifty BeES ETF', ''], ['HDFC Liquid Fund', ''], ['Sovereign Gold Bond 2028', ''], ['PPF', ''], ['Bitcoin', 'Crypto'], ['Gold Finance', 'Stock'], ['XYZ NCD', 'Bond'], ['Nasdaq 100 Fund', 'Mutual Fund'], ['Abc', '', 'Stocks and funds']].map(x => Sheet.guess(...x)) }));
"""


@unittest.skipUnless(shutil.which("node"), "Node is not installed")
class SheetTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        out = subprocess.run(["node", "-e", SCRIPT], cwd=ROOT, capture_output=True, text=True)
        assert out.returncode == 0, out.stderr
        cls.r = json.loads(out.stdout)

    def test_one_row_per_investment(self):
        a = self.r["a"]
        self.assertEqual([h["name"] for h in a["held"]], ["ABC Ltd", "Flexi Cap Fund", "Mystery"])
        self.assertEqual(a["held"][0], {"name": "ABC Ltd", "asset": "listed_equity", "buy_date": "2023-03-15", "units": 10, "invested": 100000, "current_value": 150000})
        self.assertEqual(a["held"][1]["buy_date"], "2024-04-05")
        self.assertEqual(a["held"][1]["asset"], "equity_mf")
        self.assertEqual(a["sold"], [{"name": "XYZ Ltd", "asset": "listed_equity", "buy_date": "2024-01-10", "sell_date": "2026-06-15", "units": 5, "cost": 20000, "sale_value": 30000}])
        self.assertEqual([n["name"] for n in a["names"] if not n["asset"]], ["Mystery"])

    def test_buy_and_sell_rows_match_oldest_first(self):
        b = self.r["b"]
        self.assertEqual([(s.get("buy_date"), s["units"], s.get("cost"), s["sale_value"]) for s in b["sold"]],
                         [("2023-05-01", 10, 1000, 3000), ("2026-02-01", 5, 1000, 1500), (None, 2, None, 100)])
        self.assertEqual([(h["units"], h["invested"]) for h in b["held"]], [(5, 1000)])

    def test_uploading_again(self):
        r = self.r
        self.assertEqual((r["first"]["held"], r["first"]["sold"]), (3, 1))
        self.assertEqual((r["again"]["held"], r["again"]["sold"], r["again"]["same"]), (0, 0, 4))
        self.assertEqual((r["completed"]["held"], r["completed"]["same"]), (0, 4))
        self.assertEqual((r["update"]["held"], r["update"]["sold"]), (0, 1))
        self.assertEqual([h["name"] for h in r["p"]["holdings"]], ["Flexi Cap Fund", "Mystery"])
        self.assertEqual((r["reupload"]["held"], r["reupload"]["sold"]), (0, 0))
        self.assertEqual((r["round"]["held"], r["round"]["sold"]), (0, 0))

    def test_selling_units_in_the_app(self):
        g = self.r["afterApp"]["capital_gains"]
        self.assertEqual([(x["cost"], x["sale_value"], x["units"]) for x in g], [(1000, 3000, 10), (1000, 1500, 5)])
        self.assertAlmostEqual(sum(x["expenses"] for x in g), 10)
        self.assertEqual(self.r["afterApp"]["holdings"][0]["units"], 5)
        self.assertIn("only 5 units", self.r["tooMany"])
        self.assertEqual(self.r["gains"], 2)

    def test_dates_currency_and_layouts(self):
        r = self.r
        self.assertEqual(r["us"], ["2023-04-25", "2023-05-06"])
        self.assertTrue(r["usd"][0])
        self.assertEqual((r["usd"][1][0]["invested"], r["usd"][1][0]["asset"]), (8500, "foreign_share"))
        self.assertEqual(r["zerodha"], ["name", "units", "buy_price", "now_price", "cost", "value", "", ""])
        self.assertEqual(r["groww"], ["name", "", "type", "", "", "", "units", "cost", "value", "", ""])
        self.assertEqual(r["casual"], ["name", "buy_date", "buy_price", "units", "sell_date", "sell_price", ""])
        self.assertEqual(r["fd"], [{"bank": "SBI", "principal": 100000, "rate": 7, "start": "2026-01-01", "maturity": "2027-01-01", "compounding": "quarterly"}])
        self.assertEqual(r["guess"], ["equity_mf", "debt_mf", "sgb", "skip", "skip", "listed_equity", "", "", ""])


if __name__ == "__main__":
    unittest.main()
