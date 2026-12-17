import { CalendarDays } from 'lucide-react';
import { Dropdown } from '@/components/Dropdown';

export function Period({ years, value, onChange }: { years: string[]; value: string; onChange: (year: string) => void }) {
  return (
    <Dropdown
      className="lb-period"
      label="Statistics period"
      icon={<CalendarDays size={17} aria-hidden />}
      items={[{ value: 'all', label: 'Lifetime' }, ...years.map((year) => ({ value: year, label: year }))]}
      value={value}
      onChange={onChange}
    />
  );
}
