# Flighty Passport and TakeOff Logbook

## What Flighty shows

- **Overview.** The [Passport page](https://flighty.com/passport) features a [shareable summary](https://framerusercontent.com/images/1T9Q9N3Uwnrmw6ZYPEhoOeHCW3o.webp) with a route map, country flags and five totals: flights, distance, flight time, airports and airlines. [Passport help](https://flighty.com/help/passport) also describes personal records, sharing formats and browsing friends' Passports.
- **Annual recap.** The [2026 recap](https://apps.apple.com/us/app/flighty-live-flight-tracker/id1358823008?eventid=6844623576) highlights mileage, most-flown airlines and a year comparison. [Release notes for 4.12.5](https://apps.apple.com/us/app/flighty-live-flight-tracker/id1358823008) describe monthly charts when selecting a single year, comparisons with friends and browsing longest flights and most-visited airports.
- **Geography.** The [history map legend](https://flighty.com/help/meaning-of-past-flights-lines-and-dots) uses the same frequency bands (1, 2-9, 10+) for airport dot size and route thickness.
- **Delays.** The [delay report example](https://framerusercontent.com/images/EU3fZoNdQrwl7RYqFoD8TPrtNFo.png) shows late arrivals as a percentage and count, hours lost, average lateness among delayed flights, worst delay with flight and route, and an airline breakdown. [Flighty terminology](https://flighty.com/help/terminology) defines arrival at the gate. The artwork does not specify a grace period and its example numbers are inconsistent. Treat it as a design reference, not a calculation spec.
- **Aircraft.** The [aircraft report example](https://framerusercontent.com/images/tAC3oPChMo8W5YjXNmEpeptXOU.webp) separates the most-flown type by flights and hours from a repeat registration. It also shows manufacturer share, newest and oldest aircraft, cabin mix, seat position and most-used seat number. [Release notes for 4.7.3](https://apps.apple.com/us/app/flighty-live-flight-tracker/id1358823008) describe aircraft age at the time of the flight.

## TakeOff proposals

| Priority | Report | What to show |
| --- | --- | --- |
| First | Milestones and records | Earth laps, lunar distance, longest and shortest routes, worst delay, busiest day. Open the flight behind a record. |
| First | Delay report | Keep the 15-minute threshold. Show delay bands, average delay among late arrivals, late departures that recovered and airline comparisons with sample sizes. |
| First | Activity | Monthly heatmap for lifetime; monthly totals and prior-year comparison for a selected year. Switch between flights, distance, time and delays. |
| First | Fleet and airlines | Rank by flight count, distance or hours. Distinguish model from individual registration. |
| Next | Exploration | First logged airports and countries, route repeats, geographic extremes and frequency-weighted globe. Compare selected-year flights with earlier history to identify firsts. |
| Next | Flying habits | Local departure hours, weekday, cabin mix, repeat seats, repeat registrations and taxi time versus time airborne. |
| Next | Recorded tracks | Show extra distance versus the direct route, largest detour and a map overlay of the recorded and direct paths. |
| Later | Recap and enrichment | Opt-in annual share card with a map-free option. Aircraft age and exact liveries need additional historical data. |

## Data boundaries

- [Statistics](../shared/stats.ts) and [tests](../tests/stats.test.ts) count flown legs by origin service date and use the actual destination. Keep gate events separate from runway events and exclude diversions from scheduled arrival comparisons. Do not label scheduled or gate-to-gate duration as measured airborne time.
- The [flight model](../shared/model.ts) and [CSV importer](../shared/import/csv.ts) support registrations, cabin, seat and event times when available. Show coverage and omit reports with no observations. Seat numbers alone do not establish window, aisle or middle position.
- [Logbook](../client/pages/Logbook.tsx) separates complete recorded tracks from general distance totals. Compare track distance with great-circle distance for exactly the same legs, not the whole logbook. Keep individual records, registrations, dates and track geometry out of the [public aggregate](../shared/stats.ts).
