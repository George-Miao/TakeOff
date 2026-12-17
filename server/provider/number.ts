// IATA designators can include a digit (3U, U2). Only unpad the flight's numeric part.
export function flightNumber(value: string): string | undefined {
  const compact = value.replace(/[\s-]/g, '').toUpperCase();
  const parts = /^([A-Z]{3}|[A-Z][A-Z0-9]|\d[A-Z])0*(\d{1,6}[A-Z]?)$/.exec(compact);
  if (parts && compact.length <= 10) return parts[1] + parts[2];
}
