// Calendar events use UTC instants calculated from the office's local time.
const ZONE = "America/Chicago";
const HOURS = { full: [8, 17], am: [8, 12], pm: [12, 17] };
const APP = "https://lwm-parking-reservations.eeagon.workers.dev/";
const formatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: ZONE, year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23"
});

function localHourToUtc(date, hour) {
  const [year, month, day] = date.split("-").map(Number);
  const target = Date.UTC(year, month - 1, day, hour);
  let instant = target;
  for (let i = 0; i < 3; i++) {
    const p = Object.fromEntries(formatter.formatToParts(new Date(instant)).map(x => [x.type, x.value]));
    const local = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
    const next = instant + target - local;
    if (next === instant) break;
    instant = next;
  }
  return new Date(instant).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}
function escapeText(value) {
  return String(value).replace(/\\/g, "\\\\").replace(/\r?\n/g, "\\n").replace(/;/g, "\\;").replace(/,/g, "\\,");
}
// RFC 5545 folding counts UTF-8 octets, including the continuation space.
function fold(line) {
  const encoder = new TextEncoder();
  let result = "", part = "", size = 0;
  for (const char of line) {
    const bytes = encoder.encode(char).length;
    if (size + bytes > 75) { result += part + "\r\n"; part = " "; size = 1; }
    part += char; size += bytes;
  }
  return result + part;
}
export function reservationCalendar({ spot, period = "full", events }, now = new Date()) {
  const hours = HOURS[period] || HOURS.full;
  const level = Number(spot) === 44 ? "P3" : "P2";
  const location = level + " · Space " + Number(spot);
  const stamp = now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//League Parking//Reservations//EN", "CALSCALE:GREGORIAN"];
  for (const event of events) {
    lines.push("BEGIN:VEVENT", "UID:" + event.id + "@parking.leaguewiapps.com", "DTSTAMP:" + stamp,
      "DTSTART:" + localHourToUtc(event.date, hours[0]), "DTEND:" + localHourToUtc(event.date, hours[1]),
      "SUMMARY:" + escapeText("League Parking: " + location), "LOCATION:" + escapeText(location),
      "DESCRIPTION:" + escapeText("Parking reservation. View or manage in the app: " + APP),
      "URL:" + APP, "STATUS:CONFIRMED", "END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}
