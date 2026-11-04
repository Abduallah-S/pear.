import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { TransitDivider } from '../../src/components/timeline/TransitDivider';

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
