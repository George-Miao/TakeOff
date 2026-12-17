# TakeOff

**Your next flight. Every flight so far.**

A self-hosted flight tracker and personal logbook. Install it as a web app, take it offline, and sync when you land.

[Flights](docs/flights.webp) · [Logbook](docs/logbook.webp) · [Mobile](docs/mobile.webp) · [Self-host](#self-host)

![TakeOff showing a flight logbook on desktop and an upcoming trip on mobile](docs/takeoff.webp)

- **Flights** - See departure and arrival times in local time, layovers and live updates in one itinerary.
- **Logbook** - Import a byAir or Flighty CSV in Settings. Explore your routes on the globe and compare years by distance, flight time and delays.
- **Public profile** - Share upcoming trips, logbook statistics or both at `/profile`. Sharing is off by default. Hidden trips, FlightAware data, booking details and individual logbook entries stay private.

## Self-host

Create a `.env` file with `OWNER_PASSWORD` (at least 12 characters) and `PUBLIC_URL` (your HTTPS origin, such as `https://flights.example.com`).

```sh
docker compose up -d --build
```

Point your HTTPS reverse proxy at `127.0.0.1:3000`. Compose keeps the SQLite database in a named volume.

Manual entry and imports need no API keys. For flight lookup, set either `FLIGHTAWARE_KEY` or `AERODATABOX_KEY`. Set `TRACKS_ENABLED=false` to skip automatic track downloads.

## Develop

```sh
nix develop
bun install --frozen-lockfile
dev
```

Open [localhost:3000](http://127.0.0.1:3000). If `OWNER_PASSWORD` is unset, `dev` prints the path to your local password file.
