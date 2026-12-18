import { http, HttpResponse } from 'msw';
import { fireEvent, userEvent } from 'storybook/test';
import type { Match, Provider, Search } from '@shared/model';
import { flight, id, instant, report } from './fixtures';
import { type Form, overnight, press } from './editor';

export const byNumber = { number: 'ba 178', date: '2026-06-15' };
export const byRoute = { from: 'JFK', to: 'LHR', date: byNumber.date };
export const historical = { ...byNumber, date: '2026-05-10' };

// Keep later searches interactive: clearing or changing the query can produce a different result.
export function searchResults(provider: Provider) {
  const source = provider === 'FlightAware' ? 'flightaware' : 'aerodatabox';
  const matches: Match[] = [
    {
      flight: flight({
        id: id(44), source, airline: 'British Airways', departureTerminal: '8', arrivalTerminal: '5',
        departureGate: '12B', aircraft: 'Boeing 777-300ER',
      }),
      report: report({ source: provider, status: 'delayed', gate: '14', departure: instant(155), arrival: instant(575) }),
    },
    {
      flight: flight({
        id: id(45), source, number: 'AA100', airline: 'American Airlines',
        departure: instant(350), arrival: instant(775),
      }),
      report: report({ source: provider, status: 'canceled' }),
    },
    { flight: { ...overnight, source } },
    {
      flight: flight({
        id: id(46), source, date: historical.date,
        departure: '2026-05-10T14:00:00Z', arrival: '2026-05-10T21:00:00Z',
      }),
    },
  ];
  const search = http.post<{}, Search>('*/api/search', async ({ request }) => {
    const query = await request.json();
    return HttpResponse.json(matches.filter(({ flight }) =>
      flight.date === query.date && ('number' in query
        ? flight.number === query.number
        : flight.from === query.from && flight.to === query.to),
    ));
  });
  return { msw: { handlers: [search] } };
}

export async function airportInput(form: Form, name: string, value: string) {
  await userEvent.type(form.getByRole('combobox', { name }), value);
  await userEvent.tab();
}

export async function fillSearch(form: Form, query: Search) {
  if ('number' in query) {
    await userEvent.type(form.getByRole('textbox', { name: 'Flight number' }), query.number);
  } else {
    await press(form, 'Route');
    await airportInput(form, 'From', query.from);
    await airportInput(form, 'To', query.to);
  }
  await fireEvent.change(form.getByLabelText(/^Departure date/), { target: { value: query.date } });
}

export async function search(form: Form, query: Search) {
  await fillSearch(form, query);
  await press(form, 'Search flights');
}
