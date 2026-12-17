// ICAO designators have three letters. IATA codes may include a digit (3U, U2).
export function airlineCode(number: string) {
  return /^([A-Z]{3}|[A-Z][A-Z0-9]|\d[A-Z])[\s*-]*\d/i.exec(number)?.[1].toUpperCase();
}
