import test from "node:test";
import assert from "node:assert/strict";
import { sendParkingEmail, sendReservationNotice, scheduledParkingEmail } from "../src/weekly-email.js";

function mockEnv() {
  const calls = [];
  let queries = 0;
  const env = {
    EMAIL: { async send(message) { calls.push(message); return { messageId: "mock-" + calls.length }; } },
    DB: { prepare() {
      queries++;
      return { bind() { return this; }, async all() { return { results: [] }; }, async run() { return { meta: { changes: 1 } }; } };
    } }
  };
  return { env, calls, queryCount: () => queries };
}

const notice = { type: "confirmation", spot: 42, dates: ["2026-12-21"], ownerName: "<Test>" };
const sunday = { scheduledTime: Date.parse("2026-12-21T00:00:00Z") };

for (const type of ["confirmation", "cancellation", "weekly"]) {
  test("test " + type + " goes only to Emily", async () => {
    const { env, calls, queryCount } = mockEnv();
    const result = await sendParkingEmail(env, type);
    assert.equal(result.messageId, "mock-1");
    assert.equal(result.deliveryConfirmed, false);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].to, "eeagon@lwm-info.org");
    assert.equal(calls[0].from.email, "parking@leaguewiapps.com");
    assert.match(calls[0].subject, /^TEST:/);
    assert.match(calls[0].html, /Open parking reservations/);
    assert.ok(calls[0].text);
    assert.equal(queryCount(), type === "weekly" ? 1 : 0);
  });
}

test("production sends stay off by default", async () => {
  const { env, calls } = mockEnv();
  await sendReservationNotice(env, "staff@lwm-info.org", notice);
  await scheduledParkingEmail(sunday, env);
  assert.equal(calls.length, 0);
});

test("legacy placeholder addresses are skipped", async () => {
  const { env, calls } = mockEnv();
  env.PARKING_EMAIL_ENABLED = "true";
  assert.equal((await sendReservationNotice(env, "public@parking.invalid", notice)).skipped, true);
  assert.equal(calls.length, 0);
});

test("individual notices escape HTML and accept valid external recipients", async () => {
  const { env, calls } = mockEnv();
  env.PARKING_EMAIL_ENABLED = "true";
  await sendReservationNotice(env, "outside@example.com", notice);
  assert.match(calls[0].html, /&lt;Test&gt;/);
  assert.equal(calls[0].to, "outside@example.com");
  await assert.rejects(sendReservationNotice(env, "not-an-email", notice), /Invalid reservation email recipient/);
  assert.equal(calls.length, 1);
});

test("weekly production flag is independent and targets the distribution address", async () => {
  const { env, calls } = mockEnv();
  env.PARKING_WEEKLY_EMAIL_ENABLED = "true";
  await scheduledParkingEmail(sunday, env);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].to, "leaguesquared@lwm-info.org");
  await scheduledParkingEmail({ scheduledTime: Date.parse("2026-12-22T00:00:00Z") }, env);
  assert.equal(calls.length, 1);
});

test("a missing Cloudflare binding fails explicitly", async () => {
  const { env } = mockEnv();
  delete env.EMAIL;
  await assert.rejects(sendParkingEmail(env, "confirmation"), /binding is not configured/);
});
