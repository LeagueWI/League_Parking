const spots = [18, 19, 20, 42, 44];
const spotLabels = Object.freeze({
  18: "P2 · Space 18",
  19: "P2 · Space 19",
  20: "P2 · Space 20",
  42: "P2 · Space 42",
  44: "P3 · Space 44"
});
const spotLabel = (spot) => spotLabels[Number(spot)] || "Space " + spot;
const state = {
  currentMonth: new Date(new Date().getFullYear(), new Date().getMonth(), 1),
  reservations: [],
  selectedDate: null,
  mode: "single"
};

const el = (id) => document.getElementById(id);
const form = el("booking-form");
const notice = el("notice");
const monthLabel = el("month-label");
const scheduleBody = el("schedule-body");
const submitButton = el("submit-button");

function toIsoDate(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return year + "-" + month + "-" + day;
}

function parseDate(value) {
  const parts = value.split("-").map(Number);
  return new Date(parts[0], parts[1] - 1, parts[2]);
}

function formatMonth(date) {
  return new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric" }).format(date);
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;"
  })[character]);
}

function showNotice(message, isError = false) {
  notice.textContent = message;
  notice.classList.toggle("is-error", isError);
  notice.hidden = false;
  notice.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

function clearNotice() {
  notice.hidden = true;
  notice.classList.remove("is-error");
  notice.textContent = "";
}

async function api(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: { ...(options.body ? { "content-type": "application/json" } : {}), ...(options.headers || {}) },
    credentials: "same-origin"
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.error || "The request could not be completed.");
    error.status = response.status;
    error.data = data;
    throw error;
  }
  return data;
}

async function loadReservations() {
  const year = state.currentMonth.getFullYear();
  const month = state.currentMonth.getMonth();
  const first = new Date(year, month, 1);
  const last = new Date(year, month + 1, 0);
  monthLabel.textContent = formatMonth(first);
  const data = await api("/api/reservations?start=" + toIsoDate(first) + "&end=" + toIsoDate(last));
  state.reservations = data.reservations;
  renderSchedule(first, last);
  renderParkingMap();
}


const periodLabels = { full: "Full day", am: "Morning", pm: "Afternoon" };
function bookingsFor(date, spot) {
  return state.reservations.filter(r => r.date === date && Number(r.spot) === Number(spot));
}
function matchesPeriod(booking, period) {
  const actual = booking.period || "full";
  return period === "full" || actual === "full" || actual === period;
}
function renderParkingMap() {
  const date = state.selectedDate;
  const period = el("map-period").value;
  for (const spot of spots) {
    const button = document.querySelector('[data-map-spot="' + spot + '"]');
    const bookings = bookingsFor(date, spot);
    const matching = bookings.filter(r => matchesPeriod(r, period));
    const partial = period === "full" && matching.length > 0 && !matching.some(r => (r.period || "full") === "full");
    const status = partial
      ? ["am", "pm"].map(p => (p === "am" ? "AM" : "PM") + (bookings.some(r => matchesPeriod(r, p)) ? " reserved" : " available")).join(" · ")
      : matching.length ? "Reserved" : "Available";
    button.classList.toggle("is-reserved", matching.length > 0 && !partial);
    button.classList.toggle("is-partial", partial);
    button.classList.toggle("is-available", matching.length === 0);
    button.dataset.bookingId = !partial && matching.length ? matching[0].id : "";
    button.dataset.seriesId = !partial && matching.length ? matching[0].seriesId || "" : "";
    button.dataset.partial = String(partial);
    button.dataset.bookingName = !partial && matching.length ? matching[0].ownerName : "";
    button.querySelector(".parking-status").textContent = status;
    button.setAttribute("aria-label", spotLabel(spot) + ", " + periodLabels[period] + ": " + status +
      (partial ? ". Select a half day to manage." : matching.length ? ". Select to cancel." : ". Select to reserve."));
  }
}

async function changeMapDate(date) {
  if (!date) return;
  state.selectedDate = date;
  const selected = parseDate(date);
  if (selected.getFullYear() !== state.currentMonth.getFullYear() || selected.getMonth() !== state.currentMonth.getMonth()) {
    state.currentMonth = new Date(selected.getFullYear(), selected.getMonth(), 1);
    await loadReservations();
  } else {
    renderParkingMap();
  }
}

