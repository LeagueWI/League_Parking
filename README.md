# Office Parking Reservations

A small office reservation app for five parking spaces: **P2 · Spaces 18, 19, 20, and 42** and **P3 · Space 44**. P2 means Parking Level 2; P3 means Parking Level 3, one level below P2. Staff can reserve one full day, create weekly recurring reservations through a chosen end date, cancel one occurrence, or cancel the remaining dates in a series. The app accepts any valid email address for reservation confirmations and cancellation notices. The weekly staff update remains off until testing is complete and approved.

## How it works

- The browser displays a month at a time with all five spaces. Spaces 18, 19, and 20 appear on the existing parking layout; spaces 42 and 44 appear as matching stall illustrations labeled P2 and P3. Their illustrations do not show physical positions.
- The application opens without sign-in. Anyone with its URL can view, create, or cancel any reservation. Do not use for confidential information.
- Cloudflare D1 stores active reservations. A database uniqueness rule permits only one reservation for each space and date, including when two people submit at nearly the same time.
- Recurring reservations are stored as individual dates plus a series record. If a date conflicts, the series is not partially saved. The response identifies conflicts found before submission; a simultaneous claim is rejected and the schedule can be refreshed.
- Anyone can cancel any date or recurring series.
- Cancellation removes the active reservation and releases the date immediately. When email notifications are enabled, the app submits a cancellation notice to the reservation owner.

## Local checks

Requirements: Node.js 20 or later and npm.

```sh
npm install
npm test
```

To preview against a local D1 database, copy `.dev.vars.example` to `.dev.vars`, then run:

```sh
npm run db:migrate:local
npm run dev
```

The local identity override works only for `localhost` or `127.0.0.1`. It is not accepted on a deployed hostname. Do not copy `.dev.vars` into source control.

## Cloudflare setup

The application uses a Cloudflare Worker and D1. Authentication is not required.

1. Create the D1 database named `parking-reservations`.
2. Put its actual database ID in `wrangler.toml`.
3. Apply migrations to the remote database with `npm run db:migrate:remote` from an authenticated Wrangler environment, or apply the complete SQL migration in the D1 dashboard before use.
4. The production Worker is `lwm-parking-reservations` at `https://lwm-parking-reservations.eeagon.workers.dev/`. Workers Builds is connected to `LeagueWI/League_Parking` on `main`, with root directory `/` and deploy command `npx wrangler deploy`. This keeps the established application URL and avoids deploying to the separate `league-parking` Worker. Cloudflare Access protection should be **off** as requested.
5. Verify that D1 binding `DB` references `parking-reservations`.
6. In the Worker's production variables, set `PARKING_EMAIL_ENABLED` to `true` for individual confirmations and cancellation notices. Keep `PARKING_WEEKLY_EMAIL_ENABLED` set to `false` until the weekly staff update is separately approved.
7. Cloudflare Email Sending is configured for `leaguewiapps.com`. The `EMAIL` binding uses `parking@leaguewiapps.com` as the sender. Ordinary bookings and cancellations send through this binding; they do not require a test secret. The internal test endpoint is separate from normal reservation emails.
8. The weekly staff update is scheduled for Sunday at 6 PM Central and goes to `leaguesquared@lwm-info.org` when its flag is enabled.

**Public access warning:** Anyone who knows or discovers the URL can view the schedule, submit bookings, and cancel any booking. A URL is not an access control.

## Operating rules

- Reservations cover the full day.
- A one-time reservation can be made for today or a future date.
- A recurring series can include multiple weekdays and must have an end date no more than one year after its start.
- Each date in a series is an individual active reservation. Staff can cancel one date without canceling the rest.
- The schedule shows the name supplied for each reservation. The email address entered is stored for notice delivery and is never returned by the public schedule API.
- Email delivery is handled through Cloudflare Email Sending. Cloudflare message IDs confirm acceptance, not inbox receipt. Existing reservations without an email address cannot receive individual cancellation notices. The app does not verify ownership of entered email addresses.
- No reservation records, credentials, or API keys belong in GitHub.

## Reservation periods and email design

Choose a full day (8 AM to 5 PM), morning (8 AM to noon), or afternoon
(noon to 5 PM), including for recurring reservations. Morning and afternoon
can be booked independently; a full day blocks both. Existing reservations
remain full day. Apply migration 0003 before deploying the updated Worker:

    npm run db:migrate:remote

Individual confirmation and cancellation messages include a visual space
locator and a link to the app. The weekly message shows morning and afternoon
availability for each weekday. Weekly distribution remains off until
PARKING_WEEKLY_EMAIL_ENABLED is explicitly set to true. Individual messages
continue to use the existing Cloudflare EMAIL binding.
