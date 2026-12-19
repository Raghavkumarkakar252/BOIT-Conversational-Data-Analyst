# Clearbook: a conversational data analyst for banking

Ask a question in plain English. Get an answer, a chart, what changed, and proof of how it was produced.

## **The website is live and fully functional: [conversational-data-analyst-t8ns.onrender.com](https://conversational-data-analyst-t8ns.onrender.com)**

**Nothing to install. Open the link and sign in either way:**

| | |
|---|---|
| **Reviewer account** | Email `raghavkumarkakar@gmail.com`, password `Hello123456` (analyst role) |
| **No account** | Choose **Try as an analyst** or **Try as a manager** |

All data is synthetic.

![An answer with a stacked chart](docs/answer.png)

## What data is there, and what to ask

A made-up bank with **10 branches in 4 regions**, about **21,000 customers**, and activity from **December 2023 to November 2026**. There are six tables:

```
branches ──┬── onboarding_applications     people and businesses asking to open an account
           │            │ approved
           │            ▼
           └──────── customers ──┬── transactions     money moved, or failed to move
                                 ├── loans            money lent
                                 └── complaints       problems reported
```

| Data | Rows | What each row tells you | Try asking |
|---|---|---|---|
| **Applications** | 24,542 | Channel, approved / rejected / pending, rejection reason, dates | *Which branches have the highest rejection rate?* <br> *Average decision time by segment* |
| **Transactions** | 296,858 | Amount, type, channel, completed / failed | *Show the top five customers by transaction value* <br> *Transaction value by type this year* |
| **Customers** | 21,146 | Segment, risk rating, home branch, joining date | *How many customers do we have by risk rating?* <br> *New customers by region this year* |
| **Loans** | 7,724 | Product, amount, current / overdue / closed | *Which loan product has the highest overdue rate?* <br> *Loan value by product and segment* |
| **Complaints** | 16,683 | Category, channel, open / resolved, dates | *Monthly complaints by category* <br> *Average resolution time by complaint category* |

**How to build your own question:** pick something to measure, a way to split it, and a period. For example, *failure rate* + *by channel* + *last month*.

- **Split any of the five by** month, quarter, branch, region or segment (Retail, SME, Corporate), plus the details in its row above.
- **Periods:** last month, last 3, 6 or 12 months, this year, last year, or all time. "Last month" means November 2026, where the data ends.
- **Then follow up:** *now only SME*, or *split that by region instead*.

**Three problems are hidden in November 2026. See if the app finds them:**

| Ask | What you should see |
|---|---|
| *Monthly transaction failure rate for the mobile app* | Failures jump to 9.2%, from about 3% |
| *Monthly complaints by category* | Card disputes nearly double, from 196 to 386 |
| *Which branches have the highest rejection rate last month?* | Pune Camp rejects 54.5%, against 20.8% overall |

**Not in the data:** account balances, interest rates, profit, staff, or looking up one customer by name.

## Why it is different

| | |
|---|---|
| **The AI never writes SQL** | It fills in a typed plan. The server checks the plan and builds the SQL. |
| **The AI never states a figure** | Every number in an answer is calculated from the returned rows. |
| **You can correct it** | Each answer shows how it was understood. Change any part, with no second AI call. |
| **It explains changes** | "What changed" compares every branch, channel and segment with the period before. |
| **It tells you what to ask** | The home page flags figures that have moved far from their own trend. |
| **It admits thin evidence** | A rate or average based on fewer than 30 records carries a warning naming the groups. |
| **You can dig in** | Click a bar to narrow to it and split it by the next grouping, then step back. |
| **It shows its work** | SQL, parameters, definitions, checks and the database's own query plan. |
| **It keeps working without AI** | Built-in rules take over if the AI is missing, slow or over its daily limit. |

## Completed functionality

- **Data:** 5 datasets, 15 measures, about 367,000 rows: applications, transactions, customers, loans, complaints
- **Charts:** bars, columns, stacked bars, stacked columns, line, area, donut, treemap, heatmap and figures, limited to those that suit the result
- **Export:** PNG, SVG and CSV downloads; copy the answer, data or chart image; save the board as PDF
- **Accounts:** sign-up, private demo accounts, saved conversations, full-text search, a personal board
- **Analysis:** follow-up questions, comparison with the previous period, and a 3-month projection that reports its past error

## Architecture

```
question ─► planner (Claude, or rules) ─► plan ─► validation ─► SQL builder ─► read-only bank database
                                                                                      │
React ◄── answer text, chart, checks ◄── answer builder ◄─────────────────────────────┘
  │
  └─ accounts, conversations, board, audit log ─► separate app database
```

| Folder | Responsibility |
|---|---|
| `shared/` | Plan schema, API types and formatting used by both sides |
| `server/src/catalogue/` | The only tables, measures and expressions that can be queried |
| `server/src/planner/` | Question to plan |
| `server/src/query/` | Validation and SQL |
| `server/src/answer/` | Results, wording, change analysis, projection, briefing |
| `server/src/store/` | Accounts, conversations, board |
| `web/` | React interface |

## Hosting

