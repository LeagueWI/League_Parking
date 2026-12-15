import { calendarPath, reservationCalendar } from "./calendar.js";
import { PARKING_SPOTS, periodLabel } from "./booking-rules.js";

// Individual notices and weekly distribution have separate delivery gates.
const ZONE = "America/Chicago";
const SPOTS = PARKING_SPOTS;
const APP = "https://lwm-parking-reservations.eeagon.workers.dev";
const NAVY = "#19286B";
const GOLD = "#FDB714";
const INK = "#18233B";
const MUTED = "#475569";
const LINE = "#CBD5E1";
const PALE = "#F1F5F9";
const GREEN = "#285C37";

const iso = (date) => date.toISOString().slice(0, 10);
function localParts(now) {
  return Object.fromEntries(new Intl.DateTimeFormat("en-US", {
    timeZone: ZONE, weekday: "short", year: "numeric", month: "2-digit",
    day: "2-digit", hour: "2-digit", hourCycle: "h23"
  }).formatToParts(now).map((part) => [part.type, part.value]));
}
function nextWorkWeek(now = new Date()) {
  const parts = localParts(now);
  const first = new Date(Date.UTC(+parts.year, +parts.month - 1, +parts.day));
  first.setUTCDate(first.getUTCDate() + ((8 - first.getUTCDay()) % 7 || 7));
  return Array.from({ length: 5 }, (_, index) => {
    const date = new Date(first);
    date.setUTCDate(first.getUTCDate() + index);
    return { date: iso(date), day: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"][index] };
  });
}
function htmlEscape(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);
}
function dateLabel(value) {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC", weekday: "short", month: "short", day: "numeric", year: "numeric"
  }).format(new Date(value + "T00:00:00Z"));
}
function spotLabel(spot) {
  return (Number(spot) === 44 ? "P3" : "P2") + " · Space " + Number(spot);
}
const LOCATION_KEY = "P2 is Parking Level 2. P3 is Parking Level 3, one level below P2.";
const font = "font-family:Arial,Helvetica,sans-serif;";
function frame(title, body) {
  return '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F1F5F9;' + font + '"><tr><td align="center" style="padding:16px 8px;">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;color:' + INK + ';' + font + '">' +
    '<tr><td style="background:' + NAVY + ';border-bottom:5px solid ' + GOLD + ';padding:22px 20px;color:#ffffff;">' +
    '<div style="font-size:14px;font-weight:bold;letter-spacing:1px;">LEAGUE PARKING</div>' +
    '<div style="font-size:26px;line-height:1.25;font-weight:bold;margin-top:6px;">' + htmlEscape(title) + '</div></td></tr>' +
    '<tr><td style="padding:22px 20px;font-size:16px;line-height:1.5;">' + body + '</td></tr>' +
    '<tr><td style="padding:16px 20px;background:#F1F5F9;font-size:14px;line-height:1.5;color:' + MUTED + ';">' +
    '<a href="' + APP + '" style="color:' + NAVY + ';font-weight:bold;text-decoration:underline;">Open parking reservations</a>' +
    '<br>Check the app for the latest schedule.</td></tr></table></td></tr></table>';
}
function stall(spot, selected, canceled = false) {
  const active = Number(spot) === Number(selected);
  return '<td width="33%" valign="top" style="padding:3px;">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:12px 2px;border:2px solid ' +
    (active ? NAVY : LINE) + ';background:' + (active ? GOLD : PALE) + ';color:' + NAVY + ';">' +
    '<div style="font-size:12px;font-weight:bold;">' + (Number(spot) === 44 ? "P3" : "P2") + '</div>' +
    '<div style="font-size:24px;font-weight:bold;">' + spot + '</div>' +
    '<div style="font-size:12px;font-weight:bold;">' + (active ? (canceled ? "CANCELED" : "YOUR SPACE") : "&nbsp;") + '</div></td></tr></table></td>';
}
function parkingVisual(spot, canceled = false) {
  return '<div style="font-size:18px;font-weight:bold;color:' + NAVY + ';margin:16px 0 5px;">Parking spaces</div>' +
    '<div style="font-size:14px;color:' + MUTED + ';">P2 · Spaces 20, 19, 18</div>' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>' + [20,19,18].map(n => stall(n,spot,canceled)).join("") + '</tr></table>' +
    '<div style="font-size:14px;color:' + MUTED + ';margin-top:8px;">Additional spaces by level</div>' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>' + [42,44].map(n => stall(n,spot,canceled)).join("") + '</tr></table>' +
    '<div style="font-size:13px;color:' + MUTED + ';margin-top:8px;">' + LOCATION_KEY + ' Spaces 42 and 44 are shown separately, not in their physical positions.</div>';
}

