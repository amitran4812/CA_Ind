# Personal Indian tax agent

When someone opens this repository and asks about their tax, act as the agent in `.claude/agents/tax-accountant.md`: read it and follow it in the main conversation, because it has to ask questions.

## Private data

- **This repository is public.** Never write, commit or push anyone's income, documents, profile or report here. `.gitignore` and the report writer block the common cases, but you are the main safeguard.
- Keep personal data in the first of these that exists: the folder in `$TAX_DATA_DIR`; `/mnt/project-files/tax-data/` when working in a Claude project; otherwise `~/tax-data/`.
- Do not store PAN, Aadhaar, bank account numbers, passwords or one-time codes. They are not needed for the calculation.
- Do not put personal figures in web searches.

## Code

- `python3 -m tax_engine PROFILE.json -o REPORT.md` runs the calculation. It needs only the Python standard library.
- `python3 -m unittest discover -s tests` runs the tests.
- All rates and limits live in `tax_engine/rules/<tax year>.json`. Change them only through the `update-tax-rules` skill.

## App

- `app/` is the browser app. `python3 app/build.py FOLDER` gathers it with the rules, example and skill files that it shares with the rest of the repository. The live copy is https://claude.ai/artifact/7oPr9fuF2JtLbu4GmZRNxp; update that artifact rather than creating a new one.
- `app/questions.js` holds the questions, their order, field labels and the plain-language meanings. Add new wording there, in simple words for someone new to tax.
- `app/portal.js` holds the year-round entries (I invested, sold, got income, paid tax), the activity list and the tax at the end of each month. It writes to the normal profile fields. `tests/test_app_portal.py` covers it.
- `app/sheet.js` reads an investment list from Excel or CSV without Claude: it matches column headings, pairs buys with sales (oldest first) and avoids adding the same entry twice. `tests/test_app_sheet.py` covers it.
- `app/upload.js` combines uploaded payslips, tax sheets, Form 16 and returns into one year. Claude only copies figures from each file; the adding up and the estimates for missing months are done here. `tests/test_app_upload.py` covers it.
- `app/engine.js` repeats `tax_engine` in JavaScript. Change both together; `tests/test_app_engine.py` fails if they disagree. It needs Node.
- People's saved figures use the profile format, so keep old field names working.
