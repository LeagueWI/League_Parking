-- Expand the allowed spaces while preserving existing reservations and recurring series.
CREATE TABLE recurring_series_new (
  id TEXT PRIMARY KEY,
  owner_email TEXT NOT NULL,
  owner_name TEXT NOT NULL,
  spot INTEGER NOT NULL CHECK (spot IN (18, 19, 20, 42, 44)),
  starts_on TEXT NOT NULL,
  ends_on TEXT NOT NULL,
  weekdays TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE reservations_new (
  id TEXT PRIMARY KEY,
  series_id TEXT REFERENCES recurring_series_new(id) ON DELETE CASCADE,
  spot INTEGER NOT NULL CHECK (spot IN (18, 19, 20, 42, 44)),
  booking_date TEXT NOT NULL,
  owner_email TEXT NOT NULL,
  owner_name TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (spot, booking_date)
);

INSERT INTO recurring_series_new (id, owner_email, owner_name, spot, starts_on, ends_on, weekdays, created_at)
SELECT id, owner_email, owner_name, spot, starts_on, ends_on, weekdays, created_at
FROM recurring_series;

INSERT INTO reservations_new (id, series_id, spot, booking_date, owner_email, owner_name, created_at)
SELECT id, series_id, spot, booking_date, owner_email, owner_name, created_at
FROM reservations;

DROP TABLE reservations;
DROP TABLE recurring_series;

ALTER TABLE recurring_series_new RENAME TO recurring_series;
ALTER TABLE reservations_new RENAME TO reservations;

CREATE INDEX reservations_by_date
  ON reservations (booking_date, spot);

CREATE INDEX reservations_by_owner
  ON reservations (owner_email, booking_date);
