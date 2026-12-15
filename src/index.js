import { calendarPath, calendarPreview, reservationCalendar } from "./calendar.js";
import { isValidEmailAddress, sendParkingEmail, scheduledParkingEmail, sendReservationNotice, weeklyPreview } from "./weekly-email.js";
import { currentDateInTimeZone, dateRange, isValidDate, isValidSpot, RESERVATION_PERIODS } from "./booking-rules.js";

const MAX_QUERY_DAYS = 93;

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
  });
}

function errorJson(message, status = 400, extra = {}) {
  return json({ error: message, ...extra }, status);
}

function isSameOriginMutation(request) {
  const origin = request.headers.get("Origin");
  return origin && origin === new URL(request.url).origin &&
    (request.headers.get("Content-Type") || "").toLowerCase().startsWith("application/json");
}

async function readJson(request) {
  try { return await request.json(); } catch { return null; }
}

function daysBetween(start, end) {
  return Math.floor((Date.parse(end + "T00:00:00Z") - Date.parse(start + "T00:00:00Z")) / 86_400_000) + 1;
}

async function trySendNotice(env, recipient, details) {
  try {
    return await sendReservationNotice(env, recipient, details);
  } catch (error) {
    console.error("Parking email submission failed", error);
    return { submitted: false, failed: true };
  }
}

async function listReservations(url, env) {
  const start = url.searchParams.get("start");
  const end = url.searchParams.get("end");
  if (!isValidDate(start) || !isValidDate(end) || end < start || daysBetween(start, end) > MAX_QUERY_DAYS) {
    return errorJson("Choose a valid date range of 93 days or fewer.");
  }
  const result = await env.DB.prepare(
    "SELECT id, series_id AS seriesId, spot, period, booking_date AS date, owner_email AS ownerEmail, owner_name AS ownerName " +
    "FROM reservations WHERE booking_date >= ? AND booking_date <= ? ORDER BY booking_date, spot"
  ).bind(start, end).all();
  const reservations = (result.results || []).map((row) => ({
    id: row.id,
    seriesId: row.seriesId,
    spot: row.spot,
    period: row.period || "full",
    date: row.date,
    ownerName: row.ownerName,
    ownerEmail: null,
    own: false
  }));
  return json({ reservations, timeZone: env.APP_TIME_ZONE || "America/Chicago" });
}