async function clickMapSpot(event) {
  const button = event.target.closest("[data-map-spot]");
  if (!button) return;
  const spot = Number(button.dataset.mapSpot);
  const date = state.selectedDate;
  if (button.dataset.partial === "true") {
    el("map-period").focus();
    showNotice("This space has a half-day reservation. Choose Morning or Afternoon above to view or manage it.");
    return;
  }
  if (button.dataset.bookingId) {
    const name = button.dataset.bookingName || "another user";
    if (button.dataset.seriesId) {
      const action = window.prompt(spotLabel(spot) + " is reserved by " + name + ". Enter 1 to cancel only " + date + ", or 2 to cancel the entire recurring series. Select Cancel to keep the booking.");
      if (action === "1") await cancelOne(button.dataset.bookingId, spot);
      else if (action === "2") await cancelSeries(button.dataset.seriesId, spot);
    } else {
      await cancelOne(button.dataset.bookingId);
    }
    return;
  }
  if (date < toIsoDate(new Date())) {
    showNotice("Past dates cannot be reserved.", true);
    return;
  }
  setSelectedDate(date, spot, el("map-period").value);
}

function renderSchedule(first, last) {
  const today = toIsoDate(new Date());
  const rows = [];
  for (let day = 1; day <= last.getDate(); day += 1) {
    const date = new Date(first.getFullYear(), first.getMonth(), day);
    const iso = toIsoDate(date);
    const label = new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric" }).format(date);
    const isToday = iso === today;
    const cells = spots.map((spot) => {
      const bookings = bookingsFor(iso, spot);
      const full = bookings.find(r => (r.period || "full") === "full");
      const periods = full ? ["full"] : ["am", "pm"];
      const content = periods.map(period => {
        const booking = full || bookings.find(r => r.period === period);
        const title = periodLabels[period];
        if (!booking) {
          const disabled = iso < today ? ' disabled title="Past dates cannot be reserved"' : "";
          return '<button type="button" class="reserve-button"' + disabled + ' data-reserve-date="' + iso +
            '" data-reserve-spot="' + spot + '" data-period="' + period + '">' + title + (iso < today ? " · Past" : " · Reserve") + '</button>';
        }
        let actions = '<a class="calendar-action" target="_blank" rel="noopener" href="/api/calendar/reservation/' + encodeURIComponent(booking.id) + '">Calendar</a>' +
          '<button type="button" class="cancel-button" data-cancel-id="' + escapeHtml(booking.id) +
          '" data-cancel-spot="' + spot + '">Cancel date</button>';
        if (booking.seriesId) actions += '<a class="calendar-action" target="_blank" rel="noopener" href="/api/calendar/series/' + encodeURIComponent(booking.seriesId) + '">Series calendar</a>' +
          '<button type="button" class="cancel-button" data-cancel-series="' +
          escapeHtml(booking.seriesId) + '" data-cancel-spot="' + spot + '">Series</button>';
        return '<div class="reservation-chip"><span><strong>' + title + '</strong> · ' + escapeHtml(booking.ownerName) +
          '</span><span class="booking-actions">' + actions + '</span></div>';
      }).join("");
      return '<td><div class="slot-stack">' + content + '</div></td>';
    }).join("");
    rows.push("<tr><td class=\"date-cell\">" + label + (isToday ? "<small>Today</small>" : "") + "</td>" + cells + "</tr>");
  }
  scheduleBody.innerHTML = rows.join("");
}

function setMode(mode) {
  state.mode = mode;
  document.querySelectorAll(".mode-button").forEach((button) => {
    const selected = button.dataset.mode === mode;
    button.classList.toggle("is-selected", selected);
    button.setAttribute("aria-pressed", String(selected));
  });
  const weekly = mode === "weekly";
  el("weekday-field").hidden = !weekly;
  el("end-field").hidden = !weekly;
  el("end-date").required = weekly;
  el("start-label").textContent = weekly ? "First date" : "Date";
  submitButton.textContent = weekly ? "Reserve recurring dates" : "Reserve space";
}

function setSelectedDate(date, spot, period = "full") {
  el("start-date").value = date;
  el("spot").value = String(spot);
  el("booking-period").value = period;
  if (state.mode === "weekly") el("end-date").value = el("end-date").value || date;
  el("booking-heading").scrollIntoView({ behavior: "smooth", block: "center" });
  el("start-date").focus({ preventScroll: true });
}

function offerCalendar(path) {
  el("calendar-link").href = path;
  el("calendar-download").hidden = false;
}

