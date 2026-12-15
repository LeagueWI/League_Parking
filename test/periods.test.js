import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import worker from "../src/index.js";
import { buildReservationNotice, sendParkingEmail } from "../src/weekly-email.js";

function database() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys=ON");
  for (const name of ["0001_create_reservations.sql", "0002_add_level_2_and_3_spaces.sql", "0003_reservation_periods.sql"]) {
    db.exec(readFileSync(new URL("../migrations/" + name, import.meta.url), "utf8"));
  }
  return db;
}

test("migration preserves existing full day bookings and series", () => {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys=ON");
  for (const name of ["0001_create_reservations.sql", "0002_add_level_2_and_3_spaces.sql"]) {
    db.exec(readFileSync(new URL("../migrations/" + name, import.meta.url), "utf8"));
  }
  db.exec("INSERT INTO recurring_series (id,owner_email,owner_name,spot,starts_on,ends_on,weekdays) VALUES ('s','a@b.org','A',42,'2099-01-01','2099-01-01','[1]'); INSERT INTO reservations (id,series_id,spot,booking_date,owner_email,owner_name,created_at) VALUES ('r','s',42,'2099-01-01','a@b.org','A','original');");
  db.exec(readFileSync(new URL("../migrations/0003_reservation_periods.sql", import.meta.url), "utf8"));
  assert.equal(db.prepare("SELECT period, created_at FROM reservations").get().period, "full");
  assert.equal(db.prepare("SELECT created_at FROM reservations").get().created_at, "original");
  assert.equal(db.prepare("SELECT period FROM recurring_series").get().period, "full");
  db.close();
});

test("database rejects overlapping full and half days in either order", () => {
  const db = database();
  const insert = db.prepare("INSERT INTO reservations (id,spot,booking_date,owner_email,owner_name,period) VALUES (?,18,'2099-01-01','a@b.org','A',?)");
  insert.run("am", "am");
  insert.run("pm", "pm");
  assert.throws(() => insert.run("full", "full"), /reservation overlap/);
  assert.throws(() => insert.run("again", "am"), /reservation overlap/);
  assert.throws(() => db.exec("UPDATE reservations SET period='full' WHERE id='am'"), /reservation overlap/);
  db.exec("DELETE FROM reservations");
  insert.run("full", "full");
  assert.throws(() => insert.run("am", "am"), /reservation overlap/);
  db.close();
});

function binding(db) {
  const prepare = sql => {
    let args = [];
    return {
      bind(...values) { args = values; return this; },
      async all() { return { results: db.prepare(sql).all(...args) }; },
      async first() { return db.prepare(sql).get(...args) || null; },
      async run() { return db.prepare(sql).run(...args); },
      execute() { return db.prepare(sql).run(...args); }
    };
  };
  return { prepare, async batch(statements) {
    db.exec("BEGIN");
    try { const result = statements.map(s => s.execute()); db.exec("COMMIT"); return result; }
    catch (error) { db.exec("ROLLBACK"); throw error; }
  } };
}
test("API permits opposite halves, rejects conflicts and cancels the correct half", async () => {
  const db = database();
  const env = { DB: binding(db), PARKING_EMAIL_ENABLED: "false" };
  const send = (period, extra = {}) => worker.fetch(new Request("https://parking.test/api/reservations", {
    method: "POST", headers: { Origin: "https://parking.test", "Content-Type": "application/json" },
    body: JSON.stringify({ ownerName: "A", ownerEmail: "a@example.com", spot: 42, startDate: "2099-01-05", period, ...extra })
  }), env);
  assert.equal((await send("am")).status, 201);
  assert.equal((await send("pm")).status, 201);
  assert.equal((await send("full")).status, 409);
  assert.equal((await send("am")).status, 409);
  assert.equal((await send("invalid")).status, 400);
  const response = await worker.fetch(new Request("https://parking.test/api/reservations?start=2099-01-05&end=2099-01-05"), env);
  const rows = (await response.json()).reservations;
  assert.deepEqual(rows.map(r => r.period).sort(), ["am", "pm"]);
  const cancel = await worker.fetch(new Request("https://parking.test/api/reservations/" + rows.find(r => r.period === "am").id, {
    method: "DELETE", headers: { Origin: "https://parking.test", "Content-Type": "application/json" }, body: "{}"
  }), env);
  assert.equal(cancel.status, 200);
  assert.equal(db.prepare("SELECT period FROM reservations").get().period, "pm");
  db.close();
});

test("notice highlights selected stall and weekly report distinguishes half day availability", async () => {
  const notice = buildReservationNotice("confirmation", { spot: 44, period: "am", dates: ["2026-12-21"] });
  assert.match(notice.message, /YOUR SPACE/);
  assert.match(notice.message, /Morning · 8 AM–noon/);
  assert.match(notice.message, /#19286B/);
  const messages = [];
  const env = { EMAIL: { async send(m) { messages.push(m); return { messageId: "1" }; } },
    DB: { prepare() { return { bind() { return this; }, async all() {
      const now = new Date();
      return { results: [{ date: "2026-12-21", spot: 18, period: "am", name: "A" }] };
    } }; } }
  };
  await sendParkingEmail(env, "weekly");
  assert.match(messages[0].html, /Available/);
  assert.match(messages[0].html, /AM/);
  assert.match(messages[0].html, /PM/);
});
