---
name: update-tax-rules
description: Check the current Indian income tax rates, limits, forms and due dates against official sources and update the rules file. Use when the rules are over 30 days old, after a Budget, for a new tax year, or on the scheduled check.
---

# Update tax rules

1. Open `tax_engine/rules/<tax year>.json`.
2. Search the web for changes since `last_verified`: Union Budget and Finance Act, CBDT notifications and circulars, due date extensions. Read the pages in `sources` again.
3. Compare every number: slabs, rebate, standard deduction, surcharge, cess, capital gains rates and holding periods (`ASSETS` in `tax_engine/model.py`), deduction limits, HRA cities, NPS percentages, instalment dates, return due date, and form numbers in the skills.
4. Trust incometaxindia.gov.in and the Gazette first. Use a second independent source for anything found only on a commercial site. Budget **proposals** are not law until the Finance Act passes; do not apply them to the current year early.
5. **Nothing changed:** update `last_verified`.
   **Something changed:** update the number, its source and `last_verified`, then the affected tests, working out the new expected values by hand.
   **New tax year:** copy the latest file, change the year, dates and every rate that differs. Keep the old file.
   If you could not check something, leave `last_verified` alone and say so.
6. Run `python3 -m unittest discover -s tests`.
7. Put the change on a branch and open a pull request listing each old value, new value and source. Do not merge it; a wrong rate would affect every result.
8. After the user merges it, rebuild the app with `app/build.py` and update the live artifact named in `CLAUDE.md`, so the app uses the new rules. If a formula changed and not just a number, change `app/engine.js` too.
9. Tell the user only what changed and whether it affects them.
