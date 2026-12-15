import test from "node:test";
import assert from "node:assert/strict";
import { reservationCalendar } from "../src/calendar.js";
import { sendReservationNotice, weeklyPreview } from "../src/weekly-email.js";

test("full day reservations use all day dates with exclusive ends", () => {
  const ics = reservationCalendar({ spot: 18, period: "full", events: [
    { id: "one", date: "2026-12-31" }, { id: "two", date: "2027-03-14" }
  ] });
  assert.match(ics, /DTSTART;VALUE=DATE:20261231\r\nDTEND;VALUE=DATE:20270101/);
  assert.match(ics, /DTSTART;VALUE=DATE:20270314\r\nDTEND;VALUE=DATE:20270315/);
});

test("calendar uses Chicago times across daylight saving and stable event IDs", () => {
  const ics = reservationCalendar({ spot: 44, period: "am", events: [
    { id: "first", date: "2026-12-21" }, { id: "second", date: "2027-06-21" }
  ] }, new Date("2026-12-15T12:00:00Z"));
  assert.match(ics, /DTSTART:20261221T140000Z/);
  assert.match(ics, /DTEND:20261221T180000Z/);
  assert.match(ics, /DTSTART:20270621T130000Z/);
  assert.match(ics, /UID:first@parking/);
  assert.match(ics, /P3 · Space 44/);
  assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, 2);
  for (const line of ics.split("\r\n")) assert.ok(Buffer.byteLength(line) <= 75);
});

test("confirmation attaches the same calendar; cancellation does not", async () => {
  const messages = [];
  const env = { PARKING_EMAIL_ENABLED: "true", EMAIL: { async send(m) {
    messages.push(m); return { messageId: "mock" };
  } } };
  const details = { type: "confirmation", spot: 19, period: "pm",
    dates: ["2026-12-21"], calendarEvents: [{ id: "one", date: "2026-12-21" }] };
  await sendReservationNotice(env, "a@example.com", details);
  const attachment = messages[0].attachments[0];
  assert.match(messages[0].html, /\/api\/calendar\/reservation\/one/);
  assert.equal(attachment.filename, "league-parking.ics");
  assert.match(Buffer.from(attachment.content, "base64").toString(), /DTSTART:20261221T180000Z/);
  await sendReservationNotice(env, "a@example.com", { ...details, type: "cancellation" });
  assert.equal(messages[1].attachments, undefined);
});

test("weekly preview uses sample data without sending or reading reservations", async () => {
  const html = await weeklyPreview(new Date("2026-12-15T18:00:00Z"));
  assert.match(html, /Sample data only · No email sent/);
  assert.match(html, /Weekly parking schedule/);
  assert.match(html, />Available</);
  assert.match(html, /Reserved/);
  assert.match(html, /AM reserved/);
  assert.match(html, /PM reserved/);
  assert.match(html, />Available<|>AM<|>PM</);
  assert.doesNotMatch(html, /Sample reservation/);
  assert.equal((html.match(/scope="row"/g) || []).length, 5);
  assert.equal((html.match(/scope="col"/g) || []).length, 6);
});