export function buildReservationNotice(type, details) {
  const dates = details.dates || [];
  const recurring = dates.length > 1;
  const period = periodLabel(details.period);
  const label = type === "confirmation" ? "Reservation confirmation" : "Cancellation notice";
  const subject = (recurring ? "Recurring parking reservation " : "Parking reservation ") +
    (type === "confirmation" ? "confirmed" : "canceled") + ": " + spotLabel(details.spot);
  const verb = type === "confirmation" ? "confirmed" : "canceled";
  const first = dates.length ? dateLabel(dates[0]) : "";
  const last = dates.length ? dateLabel(dates[dates.length - 1]) : "";
  const dateText = recurring ? dates.length + " dates, from " + first + " to " + last : first;
  const greeting = details.ownerName ? "Hello " + details.ownerName + "," : "";
  const calendarId = details.seriesId || details.calendarEvents?.[0]?.id;
  const calendarLink = calendarId ? APP + calendarPath(calendarId, Boolean(details.seriesId)) : "";
  const body = (greeting ? '<p style="margin:0 0 12px;">' + htmlEscape(greeting) + '</p>' : "") +
    '<p style="margin:0 0 12px;">Your parking reservation ' + (type === "confirmation" ? "is confirmed." : "has been canceled.") + '</p>' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="background:' + PALE +
    ';border-left:5px solid ' + GOLD + ';padding:14px;color:' + NAVY + ';">' +
    '<div style="font-size:22px;font-weight:bold;">' + htmlEscape(spotLabel(details.spot)) + '</div>' +
    '<div style="font-size:16px;">' + htmlEscape(dateText) + '</div><div style="font-size:16px;">' +
    htmlEscape(period) + '</div></td></tr></table>' + parkingVisual(details.spot, type === "cancellation") +
    (type === "confirmation" && calendarLink ? '<p style="font-size:14px;"><a href="' + htmlEscape(calendarLink) + '" style="color:' + NAVY + ';font-weight:bold;">Preview and add to my calendar</a></p>' : "");
  return {
    label, subject,
    text: (greeting ? greeting + "\n\n" : "") + "Your parking reservation is " + verb + ".\n" +
      spotLabel(details.spot) + "\n" + dateText + "\n" + period + "\n" + LOCATION_KEY +
      (type === "confirmation" && calendarLink ? "\nPreview and add to my calendar: " + calendarLink : ""),
    message: frame(label, body)
  };
}

