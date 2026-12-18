import { useState, type ComponentProps } from 'react';
import { compare, planImport } from '@shared/import/review';
import type { Flight } from '@shared/model';
import { Correction } from '@/import/Correction';
import { ReviewRow } from '@/import/ReviewRow';
import { now } from './fixtures';
import { candidates } from './importData';

export function cases(text: string, logbook: Flight[] = []) {
  const [item, ...more] = planImport(compare(candidates(text), logbook), new Map()).rows;
  return { item, more };
}

// Standalone cases are independent. Cross-row choices run in the full batch preview.
export function InteractiveRow({ item, edit, choose }: ComponentProps<typeof ReviewRow>) {
  const [row, setRow] = useState(item);
  const [editing, setEditing] = useState(false);
  if (editing) {
    return (
      <Correction
        record={row}
        now={now}
        cancel={() => setEditing(false)}
        apply={(candidate) => {
          const checks = compare([candidate], item.matches.map((match) => match.flight));
          setRow(planImport(checks, new Map()).rows[0]);
          setEditing(false);
        }}
      />
    );
  }
  return (
    <ReviewRow
      item={row}
      choose={(choice) => {
        choose(choice);
        const { selected, skipped, ...check } = row;
        setRow(planImport([check], new Map([[row.input.row, choice]])).rows[0]);
      }}
      edit={() => {
        edit();
        setEditing(true);
      }}
    />
  );
}
