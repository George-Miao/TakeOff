import { Select } from '@base-ui/react/select';
import { Check, ChevronDown } from 'lucide-react';
import type { ReactNode } from 'react';
import '@/components/dropdown.css';

type Option<T extends string> = { value: T; label: ReactNode; disabled?: boolean };
export type DropdownGroup<T extends string = string> = { label?: string; items: Option<T>[] };
type Items<T extends string> = Option<T>[] | DropdownGroup<T>[];

interface Props<T extends string> {
  label: string;
  showLabel?: boolean;
  name?: string;
  icon?: ReactNode;
  className?: string;
  items: Items<T>;
  value: T;
  onChange: (value: T) => void;
}

function option({ value, label, disabled }: Option<string>) {
  return (
    <Select.Item key={value} value={value} disabled={disabled}>
      <Select.ItemText>{label}</Select.ItemText>
      <Select.ItemIndicator><Check size={17} strokeWidth={2.5} aria-hidden /></Select.ItemIndicator>
    </Select.Item>
  );
}

// Build the item elements only when Base UI mounts the list, not for every closed CSV row.
function Options({ items }: { items: Items<string> }) {
  return items.map((item) => 'items' in item ? (
    <Select.Group key={item.label ?? ''}>
      {item.label && <Select.GroupLabel className="dropdown-group-label">{item.label}</Select.GroupLabel>}
      {item.items.map(option)}
    </Select.Group>
  ) : option(item));
}

export function Dropdown<T extends string>({ label, showLabel, name, icon, className, items, value, onChange }: Props<T>) {
  return (
    <Select.Root<T>
      name={name}
      value={value}
      items={items}
      onValueChange={(next) => {
        if (next !== null) onChange(next);
      }}
    >
      {showLabel && <Select.Label>{label}</Select.Label>}
      <Select.Trigger className={className ? `dropdown ${className}` : 'dropdown'} aria-label={showLabel ? undefined : label}>
        {icon}
        <Select.Value className="dropdown-value" />
        <ChevronDown className="dropdown-chevron" size={16} aria-hidden />
      </Select.Trigger>
      <Select.Portal>
        <Select.Positioner
          className="dropdown-positioner"
          positionMethod="fixed"
          align="start"
          alignItemWithTrigger={false}
          sideOffset={5}
          collisionPadding={8}
        >
          <Select.Popup className="dropdown-popup">
            <Select.List className="dropdown-list" aria-label={label}>
              <Options items={items} />
            </Select.List>
          </Select.Popup>
        </Select.Positioner>
      </Select.Portal>
    </Select.Root>
  );
}
