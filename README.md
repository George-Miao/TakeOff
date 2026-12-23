# TakeOff

**Your next flight. Every flight so far.**

A self-hosted flight tracker and personal logbook. Install it as a web app, take it offline, and sync when you land.

[Flights](docs/flights.webp) · [Logbook](docs/logbook.webp) · [Mobile](docs/mobile.webp) · [Self-host](#self-host)

![TakeOff showing a flight logbook on desktop and an upcoming trip on mobile](docs/takeoff.webp)

- **Flights** - See local times, layovers and live updates. Save gates and terminals for both airports. Live updates take priority. If no terminal is reported or saved, TakeOff can show the operating airline's usual terminal, even offline.
- **Status checks** - In **Settings > Sources**, the gauges run from Low to Mid (default) to High. When adding or editing a planned flight, choose a gauge to override the default or the gear to follow Settings. The picker estimates automatic checks through an on-time arrival for a sample 3-hour flight in Settings and for the planned legs in the editor.
  - **FlightAware** targets 20, 10 or 5 flights per 1,000-unit month (50, 100 or 200 checks per flight). Mid checks every 4 hours from just under 48 hours before departure, then every 90 minutes from 24 to 3 hours out. All profiles spend half their checks in the final 3 hours before departure. Short flights and late bookings can use fewer checks. Searches, extra result pages, delays and manual refreshes share the same monthly budget.
  - **AeroDataBox** uses its own schedule and skips recovery checks while alerts are active. Regional feeds are separate.
- **Trip details** - Open a flight from Flights or Logbook. Choose **Refresh** next to **Edit** to check just that flight when updates are available. On wide screens, details replace the list and the globe fits the entire trip. Choose **Close** to return to the list.
- **Logbook** - Import a byAir or Flighty CSV in Settings. Explore routes and distance milestones, compare monthly activity with the previous year, and rank airlines, aircraft and tail numbers. Arrivals count as late from 15 minutes. Select a personal record to see the flights behind it.
- **Public profile** - Choose a handle in **Settings > Public profile** to share upcoming trips, logbook statistics or both at `/profile/<handle>` and `/profile/<handle>/logbook`. **Show statistics** lets visitors compare monthly activity, rank recognized airlines and aircraft, and see arrival trends and personal records without opening individual flights. Hidden trips, tail numbers, live FlightAware reports and booking details stay private. Sharing starts off. Renaming disables the old address and reserves the previous handle for you. Turning off sharing keeps your handle. Your optional display name and avatar also appear on individual trip links.
- **Trip links** - Open a flight and choose **Trip > Share > Create link**. Anyone with the link can see that itinerary, live status, delays, gates and terminals, even with your profile off. Revoke the link there, or hide, split or merge the trip to disable it. Each new link ends in 8 random characters. Older links without this suffix no longer work. Create a new link to share the trip again.
- **Trip alerts** - On a shared itinerary, tap the bell and allow notifications. No sign-in is needed. Tap it again to stop updates for just that trip. Visitors get status changes, gate and terminal updates, and delays in 15-minute increments, independent of your personal alert settings. Revoking the link stops its alerts.

## Self-host

Create a `.env` file with `PUBLIC_URL` (your HTTPS origin, such as `https://flights.example.com`). Register a confidential OpenID Connect client with redirect URI `<PUBLIC_URL>/api/oidc/callback`, authorization code with PKCE (S256) and the `openid` scope. Set `OIDC_ISSUER` to the exact issuer URL and supply `OIDC_CLIENT_ID` and `OIDC_CLIENT_SECRET`.

**Every user of this issuer can sign in by default.** Set `OIDC_SUB` to one exact subject to restrict access. Each issuer and subject pair has its own private logbook, even when emails match. Restart after changing admission. Excluded users lose their sessions, agent tokens, push delivery and background updates. Their logbooks, source settings and public shares remain. Reopening access restores the same logbook, not old credentials.

```sh
docker compose up -d --build
```

Point your HTTPS reverse proxy at `127.0.0.1:3000`. Compose keeps the SQLite database in a named volume.

To use a prebuilt image, replace `build: .` in `compose.yaml` with `image: ghcr.io/george-miao/takeoff:<sha>`. Each push uses the first seven characters of the commit SHA as the tag.

Manual entry, CSV imports, backups and regional updates need no personal provider key. To let people save their own keys, set `TAKEOFF_KEY_SECRET` to a random secret of at least 32 characters (generate with `openssl rand -hex 32`). Keep it private and back it up separately from the database. Without it, manual features still work, but TakeOff cannot save or use personal keys.

In **Settings > Sources**, choose None, FlightAware or AeroDataBox. Connect a key to choose Low, Mid or High status checks, with an optional override when editing a flight. Estimates use the selected provider, your monthly limit and the flight duration. Extra pages, searches, delays and alert credits can reduce coverage.

- [FlightAware Personal](https://www.flightaware.com/commercial/aeroapi/#pricing-table) includes up to $5 free per month. TakeOff counts that as 1,000 units: one live result page costs 1 unit ($0.005), one schedule page costs 4 ($0.020).
- [AeroDataBox Basic on RapidAPI](https://aerodatabox.com/pricing#compare) includes 400 free units per billing month, enough for up to 200 standard flight status checks. With alerts, TakeOff uses fewer scheduled checks and pays separately for alert credits. [RapidAPI's billing cycle](https://docs.rapidapi.com/docs/billing) may differ from TakeOff's UTC calendar month.

Your monthly limit defaults to each provider's free allowance. You can raise or lower it in **Settings > Sources**. Higher limits may incur charges. Counts are per account and provider, not a guarantee of remaining credit. Replacing a key, switching sources or restoring a backup does not reset them. A switch keeps existing bookings by default. Matching incompatible upcoming flights costs requests and requires explicit confirmation. Unmatched flights can be retried.

Offline access shows the last signed-in user's logbook on an unlocked device. On a shared device, sync and sign out before handing it over. Signing out clears that user's offline copy.

### Upgrade from a single logbook

Back up the SQLite database before upgrading. For the first start, keep the complete previous OIDC configuration, including `OIDC_SUB` and `OWNER_PASSWORD` if previously set. Only an exact match binds the migrated logbook automatically and preserves existing sessions, push registrations and MCP access. Password sign-in is removed. After migration, remove `OWNER_PASSWORD` and set the desired admission policy. Individual trip links survive. To share a profile again, choose a handle and publish it.

A password-only or unverifiable installation keeps the old logbook unclaimed. **The first login cannot claim it.** Configure OIDC, verify the intended user's exact issuer and subject, stop the server and run:

```sh
docker compose stop takeoff
docker compose run --rm takeoff bun server/bind.ts 'https://issuer.example.com' 'exact-subject'
docker compose up -d
```

The command refuses a nonempty target. Manual binding revokes old access. Sign in on the original browser to recover pending offline edits. To import the former server key, supply the original `FLIGHTAWARE_KEY` or `AERODATABOX_KEY` and `TAKEOFF_KEY_SECRET` together on startup after binding. Import is deferred if the secret is absent. Remove the old key from the environment after import. It never applies to other accounts and does not override a personal choice.

TakeOff searches the adsb.lol archives for arrived flights from every source, including FlightAware. The archives start on February 16, 2023. Searches stream entire UTC days and can use substantial bandwidth. Set `TRACKS_ENABLED=false` to disable automatic downloads and recording. FlightAware remains the only live feed when configured.

## Connect an agent

In **Settings > MCP access**, copy the URL and generate a token. Add a **Streamable HTTP** server to your agent using the copied URL (`https://flights.example.com/mcp`) and set `Authorization: Bearer <token>` in its secret settings. Use HTTPS outside loopback.

The token grants read and write access to your logbook, including hidden trips, notes, public sharing and backup restore. Agents can use your provider allowance but cannot read or change keys. The token is shown once. Rotating or revoking it disconnects every agent using it. Browser sessions are not MCP credentials.

## Develop

```sh
nix develop
bun install --frozen-lockfile
dev
```

Open [127.0.0.1:3000](http://127.0.0.1:3000) or `http://<LAN-IP>:3000` on a trusted network. `dev` listens on all IPv4 interfaces. Use `HOST=127.0.0.1 dev` for local access only. LAN HTTP is unencrypted and does not support offline mode or push notifications.

`dev` and `bun run dev` open a mock dashboard without sign-in. Sample flights and settings live in memory and reset when the server restarts. The preview does not open the owner database, load Infisical secrets, or contact flight and tracking providers.

### Storybook

Run `bun run storybook` and open [127.0.0.1:6006](http://127.0.0.1:6006). Browse design tokens, components and views. Choose **Controls > Scenario** to switch examples and replay their interactions without leaving the story. Stories use synthetic flights and a fixed clock. No app server, provider keys or personal logbook are needed.

Open **Design Token > All tokens** to search by name or value, filter by role and preview the app's CSS variables. Switch the viewport to see responsive values. Define shared roles in `client/styles/tokens.css` and use `var(--…)` in components. Keep illustration details and layout geometry local.

`bun run build-storybook` writes a standalone catalog to `storybook-static/`. Serve that directory as a static site.
