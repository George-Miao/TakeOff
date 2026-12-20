import type { Meta } from '@storybook/react-vite';
import { useArgs } from 'storybook/preview-api';
import { RotateCcw } from 'lucide-react';
import { AirportExamples, airportSession } from './AirportExamples';
import { Button } from '@/components/Button';
import './mono-lab.css';

type Typography = { weight: number; width: number; letterSpacing: number };

function range(name: string, min: number, max: number, step: number) {
  return { name, control: { type: 'range' as const, min, max, step } };
}

const units = { weight: '', width: '%', letterSpacing: 'em' };

export function monoLab(font: 'Martian Mono' | 'Victor Mono') {
  const victor = font === 'Victor Mono';
  const axes = {
    weight: range('Weight', 100, victor ? 700 : 800, 1),
    width: range(victor ? 'Width (scaled)' : 'Width', 75, 112.5, 0.1),
    letterSpacing: range('Letter spacing', -0.08, 0.16, 0.005),
  };

  function Playground() {
    const [values, update, reset] = useArgs<Typography>();
    return (
      <main className="mono-lab" data-scaled={victor && values.width !== 100 || undefined}>
        {/* Mount the override with this story, including its portaled menus and dialogs. */}
        <style>{`
          :root:has(.mono-lab) {
            --font-code: '${font}', ui-monospace, monospace;
            --code-weight: ${Number(values.weight)};
            --code-width: ${victor ? 100 : Number(values.width)}%;
            --code-spacing: ${Number(values.letterSpacing)}em;
            --code-scale: ${Number(values.width) / 100};
          }
        `}</style>
        <header className="mono-tools">
          <div className="mono-inner">
            <h1>{font}</h1>
            {(Object.keys(axes) as (keyof Typography)[]).map((key) => {
              const { name, control: { min, max, step } } = axes[key];
              const value = `${values[key]}${units[key]}`;
              return (
                <div key={key} className="mono-axis">
                  <label htmlFor={key}>{name}</label>
                  <output htmlFor={key}>{value}</output>
                  <input
                    type="range" id={key} min={min} max={max} step={step}
                    value={values[key]} aria-valuetext={value}
                    onChange={(event) => update({ [key]: event.currentTarget.valueAsNumber })}
                  />
                </div>
              );
            })}
            <Button onClick={() => reset()}>
              <RotateCcw size={15} aria-hidden /> Reset
            </Button>
          </div>
        </header>
        <AirportExamples />
      </main>
    );
  }

  return {
    parameters: { session: airportSession },
    args: victor
      ? { weight: 700, width: 100, letterSpacing: 0.04 }
      : { weight: 600, width: 75, letterSpacing: 0.02 },
    argTypes: axes,
    render: Playground,
  } satisfies Meta<Typography>;
}
