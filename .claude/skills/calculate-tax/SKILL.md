---
name: calculate-tax
description: Calculate Indian income tax under the new and old regimes from a saved tax profile, including long-term or short-term classification, RSU vesting and sales in dollars, FD interest and advance tax. Use after the interview, or when any figure changes.
---

# Calculate tax

1. Write the profile as JSON in the private data folder, following [profile-format.md](profile-format.md). Set `as_of` to today's date.
2. From the repository root run:

   ```
   python3 -m tax_engine <data folder>/profile-2026-27.json -o <data folder>/report-2026-27.md
   ```

3. If it stops with "Profile problem", correct that field. Do not work around it by deleting income.
4. Read "Check these first" in the report. Resolve each point with the user, then run again.
5. Compare the payroll tax with the projection on their ADP tax sheet. If they differ by more than about 2%, find out why before giving the result. The usual causes are the RSU exchange rate, a bonus ADP does not know about yet, and undeclared investments.

## Exchange rates

- **Vesting:** use the rupee value or rate on the payslip or Form 130. That is the figure the company reports to the tax department, and it becomes the cost of the shares.
- **Sale and foreign dividends:** use the State Bank of India telegraphic transfer buying rate on the last day of the month before the sale or dividend (Rule 206, Income-tax Rules 2026). Look it up and tell the user the rate and its source.
- The engine converts cost at the vesting rate and sale value at the sale rate. Some advisers convert the dollar gain at the sale rate instead. Mention this if the rupee moved a lot and the gain is large.

## Limits

The engine does not cover: business accounts, F&O, non-resident rules in detail, agricultural income, clubbing of a child's or spouse's income, exact interest for late advance tax, relief for salary arrears (Form 39), or calculation of property reinvestment exemptions. Say so when one applies.
