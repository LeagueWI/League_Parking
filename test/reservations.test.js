import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";

function makeEnv() {
  const prepared = [];
  const batches = [];
  const DB = {
    prepare(sql) {
      const statement = {
        sql,
        values: [],
        bind(...values) {
          this.values = values;
          prepared.push(this);
          return this;
        },
        async all() {
          return { results: [] };
        },
        async first() {
          return null;
        },
        async run() {
          return { meta: { changes: 1 } };
        }
      };
      return statement;
    },
    async batch(statements) {
      batches.push(statements);
      return [];
    }
  };
  return {
    env: {
      DB,
      APP_TIME_ZONE: "America/Chicago",
      STAFF_EMAIL_DOMAIN: "lwm-info.org",
      PARKING_EMAIL_ENABLED: "false"
    },
    prepared,
    batches
  };
}

function reservationRequest(body) {
  return new Request("https://parking.test/api/reservations", {
    method: "POST",
    headers: {
      Origin: "https://parking.test",
      "Content-Type": "application/json"
    },
    body: JSON.stringify(body)
  });
}

test("recurring booking stores the staff email without exposing it in the calendar", async () => {
  const { env, batches } = makeEnv();
  const response = await worker.fetch(reservationRequest({
    ownerName: "Taylor Staff",
    ownerEmail: "matt@lwmmi.org",
    spot: 42,
    startDate: "2099-01-05",
    endDate: "2099-01-12",
    weekdays: [1, 3]
  }), env);

  const payload = await response.json();
  assert.equal(response.status, 201);
  assert.equal(payload.saved, 3);
  assert.equal(payload.emailNoticeSubmitted, false);
  assert.equal(batches.length, 1);

  const [seriesInsert, ...reservationInserts] = batches[0];
  assert.equal(seriesInsert.values[1], "matt@lwmmi.org");
  assert.equal(reservationInserts.length, 3);
  assert.ok(reservationInserts.every((statement) => statement.values[4] === "matt@lwmmi.org"));

  const calendar = await worker.fetch(new Request(
    "https://parking.test/api/reservations?start=2099-01-05&end=2099-01-12"
  ), env);
  assert.equal(calendar.status, 200);
  assert.doesNotMatch(await calendar.text(), /matt@lwmmi\.org/i);
});

test("booking accepts a valid email address outside the staff domains", async () => {
  const { env, batches } = makeEnv();
  const response = await worker.fetch(reservationRequest({
    ownerName: "Outside User",
    ownerEmail: "person@example.com",
    spot: 18,
    startDate: "2099-01-05",
    endDate: "2099-01-05",
    weekdays: null
  }), env);

  const payload = await response.json();
  assert.equal(response.status, 201);
  assert.equal(payload.saved, 1);
  assert.equal(batches.length, 1);
  assert.equal(batches[0][0].values[4], "person@example.com");
});
