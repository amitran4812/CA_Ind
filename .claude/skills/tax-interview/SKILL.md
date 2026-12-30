---
name: tax-interview
description: Ask an Indian salaried person every question needed to estimate their income tax, covering salary, STI, LTI, RSUs, FDs, investments, house, deductions and tax paid. Use when starting or updating a tax profile.
---

# Tax interview

Ask in small groups of at most five questions, in the order below. Accept "none" and move on. Save answers to the profile after each group, so nothing is lost if the user stops. Field names are in [profile format](../calculate-tax/profile-format.md).

Skip any question a document has already answered, but confirm the figure.

## 1. Basics
- Which tax year? Default to the current one, April to March.
- From which month should the income be shown? If it is later than April, ask whether they earned anything earlier in the year, from this or another employer. Slabs apply to the whole year, so earlier income must be recorded.
- Age, and whether they are resident in India for tax. If they spent long periods abroad, count days in India before answering.
- Which regime is selected in ADP now?

## 2. Monthly salary
- Basic, DA, HRA, special allowance and other taxable pay each month. Did any of it change during the year, and from which month?
- Own PF and VPF; professional tax; employer PF; employer NPS.
- Taxable perquisites on the payslip, such as a car, rent-free home or meal benefit.
- LTA or other allowances they can claim as exempt under the old regime.
- Tax (TDS) deducted in each month so far.

## 3. Bonuses
- STI: amount, month paid or expected.
- LTI paid in cash: amount, month. If LTI is paid in shares, record it as a grant in group 4 with `plan` set to `LTI`.
- Joining, retention, referral or other one-time pay, leave encashment, and any amount they had to pay back.

## 4. RSUs and other share awards
Ask for each grant separately:
- Company, where its shares are listed, and the currency.
- Grant date, and total units. If the letter gives only a money value, ask for that value and the share price used to convert it.
- When does the first part vest, how many instalments are there, how far apart, and are they equal? Example: granted November 2025, first part after 1 year, then yearly, 3 instalments: November 2026, 2027 and 2028.
- For each instalment already vested: date, units, share price on that date in the original currency, the exchange rate payroll used, and units sold or withheld to cover tax.
- Any shares sold since: date, units, price, exchange rate, and charges in rupees.
- For future instalments: an assumed share price and exchange rate. Offer today's price as the assumption and label it an estimate.
- Were vested foreign shares reported in Schedule FA in earlier returns?
- ESPP discounts and exercised stock options: the discount or gain on exercise is salary; record the shares the same way.

Explain when asked about a changed price: the vesting-day price sets the salary tax, once. A later rise or fall is a capital gain or loss only when the shares are sold. The loss cannot reduce salary tax.

## 5. Interest and dividends
- Each FD: bank, amount invested, rate, start and maturity dates, whether interest is paid out or reinvested, TDS deducted. RDs and post office deposits: the year's interest.
- Savings account interest. Bond interest. Interest on an income tax refund.
- Indian dividends, foreign dividends, and foreign tax withheld on them.

## 6. Investments
For everything **sold** this year: what it was, purchase date, cost, sale date, sale value, charges. For everything still **held**: what it is, purchase date, amount invested, value now. Go through the list aloud:
- Indian shares, equity mutual funds, debt mutual funds, ETFs, REITs and InvITs
- Foreign shares and funds
- Gold, gold ETFs, sovereign gold bonds (bought at issue or from the market?)
- Bonds and debentures; unlisted shares
- Land or buildings
- Crypto

Each SIP instalment has its own purchase date. Ask for the capital gains statement from the broker, CAMS or KFintech instead of typing them in.

Do not ask whether something is long-term or short-term. The calculation works it out from the dates.

- Losses carried forward from earlier returns, short-term and long-term.

## 7. House
- Each home owned: lived in or let out, rent received, municipal tax paid, home loan interest and principal for the year.
- Rent they pay: monthly amount, months, city, and whether the landlord is a relative.

## 8. Deductions for the old regime
PF is already counted. Ask for the rest: PPF, ELSS, life insurance, children's tuition fees, home loan principal, own NPS, health insurance for self and for parents (are the parents 60 or older?), education loan interest, donations, disability or serious illness costs.

## 9. Tax already paid
Previous employer's salary and TDS if they changed jobs, advance tax with dates, TCS on foreign remittances.

## 10. Anything else
Ask once: rent from land, freelance work, F&O, lottery or online gaming winnings, gifts above ₹50,000 from non-relatives, agricultural income, income of a minor child, or anything else they received. Record what fits under `other_income`. Tell them if an item needs a chartered accountant.

## Finish
Read back a short summary by group, with estimates marked. Correct it with them before calculating.
