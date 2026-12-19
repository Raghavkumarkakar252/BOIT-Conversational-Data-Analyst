/** The sample data runs from FIRST_DAY to AS_OF. Relative periods are measured from AS_OF, not today. */
export const FIRST_DAY = '2023-12-01';
export const AS_OF = '2026-11-30';

export const SCHEMA = `
CREATE TABLE branches (
  id     INTEGER PRIMARY KEY,
  name   TEXT NOT NULL UNIQUE,
  region TEXT NOT NULL
) STRICT;

CREATE TABLE customers (
  id           INTEGER PRIMARY KEY,
  customer_ref TEXT NOT NULL UNIQUE,
  full_name    TEXT NOT NULL,
  segment      TEXT NOT NULL CHECK (segment IN ('Retail', 'SME', 'Corporate')),
  risk_rating  TEXT NOT NULL CHECK (risk_rating IN ('Low', 'Medium', 'High')),
  branch_id    INTEGER NOT NULL REFERENCES branches (id),
  joined_on    TEXT NOT NULL
) STRICT;

CREATE TABLE onboarding_applications (
  id               INTEGER PRIMARY KEY,
  branch_id        INTEGER NOT NULL REFERENCES branches (id),
  customer_id      INTEGER REFERENCES customers (id),
  segment          TEXT NOT NULL CHECK (segment IN ('Retail', 'SME', 'Corporate')),
  channel          TEXT NOT NULL,
  status           TEXT NOT NULL CHECK (status IN ('Approved', 'Rejected', 'Pending')),
  rejection_reason TEXT,
  submitted_on     TEXT NOT NULL,
  decided_on       TEXT,
  CHECK ((status = 'Rejected') = (rejection_reason IS NOT NULL)),
  CHECK ((status = 'Pending') = (decided_on IS NULL)),
  CHECK ((status = 'Approved') = (customer_id IS NOT NULL))
) STRICT;

-- The largest table. Segment and branch are stored on each row so most questions need no join.
CREATE TABLE transactions (
  id          INTEGER PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers (id),
  branch_id   INTEGER NOT NULL REFERENCES branches (id),
  segment     TEXT NOT NULL,
  type        TEXT NOT NULL,
  channel     TEXT NOT NULL,
  status      TEXT NOT NULL CHECK (status IN ('Completed', 'Failed')),
  amount      REAL NOT NULL CHECK (amount > 0),
  occurred_on TEXT NOT NULL
) STRICT;

CREATE TABLE loans (
  id           INTEGER PRIMARY KEY,
  customer_id  INTEGER NOT NULL REFERENCES customers (id),
  product      TEXT NOT NULL,
  status       TEXT NOT NULL CHECK (status IN ('Current', 'Overdue', 'Closed')),
  amount       REAL NOT NULL CHECK (amount > 0),
  disbursed_on TEXT NOT NULL
) STRICT;

CREATE TABLE complaints (
  id          INTEGER PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers (id),
  category    TEXT NOT NULL,
  channel     TEXT NOT NULL,
  status      TEXT NOT NULL CHECK (status IN ('Open', 'Resolved')),
  opened_on   TEXT NOT NULL,
  resolved_on TEXT,
  CHECK ((status = 'Open') = (resolved_on IS NULL))
) STRICT;

CREATE INDEX idx_applications_submitted ON onboarding_applications (submitted_on);
CREATE INDEX idx_applications_branch ON onboarding_applications (branch_id);
-- Covering indexes: these questions are answered from the index without reading the table.
CREATE INDEX idx_transactions_facts ON transactions (occurred_on, segment, branch_id, channel, type, status, amount);
CREATE INDEX idx_transactions_customer ON transactions (customer_id, occurred_on, status, amount);
`;
