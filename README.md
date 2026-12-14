# Office Parking Reservations

A small office reservation app for five parking spaces: **P2 · Spaces 18, 19, 20, and 42** and **P3 · Space 44**. P2 means Parking Level 2; P3 means Parking Level 3, one level below P2. Staff can reserve one full day, create weekly recurring reservations through a chosen end date, cancel one occurrence, or cancel the remaining dates in a series. The app collects a work email for reservation confirmations and cancellation notices. Weekly staff updates remain off until the message tests are approved.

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
6. Keep `PARKING_EMAIL_ENABLED` set to `false` while reviewing test messages. Keep `PARKING_WEEKLY_EMAIL_ENABLED` set to `false` too. The bearer-token-protected `/api/internal/test-parking-email` route accepts `weekly`, `confirmation`, or `cancellation` and sends a test only to Emily Eagon. It does not create or cancel a reservation.
7. Ensure Email Sending is enabled for `leaguewiapps.com` in the same Cloudflare account. The `EMAIL` binding in `wrangler.toml` uses the sender `parking@leaguewiapps.com`. Set `PARKING_EMAIL_TEST_TOKEN` as a Worker secret (never commit it). Deploy, then POST each of `{"type":"confirmation"}`, `{"type":"cancellation"}`, and `{"type":"weekly"}` as JSON to `/api/internal/test-parking-email` with `Authorization: Bearer <secret>`. Confirm each returned message ID and inbox receipt. These tests do not modify reservations or send to staff.
8. After reviewing the individual test messages, enable `PARKING_EMAIL_ENABLED` for individual notices. Only after all three tests are approved, enable `PARKING_WEEKLY_EMAIL_ENABLED` for the Sunday 6 PM Central report to `leaguesquared@lwm-info.org`. Verify that this address distributes to staff and accepts external senders before enabling it.

**Public access warning:** Anyone who knows or discovers the URL can view the schedule, submit bookings, and cancel any booking. A URL is not an access control.

## Operating rules

- Reservations cover the full day.
- A one-time reservation can be made for today or a future date.
- A recurring series can include multiple weekdays and must have an end date no more than one year after its start.
- Each date in a series is an individual active reservation. Staff can cancel one date without canceling the rest.
- The schedule shows the name supplied for each reservation. A work email is stored for notices and is never returned by the public schedule API.
- Email delivery is handled through Cloudflare Email Sending. Cloudflare message IDs confirm acceptance, not inbox receipt. Existing reservations without a work email cannot receive individual cancellation notices. The public booking page does not verify the identity of the email address entered, so production notices should remain disabled until abuse controls are reviewed.
- No reservation records, credentials, or API keys belong in GitHub.
