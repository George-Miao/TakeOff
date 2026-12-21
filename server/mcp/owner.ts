import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { findAirports } from '../../shared/airports';
import { backupSchema, settingsPatch, type Actions } from '../actions';
import { registration } from '../monitor/push';
import { action as trackAction } from '../tracks';
import { tripLinkRequest } from '../trip-links';
import { result } from './result';

const read = { readOnlyHint: true, openWorldHint: false };
const write = { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false };
const id = z.uuid().describe('Saved flight ID from list_flights.');
const subscription = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('subscribe'), subscription: registration }),
  z.strictObject({ action: z.literal('unsubscribe'), endpoint: z.url() }),
]);

export function registerOwner(server: McpServer, actions: Actions, origin: string) {
  const { monitor, tracker } = actions;
  server.registerTool('search_airports', {
    title: 'Find airports',
    description: 'Look up an airport code, name or city in the local directory. Returns codes, coordinates and IANA time zones.',
    inputSchema: z.strictObject({ query: z.string().trim().min(1).max(130) }),
    annotations: read,
  }, ({ query }) => result({ airports: findAirports(query) }));

  server.registerTool('get_settings', {
    title: 'Read settings',
    description: 'Read sharing and alert preferences, notification availability and provider usage and limits.',
    annotations: read,
  }, () => result(actions.info()));

  server.registerTool('update_settings', {
    title: 'Change sharing and alerts',
    description: 'Update only supplied preferences. Confirm before publishing or renaming. To publish, include a unique handle unless already set. Renaming disables the former URL and reserves the old handle. Name and avatar also appear on shared trip links. Use a 128x128 JPEG data URL for avatar, or an empty string to clear either field. events replaces the alert list; delayMinutes sets the threshold. checkFrequency sets automatic checks for flights without an override.',
    inputSchema: settingsPatch.refine((patch) => Object.keys(patch).length > 0, 'Specify a preference to change.'),
    annotations: write,
  }, (patch) => result({ settings: actions.updateSettings(patch) }));

  server.registerTool('get_public_profile', {
    title: 'Preview public profile',
    description: 'Preview the public profile. A null profile means it is off. Individual trip links are independent.',
    annotations: read,
  }, () => result({ profile: actions.publicProfile() }));

  server.registerTool('trip_link', {
    title: 'Manage a trip link',
    description: 'Check status, create or revoke a public link for exactly one non-hidden trip. Confirm with the owner before publishing. Anyone with the link can see the display name, avatar, itinerary, live status, delays, gates and terminals even with the public profile off. A null URL means no link.',
    inputSchema: tripLinkRequest,
    annotations: write,
  }, (input) => {
    const link = actions.store.links.manage(origin, input);
    if (!link) throw new Error('Read the full trip again with get_flight. Hidden trips cannot be shared.');
    return result(link);
  });

  server.registerTool('change_push_subscription', {
    title: 'Manage device alerts',
    description: 'Register an existing browser PushSubscription or remove its endpoint. Requires device permission and the owner’s explicit request. Never send subscription details to another party.',
    inputSchema: z.strictObject({ change: subscription }),
    annotations: { ...write, openWorldHint: true },
  }, ({ change }) => {
    if (change.action === 'subscribe') monitor.subscribe(change.subscription);
    else monitor.unsubscribe(change.endpoint);
    return result({ subscribed: change.action === 'subscribe' });
  });

  server.registerTool('get_track', {
    title: 'Read flight path',
    description: 'Read a saved flight’s path, archive state and any candidate keys. Points are [latitude, longitude, optional epoch milliseconds]. Paths are simplified for display. Null means no track.',
    inputSchema: z.strictObject({ id }),
    annotations: read,
  }, ({ id }) => result({ info: tracker.read(id) ?? null }));

  server.registerTool('change_track', {
    title: 'Change flight path',
    description: 'For a flown flight, upload GPX or KML XML (up to 8 MiB), choose a reviewed candidate by key, retry an archive search, or skip to remove the track and stop searching. Confirm replacements and removal first.',
    inputSchema: z.strictObject({ id, change: trackAction }),
    annotations: { ...write, openWorldHint: true, idempotentHint: false },
  }, async ({ id, change }) => {
    await tracker.change(id, change);
    return result({ info: tracker.read(id) });
  });

  server.registerTool('export_backup', {
    title: 'Export private logbook',
    description: 'Export the complete TakeOff backup as JSON text including private notes, settings and full tracks. No tokens or credentials. Only export on explicit request; use list_flights for ordinary queries.',
    annotations: read,
  }, () => ({ content: [{ type: 'text', text: JSON.stringify(actions.backup()) }] }));

  server.registerTool('restore_backup', {
    title: 'Replace logbook from backup',
    description: 'Replace all server flights, tracks and preferences with an exported TakeOff backup. Turns off public sharing. Back up first and obtain explicit confirmation before replacing the logbook.',
    inputSchema: z.strictObject({ backup: backupSchema, confirm: z.literal(true) }),
    annotations: { ...write, idempotentHint: false },
  }, ({ backup }) => {
    actions.restore(backup);
    return result({ restored: backup.flights.length, sharing: false });
  });
}
