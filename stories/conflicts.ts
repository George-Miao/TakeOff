import type { Conflict } from '@shared/sync';
import { connection, onward } from './fixtures';

const [first, second] = connection;
export const conflicts: Conflict[] = [
  {
    id: first.id, fields: ['seat', 'notes', 'departureGate'],
    mine: { ...first, seat: '17A', departureGate: '8', notes: 'Through-checked baggage.\nWindow seat.' },
    server: { ...first, seat: '19D', notes: 'Aisle seat confirmed.' },
  },
  { id: second.id, fields: ['deletion'], server: second },
  { id: onward[0].id, fields: ['deletion'], mine: onward[0] },
  { id: onward[1].id, fields: ['creation'], mine: onward[1], server: { ...onward[1], seat: '6B' } },
  { id: onward[2].id, fields: ['restore'], mine: onward[2], server: { ...onward[2], hidden: true, muted: true } },
];
