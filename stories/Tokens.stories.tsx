/// <reference types="vite/client" />
import type { StoryObj } from '@storybook/react-vite';
import { useEffect, useState, type CSSProperties } from 'react';
import { flushSync } from 'react-dom';
import { Dropdown } from '@/components/Dropdown';
import source from '@/styles/tokens.css?raw';
import './tokens.css';

const groups = [
  { label: 'Text', prefix: 'color-text-', hint: 'Use inverse text on dark surfaces and subtle text for supporting details.' },
  { label: 'Surfaces', prefix: 'surface-', hint: 'Choose the base layer for a page, panel, navigation bar or map.' },
  { label: 'Backgrounds', prefix: 'color-background-', hint: 'Pair status fills with matching text. Use inverse text on bold actions.' },
  { label: 'Borders', prefix: 'color-border-', hint: 'Separate content, outline inputs and indicate keyboard focus.' },
  { label: 'Flights', prefix: 'color-flight-', hint: 'Show direction, routes and aircraft independently of flight status.' },
  { label: 'Typography', prefix: 'font-', hint: 'Use body for reading and display for headings and key figures.' },
  { label: 'Airport codes', prefix: 'code-', hint: 'Keep airport codes aligned across map labels, tickets and inputs.' },
  { label: 'Spacing', prefix: 'space-', hint: 'Use 100 for one spacing unit and section for responsive panel gaps.' },
  { label: 'Controls', prefix: 'size-', hint: 'Set minimum button heights and square icon targets.' },
  { label: 'Strokes', prefix: 'border-', hint: 'Reserve wider strokes for selection and keyboard focus.' },
  { label: 'Corners', prefix: 'radius-', hint: 'Use pill for variable widths and round for square elements.' },
  { label: 'Shadows', prefix: 'shadow-', hint: 'Match depth to the element’s position above the page.' },
  { label: 'Layers', prefix: 'layer-', hint: 'Order app navigation, full-screen maps and popups.' },
  { label: 'Opacity', prefix: 'opacity-', hint: 'Dim unavailable actions without hiding them.' },
  { label: 'Duration', prefix: 'duration-', hint: 'Use short feedback for controls and longer movement for layout changes.' },
  { label: 'Easing', prefix: 'ease-', hint: 'Use standard for entry and movement, exit for dismissal.' },
  { label: 'Transitions', prefix: 'transition-', hint: 'Keep hover, focus and press feedback consistent across controls.' },
];
const filters = ['All roles', ...groups.map(group => group.label)].map(label => ({ value: label, label }));

// Enumerate declarations, not the browser's unrelated custom properties. Read the active cascade for values.
const names = [...new Set(Array.from(source.matchAll(/^\s*--([\w-]+):/gm), match => match[1]))];
const catalog = groups.map(group => ({
  ...group,
  names: names.filter(name => `${name}-`.startsWith(group.prefix)),
}));

function readTokens() {
  const style = getComputedStyle(document.documentElement);
  return catalog.map(({ names, ...group }) => ({
    ...group,
    rows: names.map(name => ({ name, value: style.getPropertyValue(`--${name}`).trim() })),
  }));
}

function sample(name: string): CSSProperties {
  const token = `var(--${name})`;
  if (name.startsWith('color-') || name.startsWith('surface-')) return { background: token };
  if (name.startsWith('space-') || name.startsWith('size-')) return { width: token, height: 'var(--space-150)' };
  if (name.startsWith('radius-')) return { borderRadius: token };
  if (name.startsWith('border-')) return { borderBottom: `${token} solid currentColor`, height: 0, background: 'none' };
  if (name.startsWith('shadow-text-')) return { textShadow: token };
  if (name.startsWith('shadow-')) return { boxShadow: token, background: 'var(--surface-panel)' };
  if (name.startsWith('opacity-')) return { opacity: token };
  if (name.startsWith('font-size-')) return { fontSize: token };
  if (name.startsWith('font-weight-')) return { fontWeight: token };
  if (name.startsWith('font-leading-')) return { lineHeight: token };
  if (name.startsWith('font-tracking-')) return { letterSpacing: token };
  if (name.startsWith('font-')) return { fontFamily: token };
  if (name.startsWith('duration-')) return { transitionDuration: token };
  if (name.startsWith('ease-')) return { transitionTimingFunction: token };
  if (name.startsWith('transition-')) return { transition: token };
  return {};
}

function Preview({ name, value }: { name: string; value: string }) {
  let content;
  if (name.startsWith('code-')) content = <abbr>JFK</abbr>;
  else if (name.startsWith('font-leading-')) content = <>Aa<br />Aa</>;
  else if (name.startsWith('font-') || name.startsWith('shadow-text-')) content = 'Aa';
  else if (name.startsWith('layer-')) content = value;
  return (
    <span className="token-example" aria-hidden="true" data-token={name}>
      <span style={sample(name)}>{content}</span>
    </span>
  );
}

function Catalog() {
  const [tokens, setTokens] = useState(readTokens);
  const [query, setQuery] = useState('');
  const [role, setRole] = useState(filters[0].value);
  useEffect(() => {
    const update = () => setTokens(readTokens());
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);

  function selectRole(next: string) {
    if (document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      document.startViewTransition(() => flushSync(() => setRole(next)));
    } else setRole(next);
  }

  const search = query.trim().toLowerCase();
  const sections = tokens.filter(group => role === filters[0].value || role === group.label)
    .map(group => ({
      ...group,
      rows: group.rows.filter(({ name, value }) => `--${name} ${value}`.toLowerCase().includes(search)),
    }))
    .filter(group => group.rows.length);
  const count = sections.reduce((sum, group) => sum + group.rows.length, 0);
  return (
    <main className="token-catalog">
      <header>
        <div className="row between">
          <h1>Design tokens</h1>
          <span className="tag" role="status">{count} of {names.length}</span>
        </div>
        <div className="token-filters">
          <input type="search" aria-label="Search tokens" placeholder="Search by name or value" value={query}
            onChange={event => setQuery(event.target.value)} />
          <Dropdown label="Token role" items={filters} value={role} onChange={selectRole} />
        </div>
      </header>
      {sections.map(({ label, hint, rows }) => (
        <section className="panel" key={label}>
          <h2>{label}</h2>
          <p className="muted">{hint}</p>
          <dl>
            {rows.map(({ name, value }) => (
              <div key={name} className="token-row">
                <dt>
                  <Preview name={name} value={value} />
                  <code>--{name}</code>
                </dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
      {!count && <p className="muted">No matching tokens.</p>}
    </main>
  );
}

export default { title: 'Design Token/All tokens', component: Catalog };
export const Playground: StoryObj = { name: 'All tokens' };