**Live on Render at [conversational-data-analyst-t8ns.onrender.com](https://conversational-data-analyst-t8ns.onrender.com).** One web service runs the API, the React app and both databases over HTTPS. Render installs the packages, creates the sample data and builds the app on each push to `main`. Accounts and conversations are kept on a persistent disk. Configuration: [`render.yaml`](render.yaml).

## Database design

**Two databases.** The connection that can write never has access to customer records, and the one that reads them cannot write.

| Technique | Where and why |
|---|---|
| Covering indexes | Transaction questions are answered from the index alone. A test checks the query plan. |
| Denormalised fact table | Segment and branch are stored on each transaction, so most questions need no join |
| Joins only when needed | The SQL builder adds a join only if a grouping or filter uses it |
| Constraints | `STRICT` tables, foreign keys, and rules such as "a rejected application must have a reason" |
| Full-text search | FTS5 index over questions, kept in step by triggers |
| Versioned migrations | Each runs once, inside a transaction |
| Append-only audit log | Triggers block edits and deletes, and a hash chain reveals tampering |
| Plans saved, not results | Reopened conversations re-run with the reader's permissions, so no customer names are stored in history |

Tested up to 1 million transactions. Schemas: [`bank`](server/src/db/schema.ts), [`app`](server/src/store/migrations.ts). Seed script: [`seed.ts`](server/src/db/seed.ts).

## Data access and security

| | Analyst | Manager |
|---|---|---|
| Counts, rates and totals | Yes | Yes |
| Customer names in a ranking | Masked: `O••••• (CU-00665)` | Full |
| Search or filter by customer | No | No |
| Change bank data | No | No |

Names are masked inside the SQL query, so an analyst's full names never leave the database. New accounts are always analysts.

**What the AI receives:** the question, the previous plan and the catalogue. **Never:** customer records, results or SQL. Questions are sent as typed, so personal details in a question would be included.

| Layer | What it stops |
|---|---|
| Rate, length and size limits | Abuse |
| Strict plan schema, then catalogue and value checks | Unknown fields, unapproved data, smuggled SQL |
| Bound parameters | SQL injection |
| Read-only connection and SQLite authorizer | Writes, and any table outside the bank data, even if a layer above has a bug |
| Owner check in every conversation and board query | Reading another user's work |
| Scrypt passwords, hashed session tokens, `HttpOnly` `SameSite=Strict` cookies | Stolen credentials, cross-site requests |
| Errors with a request ID only | Leaked internals |

## Tests

26 tests cover small-sample warnings, drill-down, injection, writes, masking, roles, cross-user access, cached answers, stored secrets, audit tampering, AI failure, and whether contributions add up to the full change.

On 25 hand-written questions, the built-in rules score **22/25**. Claude (`claude-opus-5-5`) scores **24/25**.

## Setup instructions (optional, to run it locally)

**You do not need this to use the app: it is live at [conversational-data-analyst-t8ns.onrender.com](https://conversational-data-analyst-t8ns.onrender.com).** These steps are for developers who want to read, change or test the code on their own machine.

Needs Node 24 or newer. There is no database to install.

```bash
npm install
cp .env.example .env    # optional: add ANTHROPIC_API_KEY
npm run seed            # creates the sample data
npm run dev             # http://localhost:5173
```

Settings are listed in [`.env.example`](.env.example). `npm test` runs the tests, `npm run eval` scores question understanding, and `npm run build && npm start` serves the production build on port 3001.

## Assumptions

- The data ends on 30 November 2026, and periods count back from there. Three problems are planted in it for the analysis to find.
- Rejection rate is rejected divided by decided applications, so pending ones do not distort it.
- Transaction value counts completed transactions only. Amounts are in rupees.

## Known limitations

- One measure per question, up to two groupings, preset periods only
- Splitting a rate by rejection reason or status is not meaningful: rejection rate by rejection reason always shows 100%. Ask for the number of applications by rejection reason instead
- Anyone can open a demo manager account, because the data is synthetic
- No email verification, password reset or multi-factor sign-in
- Average times for the latest month look low, because slow cases are still open
- "What changed" shows where a change happened, not its cause. The projection is a straight line and ignores seasons.

## Taking it to production

1. Single sign-on, with branch and segment access per user
2. PostgreSQL: a read replica for bank data with row-level security, and a separate app database
3. Audit log in append-only storage outside the application
4. Accuracy check in CI whenever the model, prompt or catalogue changes
5. Tracing, AI cost monitoring, and alerts when the rules take over
6. Metric definitions agreed with business owners and versioned

## AI tools and personal decisions

**AI tool used:** Claude Code. Core modules were prepared before the recorded session, as agreed with the recruiter, then integrated and extended during it. The small-sample warning and the click-to-dig-deeper feature were built live, test first.

**Decisions I made personally**

- Reviewed and approved the architecture: three packages, separate bank and app databases, modular server layers and an append-only audit log
- Chose a mid-sized dataset, about 300,000 transactions, so it is realistic but stays fast
- Put the hosted site first, so reviewers can use it without installing anything

**Choices proposed by Claude Code:** the 30-case threshold for the small-sample warning, and leaving months and customers out of click-to-dig-deeper.
