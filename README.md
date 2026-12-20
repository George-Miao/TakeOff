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
- **Logbook** - Import a byAir or Flighty CSV in Settings. Explore your routes on the globe and compare years by distance, flight time and delays.
- **Public profile** - Share upcoming trips, logbook statistics or both at `/profile`. Sharing is off by default. An optional display name and avatar in **Settings > Public profile** also appear on individual trip links, even with the profile off. Hidden trips, live FlightAware reports, booking details and individual logbook entries stay private.
- **Trip links** - Open a flight and choose **Trip > Share > Create link**. Anyone with the link can see that itinerary, live status, delays, gates and terminals, even with your profile off. Revoke the link there, or hide, split or merge the trip to disable it. Each new link ends in 8 random characters. Older links without this suffix no longer work. Create a new link to share the trip again.
- **Trip alerts** - On a shared itinerary, tap the bell and allow notifications. No sign-in is needed. Tap it again to stop updates for just that trip. Visitors get status changes, gate and terminal updates, and delays in 15-minute increments, independent of your personal alert settings. Revoking the link stops its alerts.

## Self-host

Create a `.env` file with `PUBLIC_URL` (your HTTPS origin, such as `https://flights.example.com`) and at least one sign-in method:

- **Password** - Set `OWNER_PASSWORD` to at least 12 characters.
- **OpenID Connect** - Register a confidential web client with redirect URI `<PUBLIC_URL>/api/oidc/callback`, authorization code with PKCE (S256) and the `openid` scope. Set `OIDC_ISSUER` to the exact issuer URL and supply `OIDC_CLIENT_ID` and `OIDC_CLIENT_SECRET`. Set `OIDC_SUB` to the owner's exact `sub` claim for this client, not their email.

Set both to offer either method for the same logbook. Omit `OWNER_PASSWORD` for OIDC only. Changing sign-in credentials revokes existing server sessions.

```sh
docker compose up -d --build
```

Point your HTTPS reverse proxy at `127.0.0.1:3000`. Compose keeps the SQLite database in a named volume.

To use a prebuilt image, replace `build: .` in `compose.yaml` with `image: ghcr.io/george-miao/takeoff:<sha>`. Each push uses the first seven characters of the commit SHA as the tag.

Manual entry and imports need no API keys. For flight lookup, set either `FLIGHTAWARE_KEY` or `AERODATABOX_KEY`.

TakeOff searches the adsb.lol archives for arrived flights from every source, including FlightAware. The archives start on February 16, 2023. Searches stream entire UTC days and can use substantial bandwidth. Set `TRACKS_ENABLED=false` to disable automatic downloads and recording. FlightAware remains the only live feed when configured.

## Connect an agent

In **Settings > MCP access**, copy the URL and generate a token. Add a **Streamable HTTP** server to your agent using the copied URL (`https://flights.example.com/mcp`) and set `Authorization: Bearer <token>` in its secret settings. Use HTTPS outside loopback.

The token grants full read and write access, including hidden trips, notes, public sharing and backup restore. It is shown once. Rotating or revoking it disconnects every agent using it. Changing owner credentials also revokes it. Passwords and browser sessions are not MCP credentials.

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
