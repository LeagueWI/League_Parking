import test from "node:test";
import assert from "node:assert/strict";
import {
  buildReservationNotice,
  scheduledParkingEmail,
  sendParkingEmail,
  sendReservationNotice
} from "../src/weekly-email.js";

function questionsResponse() {
  const names = ["recipientEmail", "reportingWeek", "emailSubject", "emailMessage", "emailType"];
  return {
    content: Object.fromEntries(names.map((name, index) => [String(index + 1), {
      qid: String(index + 1),
      name
    }]))
  };
}

test("reservation confirmation identifies the correct level and escapes the name", () => {
  const message = buildReservationNotice("confirmation", {
    ownerName: "<Morgan>",
    spot: 42,
    dates: ["2026-12-14"]
  });

  assert.match(message.subject, /Parking reservation confirmed: Parking Level 2, Space 42/);
  assert.match(message.message, /&lt;Morgan&gt;/);
  assert.match(message.message, /Mon, Dec 14, 2026/);
});

test("cancellation notice describes a recurring series and its range", () => {
  const message = buildReservationNotice("cancellation", {
    ownerName: "Taylor",
    spot: 44,
    dates: ["2026-12-14", "2026-12-21"]
  });

  assert.match(message.subject, /Recurring parking reservation canceled: Parking Level 3, Space 44/);
  assert.match(message.message, /2 full-day dates are included/);
  assert.match(message.message, /Monday/);
});

test("reservation notices remain disabled until the email flag is enabled", async () => {
  const result = await sendReservationNotice(
    { PARKING_EMAIL_ENABLED: "false" },
    "eeagon@lwm-info.org",
    { type: "confirmation", spot: 18, dates: ["2026-12-14"] }
  );

  assert.deepEqual(result, { submitted: false, disabled: true });
});

test("test weekly message goes only to Emily and uses a non-broadcast email type", async () => {
  const originalFetch = global.fetch;
  const calls = [];
  global.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    if (String(url).includes("/questions")) {
      return new Response(JSON.stringify(questionsResponse()), { status: 200 });
    }
    return new Response("{}", { status: 200 });
  };

  try {
    const env = {
      JOTFORM_API_KEY: "test-key",
      JOTFORM_FORM_ID: "12345",
      DB: {
        prepare() {
          return {
            bind() {
              return { all: async () => ({ results: [] }) };
            }
          };
        }
      }
    };
    const result = await sendParkingEmail(env, "weekly");
    const submitted = new URLSearchParams(calls[1].init.body);

    assert.equal(result.to, "eeagon@lwm-info.org");
    assert.match(result.subject, /^TEST:/);
    assert.equal(submitted.get("q1_recipientEmail"), "eeagon@lwm-info.org");
    assert.equal(submitted.get("q5_emailType"), "test_weekly");
  } finally {
    global.fetch = originalFetch;
  }
});

test("scheduled weekly email exits before contacting Jotform while disabled", async () => {
  await scheduledParkingEmail(
    { scheduledTime: "2026-12-14T00:00:00.000Z" },
    {
      PARKING_EMAIL_ENABLED: "false",
      DB: {
        prepare() {
          throw new Error("Database should not be touched while weekly email is disabled.");
        }
      }
    }
  );
});