async function createReservation(request, env) {
  if (!isSameOriginMutation(request)) return errorJson("The request could not be verified.", 403);
  const body = await readJson(request);
  if (!body || !isValidSpot(body.spot)) return errorJson("Choose P2 · Space 18, P2 · Space 19, P2 · Space 20, P2 · Space 42, or P3 · Space 44.");
  const spot = Number(body.spot);
  const period = body.period === undefined ? "full" : body.period;
  if (!RESERVATION_PERIODS.includes(period)) return errorJson("Choose a valid reservation period.");
  const ownerName = String(body.ownerName || "").trim().replace(/\s+/g, " ");
  if (!ownerName || ownerName.length > 80) return errorJson("Enter your name (80 characters or fewer).");
  const ownerEmail = String(body.ownerEmail || "").trim().toLowerCase();
  if (!isValidEmailAddress(ownerEmail)) {
    return errorJson("Enter a valid email address.");
  }

  const start = String(body.startDate || "");
  const end = String(body.endDate || start);
  const weekdays = body.weekdays === undefined || body.weekdays === null ? null : body.weekdays;
  if (weekdays !== null && (!Array.isArray(weekdays) || weekdays.length > 7)) return errorJson("Choose valid repeat days.");
  let dates;
  try { dates = dateRange(start, end, weekdays); } catch (error) { return errorJson(error.message); }

  const today = currentDateInTimeZone(env.APP_TIME_ZONE || "America/Chicago");
  if (start < today) return errorJson("Reservations must start today or later.");
  if (end < today) return errorJson("The end date must be today or later.");

  const occupied = await env.DB.prepare(
    "SELECT booking_date AS date FROM reservations WHERE spot = ? AND booking_date BETWEEN ? AND ? " +
    "AND (period = ? OR period = 'full' OR ? = 'full') ORDER BY booking_date"
  ).bind(spot, start, end, period, period).all();
  const requested = new Set(dates);
  const conflicts = [...new Set((occupied.results || []).map(row => row.date).filter(date => requested.has(date)))];
  if (conflicts.length) return errorJson("Some dates for that space are already reserved.", 409, { conflicts });

  const seriesId = weekdays === null ? null : crypto.randomUUID();
  const statements = [];
  if (seriesId) {
    statements.push(env.DB.prepare(
      "INSERT INTO recurring_series (id, owner_email, owner_name, spot, starts_on, ends_on, weekdays, period) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
    ).bind(seriesId, ownerEmail, ownerName, spot, start, end, JSON.stringify([...new Set(weekdays)].sort()), period));
  }
  const calendarEvents = dates.map(date => ({ id: crypto.randomUUID(), date }));
  for (const event of calendarEvents) {
    const { id, date } = event;
    statements.push(env.DB.prepare(
      "INSERT INTO reservations (id, series_id, spot, booking_date, owner_email, owner_name, period) VALUES (?, ?, ?, ?, ?, ?, ?)"
    ).bind(id, seriesId, spot, date, ownerEmail, ownerName, period));
  }
  try {
    await env.DB.batch(statements);
  } catch (error) {
    if (/unique constraint|reservation overlap/i.test(String(error?.message || ""))) {
      return errorJson("A reservation was made for this space while you were submitting. Refresh the schedule and choose another date.", 409);
    }
    throw error;
  }
  const emailNotice = await trySendNotice(env, ownerEmail, {
    type: "confirmation", ownerName, spot, period, dates, calendarEvents, seriesId
  });
  return json({
    calendar: reservationCalendar({ spot, period, events: calendarEvents }),
    calendarUrl: calendarPath(seriesId || calendarEvents[0].id, Boolean(seriesId)),
    saved: dates.length,
    spot,
    period,
    startDate: start,
    endDate: end,
    seriesId,
    message: weekdays === null ? "Your reservation is confirmed." : "Your recurring reservations are confirmed.",
    emailNoticeSubmitted: Boolean(emailNotice.submitted),
    emailNoticeFailed: Boolean(emailNotice.failed)
  }, 201);
}

async function cancelReservation(request, id, env) {
  if (!isSameOriginMutation(request)) return errorJson("The request could not be verified.", 403);
  const reservation = await env.DB.prepare(
    "SELECT id, series_id AS seriesId, owner_email AS ownerEmail, owner_name AS ownerName, spot, period, booking_date AS bookingDate FROM reservations WHERE id = ?"
  ).bind(id).first();
  if (!reservation) return errorJson("That reservation is no longer active.", 404);
  await env.DB.prepare("DELETE FROM reservations WHERE id = ?").bind(id).run();
  if (reservation.seriesId) {
    await env.DB.prepare(
      "DELETE FROM recurring_series WHERE id = ? AND NOT EXISTS (SELECT 1 FROM reservations WHERE series_id = ?)"
    ).bind(reservation.seriesId, reservation.seriesId).run();
  }
  const emailNotice = await trySendNotice(env, reservation.ownerEmail, {
    type: "cancellation", ownerName: reservation.ownerName, spot: reservation.spot,
    period: reservation.period, dates: [reservation.bookingDate]
  });
  return json({
    cancelled: true,
    emailNoticeSubmitted: Boolean(emailNotice.submitted),
    emailNoticeFailed: Boolean(emailNotice.failed)
  });
}

async function cancelSeries(request, id, env) {
  if (!isSameOriginMutation(request)) return errorJson("The request could not be verified.", 403);
  const series = await env.DB.prepare(
    "SELECT id, owner_email AS ownerEmail, owner_name AS ownerName, spot, period FROM recurring_series WHERE id = ?"
  ).bind(id).first();
  if (!series) return errorJson("That recurring reservation is no longer active.", 404);
  const dateRows = await env.DB.prepare(
    "SELECT booking_date AS bookingDate FROM reservations WHERE series_id = ? ORDER BY booking_date"
  ).bind(id).all();
  const dates = (dateRows.results || []).map((row) => row.bookingDate);
  const count = dates.length;
  await env.DB.batch([
    env.DB.prepare("DELETE FROM reservations WHERE series_id = ?").bind(id),
    env.DB.prepare("DELETE FROM recurring_series WHERE id = ?").bind(id)
  ]);
  const emailNotice = await trySendNotice(env, series.ownerEmail, {
    type: "cancellation", ownerName: series.ownerName, spot: series.spot, period: series.period, dates
  });
  return json({
    cancelled: true,
    count,
    emailNoticeSubmitted: Boolean(emailNotice.submitted),
    emailNoticeFailed: Boolean(emailNotice.failed)
  });
}

