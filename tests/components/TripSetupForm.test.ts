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
  onDurationChange: noop,
  onDatesChange: noop,
  onPacingChange: noop,
  onCategoriesChange: noop,
  onGenerate: noop,
  onGenerateLive: noop,
  onCancelLive: noop,
  liveLoading: false,
};

function dateTrigger(markup: string, label: 'Start date' | 'End date') {
  const fieldId = markup.match(
    new RegExp(`<label\\b[^>]* for="([^"]+)"[^>]*>${label}</label>`),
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

const startCalendarLabel = 'role="dialog" aria-label="Choose a start date"';
const endCalendarLabel = 'role="dialog" aria-label="Choose an end date"';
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

describe('trip setup calendar choices', () => {
  it('disables the end-date calendar until a start date is chosen', () => {
    const markup = renderToStaticMarkup(createElement(TripSetupForm, setup));
    const startTrigger = dateTrigger(markup, 'Start date');
    const endTrigger = dateTrigger(markup, 'End date');

    expect(startTrigger).toContain('aria-haspopup="dialog"');
    expect(startTrigger).not.toContain('disabled=""');
    expect(endTrigger).toContain('aria-haspopup="dialog"');
    expect(endTrigger).toContain('disabled=""');
    expect(markup).toContain('mm/dd/yyyy');
    expect(markup).toContain('Trip dates (optional)');
    expect(markup).toContain('How many days?');
  });

  it('allows choosing a start date beyond the end-date calendar bounds', () => {
    const markup = renderToStaticMarkup(
      createElement(TripSetupForm, setupWithStartDate),
    );

    expect(markup).toContain(startCalendarLabel);
    expect(markup).toContain(endCalendarLabel);
    const startCalendar = markup.slice(
      markup.indexOf(startCalendarLabel),
      markup.indexOf(endCalendarLabel),
    );
    expect(enabledDecemberDays(startCalendar)).toEqual(
      expect.arrayContaining([1, 11]),
    );
  });

  it('enables only the seven days beginning on the start date in the end calendar', () => {
    const markup = renderToStaticMarkup(
      createElement(TripSetupForm, setupWithStartDate),
    );

    expect(markup).toContain(endCalendarLabel);
    const endCalendar = markup.slice(markup.indexOf(endCalendarLabel));
    expect(enabledDecemberDays(endCalendar)).toEqual([4, 5, 6, 7, 8, 9, 10]);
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
      if (props.tripDates.start) expect(markup).not.toContain('How many days?');
    },
  );
});
