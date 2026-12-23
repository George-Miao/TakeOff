import { spriteStyle } from '@/utils/sprite';
import { codes, side } from './flags.json';

const flags: Record<string, number> = codes;
const regions = new Intl.DisplayNames('en', { type: 'region' });

export function Flag({ country }: { country: string }) {
  const index = flags[country];
  if (index === undefined) return null;
  const name = regions.of(country);
  return <span className="lb-flag" role="img" title={name} aria-label={name}><i style={spriteStyle(index, side)} /></span>;
}
