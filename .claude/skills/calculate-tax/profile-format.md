# Profile format

One JSON file per person per tax year. A complete example with made-up figures is in `examples/sample_foreign_rsu.json`. Dates are `YYYY-MM-DD`, months `YYYY-MM`, amounts in rupees unless stated. Leave out anything that does not apply. Unknown field names are rejected.

| Field | Contents |
|---|---|
| `tax_year` | For example `"2026-27"` |
| `as_of` | Today's date. Required |
| `from_month` | First month to show in the income table. Yearly tax always counts the whole year |
| `no_income_before_from_month` | `true` only if the user confirmed there was no earlier income this year |
| `person` | `age` (reached during the tax year, required), `resident`, `government_employee` |
| `adp_regime` | `new` or `old`, as selected in ADP now |
| `salary` | List, one row per period with the same pay: `from`, `to`, then **monthly** `basic`, `da`, `hra`, `special_allowance`, `other_taxable`, `employee_pf`, `vpf`, `professional_tax`, `employer_pf`, `employer_nps`, `taxable_perquisites`, `exempt_old_regime` |
| `salary_tds` | List: `month`, `amount` |
| `one_time` | List: `type` (`STI`, `LTI`, `JOINING_BONUS`...), `date`, `amount`, `note` |
| `rsu_grants` | See below |
| `previous_employer` | `gross_salary` (before standard deduction), `exempt_old_regime`, `professional_tax`, `employee_pf`, `employer_nps`, `tds` |
| `other_income` | List: `type`, `amount`, `date`, `tds`, `note`. Types: `fd_interest`, `savings_interest`, `bond_interest`, `pf_interest_taxable`, `dividend`, `foreign_dividend`, `crypto_gain`, `winnings`, `business`, `other`. Crypto losses cannot be set off, so add up only the profitable sales |
| `fixed_deposits` | List: `bank`, `principal`, `rate` (7 means 7%), `start`, `maturity`, `compounding` (`quarterly` or `payout`), `tds` |
| `house_properties` | List: `name`, `type` (`self_occupied` or `let_out`), yearly `rent`, `municipal_tax`, `interest` |
| `rent` | Rent paid, list: `from`, `to`, `monthly`, `city` |
| `capital_gains` | Sales, list: `name`, `asset`, `buy_date`, `sell_date`, `units` (optional), `cost`, `sale_value`, `expenses`, `stt_paid`, `fmv_31jan2018` (total value, for equity bought by then), `indexed_cost` (property bought before 23 July 2024), `exemption` |
| `holdings` | Still held, list: `name`, `asset`, `buy_date`, `units` (optional), `invested`, `current_value`. One entry per purchase. Shares and fund units are sold oldest first |
| `losses_brought_forward` | `short_term`, `long_term`, `house_property` |
| `deductions` | `s123_80c` (excluding PF from salary), `nps_own_80ccd1b`, `health_self_80d`, `health_parents_80d`, `parents_senior`, `education_loan_80e`, `donations_80g_eligible`, `disability_80u_80dd`, `disease_80ddb`, `other_old_regime` |
| `taxes_paid` | List: `date`, `type` (`advance`, `tcs`, `self_assessment`), `amount` |
| `foreign_tax` | `income` (foreign income in rupees), `tax` (foreign tax paid on it, in rupees) |

## Asset types

| `asset` | Long-term after |
|---|---|
| `listed_equity`, `equity_mf`, `reit_invit`, `gold_etf`, `listed_bond`, `sgb` | More than 12 months |
| `foreign_share`, `foreign_fund`, `unlisted_share`, `property`, `gold` | More than 24 months |
| `debt_mf` | More than 24 months if bought before 1 April 2023, otherwise never |
| `unlisted_bond`, `market_linked_debenture` | Never |
| `sgb_original_redeemed` | Exempt: bought at issue and held to maturity |

## Share awards

```json
{
  "name": "2025 RSU", "plan": "RSU", "company": "Example Inc", "currency": "USD",
  "grant_date": "2025-11-15", "units": 300,
  "schedule": {"first_vest_after_months": 12, "installments": 3, "every_months": 12},
  "actuals": [{"installment": 1, "date": "2026-11-15", "price": 50, "fx": 90, "sold_to_cover_units": 31}],
  "expected_price": 40, "expected_fx": 90,
  "sales": [{"date": "2026-12-10", "units": 20, "price": 40, "fx": 90}]
}
```

- `price` is in the grant's currency. `fx` is rupees for one unit of it. For an INR grant leave `fx` out.
- Unequal instalments: add `"percentages": [50, 30, 20]` to `schedule`.
- Irregular dates: use `"installment_dates": [{"date": "...", "units": 50}]` instead of `schedule`.
- Grant given as money: use `grant_value` and `grant_price` instead of `units`.
- `actuals` holds the real figures once an instalment vests. `expected_price` and `expected_fx` cover the rest and are marked as estimates.
- Sales use the oldest shares first unless `installment` is given.
- An Indian employer that is not listed: add `"asset": "unlisted_share"`.
