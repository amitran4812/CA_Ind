---
name: adp-declaration
description: Explain what to enter in each section of the ADP India tax declaration and present the yearly tax result and next payments. Use after the tax has been calculated, or when someone asks what to fill in ADP.
---

# ADP declaration and result

Start from the report made by `calculate-tax`. Give the user, in this order:

1. Which regime is cheaper, by how much, and the total tax for the year.
2. The "What to enter in ADP" table.
3. What payroll will still deduct, and any advance tax to pay with dates.
4. Anything unresolved or estimated.

Attach or link the full report for the rest.

## Matching the ADP screen

ADP India screens are set up by each employer, so section names vary. This project has no official copy of the screen. Ask for a screenshot or list of the sections shown, then match them:

| What it is | Often labelled | Form |
|---|---|---|
| Regime choice | Tax regime, Old/New scheme | Declaration to employer |
| Rent paid | HRA, Rent details | Form 124 (old 12BB) |
| PF, PPF, ELSS, insurance | Section 80C or 123, Chapter VI-A or VIII | Form 124 |
| Health insurance | Section 80D or 126 | Form 124 |
| Home loan interest | Section 24, Housing loan, House property | Forms 122 and 124 |
| Earlier job this year | Previous employment, Form 12B | Form 122 |
| Interest and dividends | Other income | Form 122 |

Save the labels the user confirms as `adp-labels.md` in their private data folder and reuse them.

## Points to tell the user when they apply

- Do not re-enter salary, bonus or RSU amounts that payroll already has.
- Under the new regime most investment sections have no effect. Do not suggest entering them to save tax.
- Declaring other income in ADP is optional. It raises the monthly deduction and can avoid interest for late advance tax.
- Declared amounts need proof when the employer opens the proof window, usually January to February. If it is missed, deductions can still be claimed in the return.
- Rent without HRA (s.134, old 80GG): there is usually no ADP field. It is claimed in the return with Form 31 (old 10BA), and not by anyone who got HRA this year or whose family owns a home where they live or work.
- HRA: the landlord's PAN is generally needed when rent is above ₹1 lakh a year, and the relationship with the landlord must be disclosed.
- Without business income, they can choose the other regime when filing on time, whatever ADP used.
- Holding foreign shares means filing ITR-2 or ITR-3 with Schedule FA, even with no sale.