async function submitBooking(event) {
  event.preventDefault();
  clearNotice();
  const weekdays = state.mode === "weekly"
    ? [...form.querySelectorAll("input[name=weekday]:checked")].map((input) => Number(input.value))
    : null;
  const payload = {
    ownerName: el("owner-name").value,
    ownerEmail: el("owner-email").value,
    spot: Number(el("spot").value),
    period: el("booking-period").value,
    startDate: el("start-date").value,
    endDate: state.mode === "weekly" ? el("end-date").value : el("start-date").value,
    weekdays
  };
  submitButton.disabled = true;
  try {
    const result = await api("/api/reservations", { method: "POST", body: JSON.stringify(payload) });
    if (result.calendarUrl) offerCalendar(result.calendarUrl);
    form.reset();
    setMode("single");
    const emailMessage = result.emailNoticeSubmitted
      ? " A confirmation email is on its way to " + payload.ownerEmail + "."
      : result.emailNoticeFailed
        ? " Your reservation is saved, but the confirmation email could not be sent. Please contact the office."
        : "";
    showNotice(result.message + " " + result.saved + (result.saved === 1 ? " date" : " dates") + " reserved for " + spotLabel(payload.spot) + "." + emailMessage);
    await loadReservations();
  } catch (error) {
    const conflictText = error.data?.conflicts?.length
      ? " Conflicts: " + error.data.conflicts.map((date) => new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" }).format(parseDate(date))).join(", ") + "."
      : "";
    showNotice(error.message + conflictText, true);
    if (error.status === 409) await loadReservations();
  } finally {
    submitButton.disabled = false;
  }
}

async function cancelOne(id, spot) {
  const location = spot === undefined ? "this reservation" : spotLabel(spot);
  if (!window.confirm("Cancel " + location + " for this date?")) return;
  try {
    const result = await api("/api/reservations/" + encodeURIComponent(id), { method: "DELETE", body: "{}" });
    const emailMessage = result.emailNoticeSubmitted
      ? " A cancellation notice is on its way to the reservation owner."
      : result.emailNoticeFailed
        ? " The space is available again, but the cancellation email could not be sent. Please contact the office."
        : "";
    showNotice("Reservation canceled. The space is available again." + emailMessage);
    await loadReservations();
  } catch (error) {
    showNotice(error.message, true);
  }
}

async function cancelSeries(id, spot) {
  const location = spot === undefined ? "this parking space" : spotLabel(spot);
  if (!window.confirm("Cancel every remaining date in the recurring series for " + location + "?")) return;
  try {
    const result = await api("/api/series/" + encodeURIComponent(id), { method: "DELETE", body: "{}" });
    const emailMessage = result.emailNoticeSubmitted
      ? " A cancellation notice is on its way to the reservation owner."
      : result.emailNoticeFailed
        ? " The dates are released, but the cancellation email could not be sent. Please contact the office."
        : "";
    showNotice("Recurring series canceled. " + result.count + " dates were released." + emailMessage);
    await loadReservations();
  } catch (error) {
    showNotice(error.message, true);
  }
}

async function handleDocumentClick(event) {
  const reserve = event.target.closest("[data-reserve-date]");
  if (reserve) {
    setSelectedDate(reserve.dataset.reserveDate, reserve.dataset.reserveSpot, reserve.dataset.period);
    return;
  }
  const cancel = event.target.closest("[data-cancel-id]");
  if (cancel) {
    await cancelOne(cancel.dataset.cancelId, Number(cancel.dataset.cancelSpot));
    return;
  }
  const series = event.target.closest("[data-cancel-series]");
  if (series) await cancelSeries(series.dataset.cancelSeries, Number(series.dataset.cancelSpot));
}

async function start() {
  try {
    const session = await api("/api/session");
    el("email-status").textContent = session.emailNotificationsEnabled
      ? "Individual email notifications are on."
      : "Individual email notifications are off during testing.";
    const today = toIsoDate(new Date());
    el("start-date").min = today;
    el("end-date").min = today;
    el("start-date").value = today;
    state.selectedDate = today;
    el("map-date").value = today;
    el("map-date").min = today;
    await loadReservations();
  } catch (error) {
    showNotice(error.message, true);
    form.querySelectorAll("button, input, select").forEach((control) => { control.disabled = true; });
  }
}

document.querySelectorAll(".mode-button").forEach((button) => button.addEventListener("click", () => setMode(button.dataset.mode)));
form.addEventListener("submit", submitBooking);
scheduleBody.addEventListener("click", handleDocumentClick);
document.querySelector(".parking-map-card").addEventListener("click", clickMapSpot);
el("map-period").addEventListener("change", renderParkingMap);
el("map-date").addEventListener("change", async (event) => {
  try { await changeMapDate(event.target.value); } catch (error) { showNotice(error.message, true); }
});
el("month-toggle").addEventListener("click", () => {
  const section = el("month-section");
  section.hidden = !section.hidden;
  el("month-toggle").textContent = section.hidden ? "Show full monthly schedule" : "Hide full monthly schedule";
  el("month-toggle").setAttribute("aria-expanded", String(!section.hidden));
});
el("previous-month").addEventListener("click", async () => {
  state.currentMonth = new Date(state.currentMonth.getFullYear(), state.currentMonth.getMonth() - 1, 1);
  state.selectedDate = toIsoDate(state.currentMonth);
  el("map-date").value = state.selectedDate;
  await loadReservations();
});
el("next-month").addEventListener("click", async () => {
  state.currentMonth = new Date(state.currentMonth.getFullYear(), state.currentMonth.getMonth() + 1, 1);
  state.selectedDate = toIsoDate(state.currentMonth);
  el("map-date").value = state.selectedDate;
  await loadReservations();
});
notice.addEventListener("click", clearNotice);

start();
