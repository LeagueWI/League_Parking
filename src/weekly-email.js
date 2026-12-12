// Parking reservation email dispatch through the Jotform email dispatcher.
// The schedule and reservation notices remain off until PARKING_EMAIL_ENABLED is true.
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
  if (Number(spot) === 42) return "Parking Level 2, Space 42";
  if (Number(spot) === 44) return "Parking Level 3, Space 44";
  return "Space " + Number(spot);
}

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
    subject: "Week of " + Number(start.slice(5, 7)) + "/" + Number(start.slice(8, 10)) +
      ": League Parking Details",
    message: "<div style=\"font-family:Arial,Helvetica,sans-serif;color:#233845;\">" +
      "<p style=\"margin:0 0 16px;font-size:15px;\"><strong>" + htmlEscape(summary) + "</strong></p>" +
      "<table cellpadding=\"0\" cellspacing=\"0\" style=\"width:100%;border-collapse:collapse;font-size:14px;line-height:1.4;\">" +
      "<thead><tr>" + headers + "</tr></thead><tbody>" + rows + "</tbody></table>" +
      "<p style=\"margin:14px 0 0;font-size:12px;color:#687783;\">" +
      "Full-day reservations. Availability may change; check the parking app for the latest schedule.</p></div>"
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
    subject: subject + ": " + spotLabel(details.spot),
    message: "<div style=\"font-family:Arial,Helvetica,sans-serif;color:#233845;line-height:1.5;\">" +
      greeting + "<p>Your parking reservation " + verb + ".</p>" +
      "<p><strong>" + htmlEscape(spotLabel(details.spot)) + "</strong></p>" +
      countLine +
      "<p>View the current schedule or manage reservations in the parking app.</p></div>"
  };
}

async function jotformQuestions(env) {
  const url = new URL("https://api.jotform.com/form/" +
    encodeURIComponent(env.JOTFORM_FORM_ID) + "/questions");
  url.searchParams.set("apiKey", env.JOTFORM_API_KEY);
  const response = await fetch(url);
  if (!response.ok) throw new Error("Jotform question lookup failed: " + response.status);
  const body = await response.json();
  const questions = Object.values(body.content || []);
  const map = Object.fromEntries(questions
    .filter((question) => question.name && question.qid)
    .map((question) => [question.name, question.qid]));
  for (const name of ["recipientEmail", "reportingWeek", "emailSubject", "emailMessage", "emailType"]) {
    if (!map[name]) throw new Error("Jotform dispatcher is missing the " + name + " field.");
  }
  return map;
}

async function submitDispatcher(env, recipient, report, emailType) {
  if (!env.JOTFORM_API_KEY || !env.JOTFORM_FORM_ID) {
    throw new Error("Jotform dispatcher is not configured.");
  }
  const questions = await jotformQuestions(env);
  const fields = {
    recipientEmail: recipient,
    reportingWeek: report.label,
    emailSubject: report.subject,
    emailMessage: report.message,
    emailType
  };
  const body = new URLSearchParams();
  for (const [name, value] of Object.entries(fields)) {
    body.set("q" + questions[name] + "_" + name, String(value));
  }
  body.set("formID", String(env.JOTFORM_FORM_ID));
  body.set("simple_spc", env.JOTFORM_FORM_ID + "-" + env.JOTFORM_FORM_ID);
  body.set("website", "");
  const response = await fetch(
    "https://submit.jotform.com/submit/" + encodeURIComponent(env.JOTFORM_FORM_ID) + "/",
    {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded;charset=UTF-8" },
      body,
      redirect: "manual"
    }
  );
  if (response.status < 200 || response.status >= 400) {
    throw new Error("Jotform submission failed: " + response.status);
  }
  return response.status;
}

export async function sendReservationNotice(env, recipient, details) {
  if (env.PARKING_EMAIL_ENABLED !== "true") return { submitted: false, disabled: true };
  if (!recipient || String(recipient).endsWith("@parking.invalid")) {
    return { submitted: false, skipped: true };
  }
  const report = buildReservationNotice(details.type, details);
  const status = await submitDispatcher(env, recipient, report, details.type);
  return { submitted: true, deliveryConfirmed: false, status };
}

function testNotice(type, report) {
  if (type === "weekly") {
    return {
      label: "TEST · " + report.label,
      subject: "TEST: " + report.subject,
      message: "<p><strong>This is a test message. The staff distribution list will not receive it.</strong></p>" +
        report.message,
      emailType: "test_weekly"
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
    emailType: "test_" + type
  };
}

export async function sendParkingEmail(env, type = "weekly") {
  if (!["weekly", "confirmation", "cancellation"].includes(type)) {
    throw new Error("Choose weekly, confirmation, or cancellation for the test email.");
  }
  const recipient = "eeagon@lwm-info.org";
  const report = await createReport(env);
  const test = testNotice(type, report);
  const status = await submitDispatcher(env, recipient, test, test.emailType);
  return {
    submitted: true,
    deliveryConfirmed: false,
    status,
    to: recipient,
    type,
    subject: test.subject,
    label: test.label
  };
}

export async function scheduledParkingEmail(controller, env) {
  const parts = localParts(new Date(controller.scheduledTime));
  if (parts.weekday !== "Sun" || Number(parts.hour) !== 18) return;
  // Keep this false until the weekly, confirmation, and cancellation test emails are approved.
  if (env.PARKING_EMAIL_ENABLED !== "true") return;

  const report = await createReport(env);
  await env.DB.prepare(
    "CREATE TABLE IF NOT EXISTS weekly_email_log " +
    "(week_start TEXT PRIMARY KEY, created_at TEXT NOT NULL)"
  ).run();
  const claim = await env.DB.prepare(
    "INSERT OR IGNORE INTO weekly_email_log (week_start, created_at) VALUES (?, ?)"
  ).bind(report.start, new Date().toISOString()).run();
  if (!claim.meta?.changes) return;

  try {
    // The Jotform condition routes emailType=weekly to the staff distribution list.
    // The autoresponder sends one copy to the shared parking mailbox.
    await submitDispatcher(env, "leaguesquared@lwm-info.org", report, "weekly");
  } catch (error) {
    await env.DB.prepare("DELETE FROM weekly_email_log WHERE week_start = ?")
      .bind(report.start).run();
    throw error;
  }
}
