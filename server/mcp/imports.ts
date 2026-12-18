import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { parseCsv } from '../../shared/import/csv';
import { readFlight } from '../../shared/import/flight';
import { compare, planImport, type Choice } from '../../shared/import/review';
import type { Actions } from '../actions';
import { result } from './result';

const input = z.strictObject({
  csv: z.string().min(1).describe('UTF-8 Flighty or byAir CSV text including column headers.'),
  choices: z.array(z.strictObject({
    row: z.int().min(2).describe('CSV row number from the preview. The header is row 1.'),
    choice: z.union([z.enum(['skip', 'add']), z.uuid()]).describe('Skip, add as a separate flight, or replace a matching saved flight by UUID.'),
  })).optional(),
});

function preview({ csv, choices }: z.infer<typeof input>, { store, settings }: Actions) {
  const now = Date.now();
  const saved = store.flights();
  const records = compare(parseCsv(csv).map((input) => readFlight(input, now)), saved);
  const decisions = new Map<number, Choice>();
  const byRow = choices?.length ? new Map(records.map((item) => [item.input.row, item])) : undefined;
  for (const { row, choice } of choices ?? []) {
    if (decisions.has(row)) throw new Error(`Choose only one action for row ${row}.`);
    const record = byRow?.get(row);
    if (!record) throw new Error(`No CSV row ${row}.`);
    if (choice === 'add' || choice === 'skip') decisions.set(row, choice);
    else {
      const match = record.matches.find((m) => !m.row && m.flight.id === choice);
      if (!match) throw new Error(`Row ${row} does not match that saved flight.`);
      decisions.set(row, match.flight);
    }
  }
  const plan = planImport(records, decisions);
  const { showTrips, showStats } = settings;
  const sharing = { showTrips, showStats };
  const rows = plan.rows.map(({ input, selected, skipped, notices, matches, flight }) => ({
    row: input.row, date: flight?.date, number: flight?.number, from: flight?.from, to: flight?.to,
    outcome: flight?.outcome, skipped, notices,
    replace: selected && selected.id !== input.id ? selected.id : undefined,
    matches: matches.map(({ row, flight, reason, changed }) => ({ row, id: row ? undefined : flight.id, reason, changed })),
  }));
  // Generated IDs differ between parses. Bind confirmation to the source, decisions,
  // sharing and affected records instead, without retaining uploaded files.
  const review = new Bun.CryptoHasher('sha256').update(csv).update(JSON.stringify([sharing, rows, [...decisions]])).digest('hex');
  return { plan, decisions, summary: { review, sharing, rows, included: plan.flights.length, updates: plan.updates } };
}

export function registerImports(server: McpServer, actions: Actions) {
  server.registerTool('preview_import', {
    title: 'Review flight history CSV',
    description: 'Preview Flighty or byAir rows without saving. Duplicates, upcoming flights and uncertain rows are skipped by default. Correct the CSV or supply row choices and preview again. A replacement overwrites blank fields too.',
    inputSchema: input,
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, (args) => result(preview(args, actions).summary));

  server.registerTool('import_flights', {
    title: 'Import reviewed flights',
    description: 'After confirming the included flights, outcomes and replacements with the owner, pass the same CSV and choices plus review from preview_import. Changes are saved together.',
    inputSchema: input.extend({ review: z.string().length(64) }),
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
  }, (args) => {
    const { plan, decisions, summary } = preview(args, actions);
    if (args.review !== summary.review) throw new Error('The import changed. Run preview_import again.');
    const edits = plan.rows.flatMap(({ selected, input }) => {
      if (!selected) return [];
      const choice = decisions.get(input.row);
      return [{ id: selected.id, base: typeof choice === 'object' ? choice : undefined, mine: selected }];
    });
    if (edits.length) actions.store.save(edits);
    return result({ saved: edits.map(({ id }) => id), updated: plan.updates, skipped: plan.rows.length - edits.length });
  });
}
