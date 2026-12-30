# CA_Ind: personal Indian tax agent

A Claude agent that asks about all your income and investments, reads your payroll documents, and tells you what to enter in ADP and what your tax for the year will be. It covers tax year 2026-27 under the Income-tax Act, 2025.

It gives estimates, not professional advice. You enter and submit the figures yourself.

## Use it

- **As an app:** open [My tax desk](https://claude.ai/artifact/7oPr9fuF2JtLbu4GmZRNxp) while signed in to claude.ai. Drop in all your monthly ADP payslips to see your tax straight away, or answer one question at a time. It explains each tax word, and has a new or old regime switch, document upload, an agent chat and a downloadable result. The link is private to its owner until they share it, and each person sees only their own figures.
- **In the browser or phone:** open [claude.ai/code](https://claude.ai/code), choose this repository, and write "Start my tax interview".
- **On your computer:** clone the repository, run `claude` inside it, and write the same.
- **In a Claude project** that has this repository: start a new thread with the same message and upload your documents there.

Useful requests:

- "Here are my ADP payslips and tax sheet. Read them and ask me what is missing."
- "Show my income from October."
- "My RSUs vested at $50 and the price is now $40. What if I sell 20 shares?"
- "What should I fill in ADP?"

## What it covers

Salary, STI, LTI, RSUs in rupees or foreign currency with any vesting schedule, FDs, dividends, shares, mutual funds, gold, bonds, property, crypto, house rent and loans, old-regime deductions, TDS and advance tax. It works out long-term or short-term from the dates and compares both regimes.

## Where your data is stored

This repository is **public** and holds only the agent, skills and calculator. Your data never belongs here.

| Where you run it | Where your profile, uploads and reports go |
|---|---|
| Claude project | The project's files, in `tax-data/`. They stay available to later threads |
| The app | The app's own storage, under your Claude account. Uploaded files are read but not kept |
| Your computer | `~/tax-data/` |
| Anywhere else | The folder in the `TAX_DATA_DIR` environment variable |

A Claude Code browser session outside a project has temporary storage. Download your profile at the end, or use one of the options above.

## Parts

| Path | Purpose |
|---|---|
| `.claude/agents/tax-accountant.md` | The agent |
| `.claude/skills/tax-interview` | Every question to ask |
| `.claude/skills/read-tax-documents` | Reads payslips, tax sheets, Form 130/16, RSU statements |
| `.claude/skills/calculate-tax` | Runs the calculator; describes the profile format |
| `.claude/skills/adp-declaration` | What to enter in ADP |
| `.claude/skills/update-tax-rules` | Keeps the tax rules current |
| `tax_engine/` | The calculator, with rates in `rules/2026-27.json` |
| `app/` | The app's screens and a browser copy of the calculator |

Try it with made-up figures: `python3 -m tax_engine examples/sample_foreign_rsu.json`

Run the tests: `python3 -m unittest discover -s tests`
