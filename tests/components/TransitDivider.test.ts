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

    expect(markup).toContain('Edit travel');
    expect(markup).toContain('Travel mode');
    expect(markup).toContain('Travel time (minutes)');
    expect(markup).toContain('Apply');
    expect(markup.match(/<option\b/g)).toHaveLength(travelModes.length);
    for (const [mode] of travelModes) {
      expect(markup).toContain(`<option value="${mode}"`);
    }
    expect(markup).toMatch(/<option value="bus"[^>]*selected/);
    expect(markup).toMatch(/<input[^>]*type="number"/);
    expect(markup).toContain('Bus · 32 min entered');
  });
});