async function createReport(env, now = new Date()) {
  const days = nextWorkWeek(now);
  const start = days[0].date, end = days[4].date;
  const result = await env.DB.prepare(
    "SELECT booking_date AS date, spot, period, owner_name AS name FROM reservations " +
    "WHERE booking_date BETWEEN ? AND ? ORDER BY booking_date, spot"
  ).bind(start, end).all();
  const lookup = new Map();
  for (const row of result.results || []) {
    const prefix = row.date + "/" + row.spot + "/";
    const periods = !row.period || row.period === "full" ? ["am", "pm"] : [row.period];
    for (const period of periods) lookup.set(prefix + period, row.name || "Reserved");
  }
  const capacity = SPOTS.length * days.length * 2;
  const available = capacity - lookup.size;
  const summary = available + " of " + capacity + " half-day slots available";
  // One row per space and one column per weekday. Each cell describes availability.
  const cell = "border:1px solid " + LINE + ";padding:7px 2px;text-align:center;font-size:13px;line-height:1.25;";
  const openStyle = "background:#E4F2E7;color:" + GREEN + ";";
  const reservedStyle = "background:#E2E8F0;color:" + MUTED + ";";
  function availabilityCell(date, spot) {
    const am = !lookup.has(date + "/" + spot + "/am");
    const pm = !lookup.has(date + "/" + spot + "/pm");
    if (am === pm) {
      return '<td style="' + cell + (am ? openStyle : reservedStyle) +
        'font-weight:bold;padding:14px 2px;">' + (am ? "Available" : "Reserved") + '</td>';
    }
    const half = (period, open) => '<tr><td style="text-align:center;font-size:12px;line-height:1.25;padding:4px 1px;font-weight:bold;' +
      (open ? openStyle : reservedStyle) + '">' + period + (open ? "" : " reserved") + '</td></tr>';
    return '<td style="border:1px solid ' + LINE + ';padding:0;vertical-align:middle;">' +
      '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">' +
      half("AM", am) + half("PM", pm) + '</table></td>';
  }
  const headings = days.map(day => {
    const short = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "numeric", day: "numeric" })
      .format(new Date(day.date + "T00:00:00Z"));
    return '<th scope="col" style="' + cell + 'background:' + NAVY + ';color:#ffffff;">' +
      day.day.slice(0, 3) + '<br><span style="font-weight:normal;">' + short + '</span></th>';
  }).join("");
  const rows = SPOTS.map(spot => {
    const cells = days.map(day => availabilityCell(day.date, spot)).join("");
    return '<tr><th scope="row" style="' + cell + 'text-align:left;padding-left:5px;background:' + PALE +
      ';color:' + NAVY + ';">' + htmlEscape(spotLabel(spot)) + '</th>' + cells + '</tr>';
  }).join("");
  const body = '<table aria-label="Parking availability by space and weekday" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;table-layout:fixed;margin-top:12px;">' +
    '<thead><tr><th scope="col" style="' + cell + 'background:' + NAVY + ';color:#ffffff;">Space</th>' + headings +
    '</tr></thead><tbody>' + rows + '</tbody></table>' +
    '<p style="font-size:13px;line-height:1.5;color:' + MUTED + ';margin:10px 0 0;"><strong>Green</strong> = available · <strong>Gray</strong> = reserved. AM: 8 AM to noon · PM: noon to 5 PM.</p>';
  const text = days.map(day => dateLabel(day.date) + ": " + SPOTS.map(spot => spotLabel(spot) + " " +
    ["am", "pm"].map(period => (period === "am" ? "AM" : "PM") + ": " +
      (lookup.get(day.date + "/" + spot + "/" + period) || "Available")).join(", ")).join("; ")).join("\n");
  return {
    start, end, total: lookup.size, label: dateLabel(start) + " to " + dateLabel(end),
    subject: "Week of " + Number(start.slice(5, 7)) + "/" + Number(start.slice(8, 10)) + ": League Parking Details",
    text: summary + "\n\n" + text + "\n" + LOCATION_KEY + " AM: 8 AM–noon. PM: noon–5 PM.",
    message: frame("Weekly parking schedule", '<div style="font-size:20px;font-weight:bold;color:' + NAVY + ';">' +
      htmlEscape(summary) + '</div><div style="font-size:14px;color:' + MUTED + ';">' +
      htmlEscape(dateLabel(start) + " to " + dateLabel(end)) + '</div>' +
      body + '<p style="font-size:13px;color:' + MUTED + ';margin:8px 0 0;">' + LOCATION_KEY + ' Availability may change.</p>')
  };
}

const SENDER = "parking@leaguewiapps.com";
const TEST_RECIPIENT = "eeagon@lwm-info.org";
const WEEKLY_RECIPIENT = "leaguesquared@lwm-info.org";

export function isValidEmailAddress(value) {
  const email = String(value || "").trim().toLowerCase();
  return email.length <= 254 &&
    /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(email);
}

function staffRecipient(recipient, env) {
  const value = String(recipient || "").trim().toLowerCase();
  const domain = value.slice(value.lastIndexOf("@") + 1);
  return isValidEmailAddress(value) &&
    [String(env.STAFF_EMAIL_DOMAIN || "lwm-info.org").trim().toLowerCase(), "lwmmi.org"].includes(domain);
}

async function submitDispatcher(env, recipient, report, recipientType = "staff") {
  const value = String(recipient || "").trim().toLowerCase();
  const allowed = recipientType === "reservation"
    ? isValidEmailAddress(value)
    : staffRecipient(value, env);
  if (!allowed) {
    throw new Error(recipientType === "reservation" ? "Invalid reservation email recipient." : "Invalid staff email recipient.");
  }
  if (typeof env.EMAIL?.send !== "function") throw new Error("Cloudflare EMAIL binding is not configured.");
  const result = await env.EMAIL.send({
    from: { email: SENDER, name: "League Parking" },
    to: value,
    subject: report.subject,
    html: report.message,
    ...(report.attachments ? { attachments: report.attachments } : {}),
    text: report.text + "\n\nOpen parking reservations: " + APP
  });
  if (!result?.messageId) throw new Error("Cloudflare did not return a message ID.");
  return result.messageId;
}

