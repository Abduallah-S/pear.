import { createElement, type ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { TripSetupForm } from '../../src/components/onboarding/TripSetupForm';

const noop = () => {};
const setup: ComponentProps<typeof TripSetupForm> = {
  durationDays: 2,
  tripDates: { start: '', end: '' },
  pacing: 'Moderate',
  selectedCategories: ['History', 'Food'],
  hasDestination: true,
  onDurationChange: noop,
  onDatesChange: noop,
  onPacingChange: noop,
  onCategoriesChange: noop,
  onGenerate: noop,
  onGenerateLive: noop,
  onCancelLive: noop,
  liveLoading: false,
};

function dateTrigger(markup: string) {
  const fieldId = markup.match(
    /<label\b[^>]* for="([^"]+)"[^>]*>Trip dates \(optional\)<\/label>/,
  )?.[1];
  return markup
    .match(/<button\b[^>]*>/g)
    ?.find((button) => button.includes(` id="${fieldId}"`));
}

function enabledDecemberDays(markup: string) {
  return Array.from(
    markup.matchAll(
      /<button\b[^>]*aria-label="\w+, December (\d+), 2026"[^>]*>/g,
    ),
  )
    .filter(([button]) => !button.includes('disabled=""'))
    .map(([, day]) => Number(day));
}

const calendarLabel = 'role="dialog" aria-label="Choose trip dates"';
const setupWithStartDate = {
  ...setup,
  durationDays: undefined,
  tripDates: { start: '2026-12-04', end: '' },
};
const setupWithDates: ComponentProps<typeof TripSetupForm> = {
  ...setupWithStartDate,
  durationDays: 3,
  tripDates: { ...setupWithStartDate.tripDates, end: '2026-12-06' },
};

describe('trip setup single calendar choices', () => {
  it('renders one date range trigger and seven explicit undated durations', () => {
    const markup = renderToStaticMarkup(createElement(TripSetupForm, setup));
    const trigger = dateTrigger(markup);

    expect(trigger).toContain('aria-haspopup="dialog"');
    expect(trigger).not.toContain('disabled=""');
    expect(markup).toContain('Select dates');
    expect(markup).toContain('Trip dates');
    expect(markup).toContain('Trip dates (optional)');
    expect(markup).toContain('Trip length');
    expect(markup.match(/class="sr-only">[1-7] days?<\/span>/g)).toHaveLength(
      7,
    );
    expect(markup).not.toContain('Tell us what sounds good.');
    expect(markup).not.toContain('Start date');
    expect(markup).not.toContain('End date');
  });

  it('enables only the seven days beginning on the start date while picking an end date', () => {
    const markup = renderToStaticMarkup(
      createElement(TripSetupForm, setupWithStartDate),
    );

    expect(markup).toContain(calendarLabel);
    expect(markup).toContain('Select end date (up to 7 days)');
    const calendar = markup.slice(markup.indexOf(calendarLabel));
    expect(enabledDecemberDays(calendar)).toEqual([4, 5, 6, 7, 8, 9, 10]);
  });

  it('displays the selected date range, duration summary, and Clear dates button', () => {
    const markup = renderToStaticMarkup(
      createElement(TripSetupForm, setupWithDates),
    );

    expect(markup).toContain('12/04/2026 – 12/06/2026 (3 days)');
    expect(markup).toContain('Clear dates');
    expect(markup).not.toContain('Trip length');
    const calendar = markup.slice(markup.indexOf(calendarLabel));
    expect(enabledDecemberDays(calendar)).toEqual(
      expect.arrayContaining([1, 11]),
    );
  });

  it.each([
    { dateState: 'empty', props: setup, disabled: false },
    { dateState: 'partial', props: setupWithStartDate, disabled: true },
    { dateState: 'valid', props: setupWithDates, disabled: false },
  ])(
    'sets both Generate actions for $dateState dates',
    ({ props, disabled }) => {
      const markup = renderToStaticMarkup(createElement(TripSetupForm, props));

      for (const label of [
        'Generate my itinerary',
        'Generate NYC from the offline catalog',
      ]) {
        const button = markup.match(
          new RegExp(`<button\\b[^>]*>(?=\\s*${label}\\b)`),
        )?.[0];
        expect(button).toBeDefined();
        expect(button?.includes(' disabled=""')).toBe(disabled);
      }
    },
  );

  it('shows real progress and a cancellation control while generation is running', () => {
    const markup = renderToStaticMarkup(
      createElement(TripSetupForm, {
        ...setup,
        liveLoading: true,
        liveProgress:
          'Searching nearby venues… 16 eligible venues out of 18 checked.',
      }),
    );

    expect(markup).toContain('aria-busy="true"');
    expect(markup).toContain('16 eligible venues out of 18 checked');
    expect(markup).toContain('Cancel generation');
  });
});

describe('fresh planning preferences', () => {
  it.each([
    { durationDays: undefined },
    { pacing: null },
    { selectedCategories: [] },
    { hasDestination: false },
  ])('requires each input for worldwide generation', (missing) => {
    const markup = renderToStaticMarkup(
      createElement(TripSetupForm, { ...setup, ...missing }),
    );
    expect(
      markup.match(/<button[^>]*>(?=Generate my itinerary)/)?.[0],
    ).toContain('disabled=""');
  });

  it('renders no pressed choices for a blank draft', () => {
    const markup = renderToStaticMarkup(
      createElement(TripSetupForm, {
        ...setup,
        hasDestination: false,
        durationDays: undefined,
        pacing: null,
        selectedCategories: [],
      }),
    );
    expect(markup).not.toContain('aria-pressed="true"');
    expect(markup).toContain(
      'Choose a destination, a trip length, a pace and at least one interest.',
    );
  });
});
