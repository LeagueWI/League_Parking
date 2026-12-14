// Parking reservation email dispatch through Cloudflare Email Sending.
// Individual and weekly production delivery are separately gated.
const ZONE = "America/Chicago";
const SPOTS = [18, 19, 20, 42, 44];
const APP = "https://lwm-parking-reservations.eeagon.workers.dev";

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
  const offset = (8 - first.getUTCDay()) % 7 || 7;
  first.setUTCDate(first.getUTCDate() + offset);
  return Array.from({ length: 5 }, (_, index) => {
    const date = new Date(first);
    date.setUTCDate(first.getUTCDate() + index);
    return {
      date: iso(date),
      day: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"][index]
    };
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
  const number = Number(spot);
  const level = number === 44 ? "P3" : "P2";
  return level + " · Space " + number;
}

const LOCATION_KEY = "P2 is Parking Level 2. P3 is Parking Level 3, one level below P2.";

async function createReport(env, now = new Date()) {
  const days = nextWorkWeek(now);
  const start = days[0].date;
  const end = days[4].date;
  const result = await env.DB.prepare(
    "SELECT booking_date AS date, spot, owner_name AS name FROM reservations " +
    "WHERE booking_date BETWEEN ? AND ? ORDER BY booking_date, spot"
  ).bind(start, end).all();

  const lookup = new Map();
  for (const reservation of result.results || []) {
    const key = reservation.date + "/" + reservation.spot;
    if (lookup.has(key)) throw new Error("Duplicate parking reservation: " + key);
    lookup.set(key, reservation.name || "Reserved");
  }

  const cellStyle = "padding:12px 10px;border:1px solid #dce5e8;text-align:left;vertical-align:top;";
  const rows = days.map((day, index) => {
    const cells = SPOTS.map((spot) => {
      const name = lookup.get(day.date + "/" + spot);
      return "<td style=\"" + cellStyle + (name ? "color:#233845;" : "color:#386657;") + "\">" +
        htmlEscape(name || "Available") + "</td>";
    }).join("");
    return "<tr style=\"background:" + (index % 2 ? "#f3f7f6" : "#ffffff") + ";\">" +
      "<th scope=\"row\" style=\"" + cellStyle + "font-weight:normal;white-space:nowrap;\">" +
      htmlEscape(day.day + ", " + dateLabel(day.date)) + "</th>" + cells + "</tr>";
  }).join("");

  const capacity = SPOTS.length * days.length;
  const summary = lookup.size === 0
    ? "No reservations this week. All " + capacity + " spaces are available."
    : lookup.size + " reserved · " + (capacity - lookup.size) + " available";
  const headers = ["Date", ...SPOTS.map(spotLabel)].map((label) =>
    "<th scope=\"col\" style=\"" + cellStyle + "background:#173b50;color:#ffffff;font-weight:bold;\">" +
    htmlEscape(label) + "</th>"
  ).join("");

  return {
    start,
    end,
    total: lookup.size,
    label: dateLabel(start) + " – " + dateLabel(end),
    text: summary + "\n\n" + days.map(day => dateLabel(day.date) + ": " + SPOTS.map(spot => spotLabel(spot) + ": " + (lookup.get(day.date + "/" + spot) || "Available")).join("; ")).join("\n") + "\n\nFull-day reservations. Availability may change.",
    subject: "Week of " + Number(start.slice(5, 7)) + "/" + Number(start.slice(8, 10)) +
      ": League Parking Details",
    message: "<div style=\"font-family:Arial,Helvetica,sans-serif;color:#233845;\">" +
      "<p style=\"margin:0 0 16px;font-size:15px;\"><strong>" + htmlEscape(summary) + "</strong></p>" +
      "<table cellpadding=\"0\" cellspacing=\"0\" style=\"width:100%;border-collapse:collapse;font-size:14px;line-height:1.4;\">" +
      "<thead><tr>" + headers + "</tr></thead><tbody>" + rows + "</tbody></table>" +
      "<p style=\"margin:14px 0 0;font-size:12px;color:#687783;\">" +
      "Full-day reservations. " + LOCATION_KEY + " Availability may change; check the parking app for the latest schedule.</p></div>"
  };
}

export function buildReservationNotice(type, details) {
  const dates = details.dates || [];
  const recurring = dates.length > 1;
  const stateText = type === "confirmation" ? "confirmed" : "canceled";
  const label = type === "confirmation" ? "Reservation confirmation" : "Cancellation notice";
  const subject = type === "confirmation"
    ? (recurring ? "Recurring parking reservation confirmed" : "Parking reservation confirmed")
    : (recurring ? "Recurring parking reservation canceled" : "Parking reservation canceled");
  const dayNames = [...new Set(dates.map((date) =>
    new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "long" })
      .format(new Date(date + "T00:00:00Z"))
  ))];
  const first = dates.length ? dateLabel(dates[0]) : "";
  const last = dates.length ? dateLabel(dates[dates.length - 1]) : "";
  const countLine = recurring
    ? "<p>" + dates.length + " full-day dates are included, between " + htmlEscape(first) +
      " and " + htmlEscape(last) + ". Repeat days: " + htmlEscape(dayNames.join(", ")) + ".</p>"
    : "<p>Date: " + htmlEscape(first) + " (full day).</p>";
  const greeting = details.ownerName ? "<p>Hello " + htmlEscape(details.ownerName) + ",</p>" : "";
  const verb = type === "confirmation" ? "is " + stateText : "has been " + stateText;

  return {
    label,
    text: (details.ownerName ? "Hello " + details.ownerName + ",\n\n" : "") + "Your parking reservation " + verb + ".\n" + spotLabel(details.spot) + "\n" + dates.map(dateLabel).join("\n") + "\nFull-day reservations.",
    subject: subject + ": " + spotLabel(details.spot),
    message: "<div style=\"font-family:Arial,Helvetica,sans-serif;color:#233845;line-height:1.5;\">" +
      greeting + "<p>Your parking reservation " + verb + ".</p>" +
      "<p><strong>" + htmlEscape(spotLabel(details.spot)) + "</strong></p>" +
      countLine +
      "<p style=\"font-size:12px;color:#687783;\">" + LOCATION_KEY + "</p>" +
      "<p>View the current schedule or manage reservations in the parking app.</p></div>"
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
    html: report.message + '<p><a href="' + APP + '">Open parking reservations</a></p>',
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
