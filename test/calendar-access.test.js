import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";
import { calendarPath, calendarPreview } from "../src/calendar.js";

test("full day preview links use all day calendar dates", () => {
  const html = calendarPreview({ spot: 18, period: "full", events: [{ id: "one", date: "2026-12-31" }] }, "/calendar");
  assert.match(html, /All-day calendar event/);
  assert.match(html, /dates=20261231%2F20270101/);
  assert.match(html, /allday=true/);
  assert.match(html, /startdt=2026-12-31T00%3A00%3A00/);
});

const rows = [
  { id: "one", spot: 44, period: "pm", date: "2026-12-21" },
  { id: "two", spot: 44, period: "pm", date: "2027-06-21" }
];
function envFor(result) {
  return { DB: { prepare(sql) { return { bind(id) {
    assert.match(sql, /WHERE (series_id|id) = \?/);
    assert.ok(id);
    return { async all() { return { results: result }; } };
  } }; } } };
}
test("calendar preview offers date specific links and a downloadable series", async () => {
  const path = calendarPath("series-one", true);
  const preview = await worker.fetch(new Request("https://parking.test" + path), envFor(rows));
  const html = await preview.text();
  assert.equal(preview.status, 200);
  assert.match(html, /P3 · Space 44/);
  assert.match(html, /Add to Google Calendar/);
  assert.match(html, /Add to Outlook/);
  assert.match(html, /\/api\/calendar\/series\/series-one\/download/);
  assert.equal((html.match(/Add to Google Calendar/g) || []).length, 2);
  const file = await worker.fetch(new Request("https://parking.test" + path + "/download"), envFor(rows));
  assert.match(file.headers.get("content-type"), /^text\/calendar/);
  assert.match(file.headers.get("content-disposition"), /attachment/);
  const ics = await file.text();
  assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, 2);
  assert.match(ics, /DTSTART:20261221T180000Z/);
  assert.match(ics, /DTSTART:20270621T170000Z/);
});
test("inactive calendar links return not found", async () => {
  const result = await worker.fetch(new Request("https://parking.test/api/calendar/reservation/one/download"), envFor([]));
  assert.equal(result.status, 404);
});