function matchRoute(pathname, expression) {
  const match = pathname.match(expression);
  return match ? decodeURIComponent(match[1]) : null;
}

async function serveCalendar(env, kind, id, download) {
  if (!/^[a-zA-Z0-9-]{1,80}$/.test(id)) return errorJson("Calendar not found.", 404);
  const column = kind === "series" ? "series_id" : "id";
  const result = await env.DB.prepare(
    "SELECT id, spot, period, booking_date AS date FROM reservations WHERE " + column + " = ? ORDER BY booking_date"
  ).bind(id).all();
  const rows = result.results || [];
  if (!rows.length) return errorJson("This reservation is no longer active.", 404);
  const details = { spot: rows[0].spot, period: rows[0].period || "full", events: rows.map(({ id, date }) => ({ id, date })) };
  const headers = { "cache-control": "no-store", "x-content-type-options": "nosniff" };
  if (download) return new Response(reservationCalendar(details), { headers: { ...headers,
    "content-type": "text/calendar; charset=utf-8", "content-disposition": 'attachment; filename="league-parking.ics"' } });
  return new Response(calendarPreview(details, calendarPath(id, kind === "series")), { headers: { ...headers,
    "content-type": "text/html; charset=utf-8", "referrer-policy": "no-referrer" } });
}

export default {
  scheduled: scheduledParkingEmail,
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(request);
    try {
      const calendarMatch = url.pathname.match(/^\/api\/calendar\/(reservation|series)\/([^/]+)(\/download)?$/);
      if (request.method === "GET" && calendarMatch) {
        return serveCalendar(env, calendarMatch[1], calendarMatch[2], Boolean(calendarMatch[3]));
      }
      if (request.method === "GET" && url.pathname === "/api/preview/weekly") {
        return new Response(await weeklyPreview(), { headers: {
          "content-type": "text/html; charset=utf-8", "cache-control": "no-store",
          "x-content-type-options": "nosniff"
        } });
      }
      if (url.pathname === "/api/internal/test-parking-email") {
        if (request.method !== "POST") return errorJson("Method not allowed.", 405);
        const expected = String(env.PARKING_EMAIL_TEST_TOKEN || "");
        const actual = String(request.headers.get("Authorization") || "");
        if (!expected || actual !== "Bearer " + expected) return errorJson("Unauthorized.", 401);
        const body = await readJson(request) || {};
        const type = String(body.type || "weekly");
        if (!["weekly", "confirmation", "cancellation"].includes(type)) {
          return errorJson("Choose weekly, confirmation, or cancellation for the test email.");
        }
        const result = await sendParkingEmail(env, type);
        return json(result);
      }
      if (request.method === "GET" && url.pathname === "/api/session") {
        return json({
          authenticationRequired: false,
          emailNotificationsEnabled: env.PARKING_EMAIL_ENABLED === "true"
        });
      }
      if (request.method === "GET" && url.pathname === "/api/reservations") return listReservations(url, env);
      if (request.method === "POST" && url.pathname === "/api/reservations") return createReservation(request, env);
      const reservationId = matchRoute(url.pathname, /^\/api\/reservations\/([^/]+)$/);
      if (request.method === "DELETE" && reservationId) return cancelReservation(request, reservationId, env);
      const seriesId = matchRoute(url.pathname, /^\/api\/series\/([^/]+)$/);
      if (request.method === "DELETE" && seriesId) return cancelSeries(request, seriesId, env);
      return errorJson("Not found.", 404);
    } catch (error) {
      if (error instanceof Response) return error;
      console.error("Parking reservation request failed", error);
      return errorJson("The request could not be completed. Try again.", 500);
    }
  }
};