export async function sendReservationNotice(env, recipient, details) {
  if (env.PARKING_EMAIL_ENABLED !== "true") return { submitted: false, disabled: true };
  if (!recipient || String(recipient).endsWith("@parking.invalid")) {
    return { submitted: false, skipped: true };
  }
  const report = buildReservationNotice(details.type, details);
  if (details.type === "confirmation" && details.calendarEvents?.length) {
    report.text += "\nYour calendar file is attached (.ics).";
    report.attachments = [{
      content: btoa(Array.from(new TextEncoder().encode(reservationCalendar({ spot: details.spot, period: details.period, events: details.calendarEvents })), byte => String.fromCharCode(byte)).join("")),
      filename: "league-parking.ics", type: "text/calendar", disposition: "attachment"
    }];
  }
  const messageId = await submitDispatcher(env, recipient, report, "reservation");
  return { submitted: true, deliveryConfirmed: false, messageId };
}

function testNotice(type, report) {
  if (type === "weekly") {
    return {
      label: "TEST · " + report.label,
      subject: "TEST: " + report.subject,
      message: "<p><strong>This is a test message. The staff distribution list will not receive it.</strong></p>" +
        report.message,
      text: "TEST: The staff distribution list will not receive this message.\n\n" + report.text
    };
  }
  const date = nextWorkWeek()[0].date;
  const details = {
    ownerName: "Parking Reservation Test",
    spot: 42,
    dates: [date],
    type
  };
  const notice = buildReservationNotice(type, details);
  return {
    label: "TEST · " + notice.label,
    subject: "TEST: " + notice.subject,
    message: "<p><strong>This is a test message. No reservation was created or changed.</strong></p>" +
      notice.message,
    text: "TEST: No reservation was created or changed.\n\n" + notice.text
  };
}

export async function sendParkingEmail(env, type = "weekly") {
  if (!["weekly", "confirmation", "cancellation"].includes(type)) {
    throw new Error("Choose weekly, confirmation, or cancellation for the test email.");
  }
  const recipient = TEST_RECIPIENT;
  const report = type === "weekly" ? await createReport(env) : null;
  const test = testNotice(type, report);
  const messageId = await submitDispatcher(env, recipient, test);
  return {
    submitted: true,
    deliveryConfirmed: false,
    messageId,
    to: recipient,
    type,
    subject: test.subject,
    label: test.label
  };
}

export async function scheduledParkingEmail(controller, env) {
  const parts = localParts(new Date(controller.scheduledTime));
  if (parts.weekday !== "Sun" || Number(parts.hour) !== 18) return;
  // Do not broadcast until all three test messages have been reviewed.
  if (env.PARKING_WEEKLY_EMAIL_ENABLED !== "true") return;

  const report = await createReport(env, new Date(controller.scheduledTime));
  await env.DB.prepare(
    "CREATE TABLE IF NOT EXISTS weekly_email_log " +
    "(week_start TEXT PRIMARY KEY, created_at TEXT NOT NULL)"
  ).run();
  const claim = await env.DB.prepare(
    "INSERT OR IGNORE INTO weekly_email_log (week_start, created_at) VALUES (?, ?)"
  ).bind(report.start, new Date().toISOString()).run();
  if (!claim.meta?.changes) return;

  try {
    await submitDispatcher(env, WEEKLY_RECIPIENT, report);
  } catch (error) {
    await env.DB.prepare("DELETE FROM weekly_email_log WHERE week_start = ?")
      .bind(report.start).run();
    throw error;
  }
}

export async function weeklyPreview(now = new Date()) {
  const days = nextWorkWeek(now);
  const samples = [
    { date: days[0].date, spot: 18, period: "full", name: "Sample reservation" },
    { date: days[0].date, spot: 42, period: "am", name: "Sample reservation" },
    { date: days[2].date, spot: 44, period: "pm", name: "Sample reservation" },
    { date: days[3].date, spot: 19, period: "full", name: "Sample reservation" }
  ];
  const report = await createReport({ DB: { prepare() {
    return { bind() { return this; }, async all() { return { results: samples }; } };
  } } }, now);
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Weekly parking email preview</title></head><body style="margin:0;">' +
    '<p style="margin:0;padding:12px;background:#19286B;color:#fff;font:16px Arial,sans-serif;text-align:center;">Weekly email preview · Sample data only · No email sent</p>' +
    report.message + '</body></html>';
}
