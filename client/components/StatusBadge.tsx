import './status-badge.css';

export type StatusTone = 'neutral' | 'information' | 'accent' | 'positive' | 'warning' | 'danger' | 'discovery';

export function StatusBadge({ label, tone = 'neutral', compact = false }: {
  label: string;
  tone?: StatusTone;
  compact?: boolean;
}) {
  return <span className="status-badge" data-tone={tone} data-compact={compact}>{label}</span>;
}
