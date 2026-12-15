import test from "node:test";
import assert from "node:assert/strict";
import {
  buildReservationNotice,
  scheduledParkingEmail,
  sendParkingEmail,
  sendReservationNotice
} from "../src/weekly-email.js";

function mockEnv(reservations = []) {
  const messages = [];
  const queries = [];
  const env = {
    EMAIL: { async send(message) { messages.push(message); return { messageId: "mock-" + messages.length }; } },
    DB: {
      prepare(sql) {
        const statement = {
          sql,
          values: [],
          bind(...values) { this.values = values; return this; },
          async all() { queries.push({ sql, values: this.values }); return { results: reservations }; },
          async run() { queries.push({ sql, values: this.values }); return { meta: { changes: 1 } }; }
        };
        return statement;
      }
    }
  };
  return { env, messages, queries };
}

test("individual confirmation uses P2 label and escapes the name", () => {
  const message = buildReservationNotice("confirmation", {
    ownerName: "<Morgan>",
    spot: 42,
    dates: ["2026-12-14"]
  });

  assert.equal(message.subject, "Parking reservation confirmed: P2 · Space 42");
  assert.match(message.message, /&lt;Morgan&gt;/);
  assert.match(message.message, /P2 · Space 42/);
  assert.match(message.message, /P2 is Parking Level 2/);
  assert.match(message.message, /P3 is Parking Level 3, one level below P2/);
  assert.match(message.message, /Mon, Dec 14, 2026/);
});

test("cancellation notice uses P3 label and describes the recurring date range", () => {
  const message = buildReservationNotice("cancellation", {
    ownerName: "Taylor",
    spot: 44,
    dates: ["2026-12-14", "2026-12-21"]
  });

  assert.equal(message.subject, "Recurring parking reservation canceled: P3 · Space 44");
  assert.match(message.message, /P3 · Space 44/);
  assert.match(message.message, /one level below P2/);
  assert.match(message.message, /2 dates, from/);
  assert.match(message.message, /Mon, Dec 14/);
});

test("all five spaces use concise level labels in reservation notices", () => {
  const expected = [
    [18, "P2 · Space 18"], [19, "P2 · Space 19"], [20, "P2 · Space 20"],
    [42, "P2 · Space 42"], [44, "P3 · Space 44"]
  ];

  for (const [spot, label] of expected) {
    const message = buildReservationNotice("confirmation", { spot, dates: ["2026-12-14"] });
    assert.ok(message.subject.endsWith(label), message.subject);
    assert.ok(message.message.includes(label), label);
    assert.match(message.message, /YOUR SPACE/);
  }
});

test("reservation notices remain disabled until the individual email flag is enabled", async () => {
  const result = await sendReservationNotice(
    { PARKING_EMAIL_ENABLED: "false" },
    "eeagon@lwm-info.org",
    { type: "confirmation", spot: 18, dates: ["2026-12-14"] }
  );

  assert.deepEqual(result, { submitted: false, disabled: true });
});

test("individual notices accept any valid email address through Cloudflare Email Sending", async () => {
  const { env, messages } = mockEnv();
  env.PARKING_EMAIL_ENABLED = "true";
  const result = await sendReservationNotice(env, "person@example.com", {
    type: "confirmation", ownerName: "Jordan", spot: 19, dates: ["2026-12-14"]
  });

  assert.equal(result.messageId, "mock-1");
  assert.equal(result.submitted, true);
  assert.equal(messages.length, 1);
  assert.equal(messages[0].to, "person@example.com");
  assert.equal(messages[0].from.email, "parking@leaguewiapps.com");
  assert.match(messages[0].subject, /P2 · Space 19/);
  assert.match(messages[0].html, /P3 is Parking Level 3, one level below P2/);
});

test("weekly email test goes only to Emily and shows all location labels", async () => {
  const { env, messages } = mockEnv();
  const result = await sendParkingEmail(env, "weekly");

  assert.equal(result.to, "eeagon@lwm-info.org");
  assert.match(result.subject, /^TEST:/);
  assert.equal(messages.length, 1);
  assert.equal(messages[0].to, "eeagon@lwm-info.org");
  assert.match(messages[0].html, /P2 · Space 18/);
  assert.match(messages[0].html, /P2 · Space 42/);
  assert.match(messages[0].html, /P3 · Space 44/);
  assert.match(messages[0].html, /one level below P2/);
});

test("scheduled weekly email exits before contacting D1 while disabled", async () => {
  await scheduledParkingEmail(
    { scheduledTime: "2026-12-21T00:00:00.000Z" },
    {
      PARKING_WEEKLY_EMAIL_ENABLED: "false",
      DB: {
        prepare() {
          throw new Error("Database should not be touched while weekly email is disabled.");
        }
      }
    }
  );
});

test("weekly staff delivery remains separately gated and uses the distribution address", async () => {
  const { env, messages } = mockEnv();
  env.PARKING_WEEKLY_EMAIL_ENABLED = "true";
  await scheduledParkingEmail({ scheduledTime: "2026-12-21T00:00:00.000Z" }, env);

  assert.equal(messages.length, 1);
  assert.equal(messages[0].to, "leaguesquared@lwm-info.org");
  assert.match(messages[0].html, /P3 · Space 44/);
});
