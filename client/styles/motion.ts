// The production CSS minifier can rewrite milliseconds as fractional seconds.
export function durationMs(style: CSSStyleDeclaration, token: `--duration-${string}`) {
  const time = style.getPropertyValue(token).trim();
  return parseFloat(time) * (time.endsWith('ms') ? 1 : 1000);
}
