import { isValidElement } from 'react';
import type { ArgTypes, Args } from '@storybook/react-vite';

// Keep variable-length collections in Storybook's object editor. Expand reports
// so gate, belt and status can be changed without editing a JSON record.
function fields(data: Args, types: ArgTypes, values: Args, path: string[] = []) {
  for (const [key, value] of Object.entries(data)) {
    if (value == null || typeof value === 'function' || isValidElement(value)) continue;
    const parts = [...path, key];
    if (typeof value === 'object' && (!Array.isArray(value) || key === 'reports') && Object.keys(value).length) {
      fields(value, types, values, parts);
      continue;
    }
    const id = `field_${parts.join('_')}`;
    // Storybook's channel otherwise revives ISO strings as Date objects,
    // leaving text controls empty and changing the component's input type.
    const instant = typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:/.test(value);
    values[id] = instant ? value.replace('T', ' ') : value;
    types[id] = {
      name: parts.length === 1 ? key[0].toUpperCase() + key.slice(1) : parts.join('.'),
      path: parts,
      instant,
      control: typeof value === 'string' ? 'text' : typeof value === 'number' ? 'number' : typeof value === 'boolean' ? 'boolean' : 'object',
      if: { arg: id, exists: true },
    };
  }
}

export function componentControls(defaults: Args, examples: Record<string, { args?: Args }>) {
  const types: ArgTypes = {};
  const presets: Record<string, Args> = {};
  for (const [key, example] of Object.entries(examples)) {
    const values: Args = {};
    fields({ ...defaults, ...example.args }, types, values);
    presets[key] = values;
  }
  const ids = Object.keys(types);
  // Infer optional fields from sibling presets, but never invent a parent
  // record (for example a second report) or send blank defaults to the app.
  for (const [key, values] of Object.entries(presets)) {
    const props = { ...defaults, ...examples[key].args };
    for (const id of ids) {
      if (id in values) continue;
      const { path, control } = types[id];
      const parent = path.slice(0, -1).reduce((data: Args, part: string) => data?.[part], props);
      if (parent && parent[path.at(-1)] == null) {
        values[id] = control === 'text' ? '' : null;
      }
    }
  }
  const empty = Object.fromEntries(ids.map(id => [id, undefined]));
  return {
    types,
    names: ids.map(id => types[id].name),
    preset: (key: string) => ({ ...empty, ...presets[key], presetKey: key }),
    resolve(key: string, args: Args) {
      const props = { ...defaults, ...examples[key].args };
      if (args.presetKey !== key) return { props, revision: key };
      const edits: Args = {};
      // Copy only the branches being edited, never mutate a shared fixture.
      for (const [id, initial] of Object.entries(presets[key])) {
        if (!(id in args) || args[id] === initial) continue;
        const value = args[id];
        // Text controls emit each keystroke. Only pass complete timestamps
        // to components that parse them as Temporal.Instant.
        const instant = types[id].instant && value ? value.replace(' ', 'T') : undefined;
        if (instant && (!/T\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:\d\d)$/.test(instant) || !Number.isFinite(Date.parse(instant)))) continue;
        edits[id] = value;
        const path: string[] = types[id].path;
        const leaf = path[path.length - 1];
        let target = props;
        for (const part of path.slice(0, -1)) {
          const child = target[part];
          target = target[part] = Array.isArray(child) ? [...child] : { ...child };
        }
        target[leaf] = types[id].instant ? instant : value;
      }
      // Stateful examples read initial values only when mounted.
      return { props, revision: Object.keys(edits).length ? key + JSON.stringify(edits) : key };
    },
  };
}
