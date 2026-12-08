import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { TransitDivider } from '../../src/components/timeline/TransitDivider';
import type { TransportChoice } from '../../src/engine/recalculate';
import { createStop, firstVenue, secondVenue } from '../engine/fixtures';

describe('travel feasibility warning', () => {
  it.each([44, 45, 46])(
    'renders the correct warning at %i travel minutes',
    (durationMinutes) => {
      const markup = renderToStaticMarkup(
        createElement(TransitDivider, {
          estimate: { durationMinutes, distanceMiles: 2.3, mode: 'walking' },
        }),
      );
      expect(markup.includes('Long walk:')).toBe(durationMinutes > 45);
      expect(markup).toContain('15 min buffer');
      expect(markup).toContain(`${durationMinutes} min`);
    },
  );

  it('does not show a travel leg or warning without an estimate', () => {
    expect(renderToStaticMarkup(createElement(TransitDivider))).toBe('');
  });
});

const from = createStop(firstVenue);
const to = {
  ...createStop(secondVenue),
  travelFromPrevious: {
    distanceMiles: 2.3,
    durationMinutes: 19,
    mode: 'walking' as const,
  },
};

const travelModes: [TransportChoice['mode'], string][] = [
  ['walk', 'walking'],
  ['subway', 'transit'],
  ['bus', 'transit'],
  ['bike', 'bicycling'],
  ['drive', 'driving'],
];

describe('transportation between stops', () => {
  it.each(travelModes)(
    'opens %s directions for the selected leg',
    (mode, mapsMode) => {
      const markup = renderToStaticMarkup(
        createElement(TransitDivider, {
          estimate: to.travelFromPrevious,
          from,
          to,
          choice: { mode },
        }),
      );
      const href = markup.match(/href="([^"]+)"/)?.[1];
      expect(href).toBeDefined();
      const route = new URL(href!.replaceAll('&amp;', '&'));

      expect(route.origin + route.pathname).toBe(
        'https://www.google.com/maps/dir/',
      );
      expect(route.searchParams.get('api')).toBe('1');
      expect(route.searchParams.get('origin')).toBe(
        `${firstVenue.lat},${firstVenue.lng}`,
      );
      expect(route.searchParams.get('destination')).toBe(
        `${secondVenue.lat},${secondVenue.lng}`,
      );
      expect(route.searchParams.get('travelmode')).toBe(mapsMode);
    },
  );

  it('offers all modes and an editable duration with the saved values', () => {
    const markup = renderToStaticMarkup(
      createElement(TransitDivider, {
        estimate: to.travelFromPrevious,
        from,
        to,
        choice: { mode: 'bus', minutes: 32 },
        onApply: () => undefined,
      }),
    );

    expect(markup).toContain('aria-label="Edit travel time: 32 min entered"');
    expect(markup).toContain('aria-label="Travel mode: Bus"');
    expect(markup).toContain('aria-label="Travel time in minutes"');
    expect(markup).toContain('Leave blank to use the estimate.');
    expect(markup).toMatch(/<button type="submit"[^>]*>Apply<\/button>/);
    const options = Array.from(
      markup.matchAll(
        /<button[^>]*class="transit-mode-option[^"]*" aria-pressed="(true|false)">.*?<\/svg>(\w+)<\/button>/g,
      ),
      ([, pressed, label]) => ({ label, pressed }),
    );
    expect(options).toEqual([
      { label: 'Walk', pressed: 'false' },
      { label: 'Subway', pressed: 'false' },
      { label: 'Bus', pressed: 'true' },
      { label: 'Bike', pressed: 'false' },
      { label: 'Drive', pressed: 'false' },
    ]);
    expect(markup).toMatch(/<input[^>]*type="number"/);
  });
});
