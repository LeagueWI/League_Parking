-- Existing reservations and recurring series remain full day.
ALTER TABLE recurring_series ADD COLUMN period TEXT NOT NULL DEFAULT 'full'
  CHECK (period IN ('full', 'am', 'pm'));

CREATE TABLE reservations_new (
  id TEXT PRIMARY KEY,
  series_id TEXT REFERENCES recurring_series(id) ON DELETE CASCADE,
  spot INTEGER NOT NULL CHECK (spot IN (18, 19, 20, 42, 44)),
  booking_date TEXT NOT NULL,
  owner_email TEXT NOT NULL,
  owner_name TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  period TEXT NOT NULL DEFAULT 'full' CHECK (period IN ('full', 'am', 'pm')),
  UNIQUE (spot, booking_date, period)
);
INSERT INTO reservations_new (id, series_id, spot, booking_date, owner_email, owner_name, created_at)
SELECT id, series_id, spot, booking_date, owner_email, owner_name, created_at FROM reservations;
DROP TABLE reservations;
ALTER TABLE reservations_new RENAME TO reservations;
CREATE INDEX reservations_by_date ON reservations (booking_date, spot);
CREATE INDEX reservations_by_owner ON reservations (owner_email, booking_date);

CREATE TRIGGER reservations_no_overlap_insert BEFORE INSERT ON reservations
WHEN EXISTS (
  SELECT 1 FROM reservations WHERE spot = NEW.spot AND booking_date = NEW.booking_date
  AND (period = NEW.period OR period = 'full' OR NEW.period = 'full')
)
BEGIN
  SELECT RAISE(ABORT, 'reservation overlap');
END;

CREATE TRIGGER reservations_no_overlap_update BEFORE UPDATE OF spot, booking_date, period ON reservations
WHEN EXISTS (
  SELECT 1 FROM reservations WHERE id <> OLD.id AND spot = NEW.spot AND booking_date = NEW.booking_date
  AND (period = NEW.period OR period = 'full' OR NEW.period = 'full')
)
BEGIN
  SELECT RAISE(ABORT, 'reservation overlap');
END;
