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
// iCalendar all-day end dates are exclusive. Use UTC date arithmetic so DST
// never changes the calendar date.
function nextDate(date) {
  return new Date(Date.parse(date + "T00:00:00Z") + 86400000).toISOString().slice(0, 10);
}
const compactDate = date => date.replace(/-/g, "");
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
    const timing = period === "full"
      ? ["DTSTART;VALUE=DATE:" + compactDate(event.date), "DTEND;VALUE=DATE:" + compactDate(nextDate(event.date))]
      : ["DTSTART:" + localHourToUtc(event.date, hours[0]), "DTEND:" + localHourToUtc(event.date, hours[1])];
    lines.push("BEGIN:VEVENT", "UID:" + event.id + "@parking.leaguewiapps.com", "DTSTAMP:" + stamp, ...timing,
      "SUMMARY:" + escapeText("League Parking: " + location), "LOCATION:" + escapeText(location),
      "DESCRIPTION:" + escapeText("Parking reservation. View or manage in the app: " + APP),
      "URL:" + APP, "STATUS:CONFIRMED", "END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}

export function calendarPath(id, series = false) {
  return "/api/calendar/" + (series ? "series/" : "reservation/") + encodeURIComponent(id);
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

export function calendarPreview({ spot, period = "full", events }, path) {
  const hours = HOURS[period] || HOURS.full;
  const location = (Number(spot) === 44 ? "P3" : "P2") + " · Space " + Number(spot);
  const rows = events.map(event => {
    const label = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "long", month: "long", day: "numeric", year: "numeric" })
      .format(new Date(event.date + "T00:00:00Z"));
    const query = new URLSearchParams({ action: "TEMPLATE", text: "League Parking: " + location,
      dates: period === "full" ? compactDate(event.date) + "/" + compactDate(nextDate(event.date)) :
        localHourToUtc(event.date, hours[0]) + "/" + localHourToUtc(event.date, hours[1]),
      details: "Parking reservation. View or manage in the app: " + APP, location });
    const utcIso = hour => localHourToUtc(event.date, hour).replace(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/, "$1-$2-$3T$4:$5:$6Z");
    const outlook = new URLSearchParams({ path: "/calendar/action/compose", rru: "addevent", subject: "League Parking: " + location,
      startdt: period === "full" ? event.date + "T00:00:00" : utcIso(hours[0]),
      enddt: period === "full" ? nextDate(event.date) + "T00:00:00" : utcIso(hours[1]),
      body: "Parking reservation: " + APP, location });
    if (period === "full") outlook.set("allday", "true");
    return '<li><span>' + escapeHtml(label) + '</span> <a href="https://calendar.google.com/calendar/render?' +
      escapeHtml(query.toString()) + '" target="_blank" rel="noopener noreferrer">Add to Google Calendar</a>' +
      '<a href="https://outlook.office.com/calendar/0/deeplink/compose?' + escapeHtml(outlook.toString()) +
      '" target="_blank" rel="noopener noreferrer">Add to Outlook</a></li>';
  }).join("");
  const time = period === "am" ? "8 AM to noon Central time" : period === "pm" ? "Noon to 5 PM Central time" : "All-day calendar event";
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>Parking calendar | League Parking</title><style>body{font:16px/1.5 Arial,sans-serif;color:#18233b;background:#f1f5f9;margin:0;padding:16px}main{max-width:600px;margin:24px auto;background:white;border-radius:12px;overflow:hidden}header{background:#19286b;color:white;padding:20px;border-bottom:5px solid #fdb714}section{padding:20px}h1{font-size:26px;margin:4px 0}a{color:#19286b} .download{display:inline-block;background:#19286b;color:white;padding:12px 16px;border-radius:6px;font-weight:bold}li{margin:12px 0}li a{display:block}p{margin:8px 0}</style></head><body><main><header>LEAGUE PARKING<h1>Parking calendar</h1></header><section><h2>' +
    escapeHtml(location) + '</h2><p>' + escapeHtml(time) + '</p><p><a class="download" href="' +
    escapeHtml(path + "/download") + '">Download calendar file (.ics)</a></p><p>Open the file with Apple Calendar, Outlook, or another calendar app. Or add each date directly using the links below. Times shown are Central.</p><ul>' +
    rows + '</ul><p><a href="/">Return to parking reservations</a></p></section></main></body></html>';
}
