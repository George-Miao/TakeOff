export function requestFailure(status: number) {
  switch (status) {
    case 401:
    case 403:
      return 'The flight data key or subscription was rejected. Check Settings.';
    case 402:
    case 429:
      return 'Flight search quota or rate limit reached.';
    case 400:
      return 'Check the flight details, date and plan limits.';
    case 451:
      return 'This flight information is unavailable for legal reasons.';
    default:
      return `Flight search failed (HTTP ${status}).`;
  }
}

export function budgetUnavailable(used: number, limit: number) {
  return `Not enough monthly budget: ${used} of ${limit} units used.`;
}
