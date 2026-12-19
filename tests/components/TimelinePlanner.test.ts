import { createElement, createRef } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import {
  abbreviateUnitedStates,
  formatStopAddress,
} from '../../src/components/timeline/formatStopAddress';
import { TimelinePlanner } from '../../src/components/timeline/TimelinePlanner';
import type { LocalItinerary } from '../../src/lib/discovery/selectedItinerary';

// The heading renders in Node. Browser coverage exercises the actual Leaflet map.
vi.mock('../../src/components/timeline/ItineraryMap', () => ({
  default: () => null,
}));

describe('timeline stop addresses', () => {
  it('removes the repeated venue name and abbreviates the United States', () => {
    expect(
      formatStopAddress(
        'The Westbury Inn',
        'The Westbury Inn, 673 Flatbush Avenue, New York, NY 11225, United States of America',
      ),
    ).toBe('673 Flatbush Avenue, New York, NY 11225, USA');
  });

  it('keeps addresses without a repeated venue name unchanged', () => {
    expect(
      formatStopAddress('Example Museum', '2 Main Street, London, UK'),
    ).toBe('2 Main Street, London, UK');
  });

  it('abbreviates trailing United States labels for itinerary headings', () => {
    expect(
      abbreviateUnitedStates(
        'Brooklyn, New York, NY, United States of America',
      ),
    ).toBe('Brooklyn, New York, NY, USA');
  });
});

describe('timeline planner header', () => {
  it('omits the hero tagline and abbreviates United States of America in the itinerary heading', () => {
    const trip: LocalItinerary = {
      id: 'trip-brooklyn',
      city: 'Brooklyn, New York, NY, United States of America',
      destination: {
        id: 'geo:brooklyn',
        label: 'Brooklyn, New York, NY, United States of America',
        lat: 40.6782,
        lng: -73.9442,
        countryCode: 'us',
      },
      durationDays: 3,
      pacing: 'Moderate',
      selectedCategories: ['History'],
      days: [
        {
          dayNumber: 1,
          stops: [],
          totalWalkingMiles: 0,
          totalDwellHours: 0,
        },
        {
          dayNumber: 2,
          stops: [],
          totalWalkingMiles: 0,
          totalDwellHours: 0,
        },
        {
          dayNumber: 3,
          stops: [],
          totalWalkingMiles: 0,
          totalDwellHours: 0,
        },
      ],
      createdAt: '2026-12-05T12:00:00Z',
      lastUpdated: '2026-12-05T12:00:00Z',
    };

    const markup = renderToStaticMarkup(
      createElement(TimelinePlanner, {
        trip,
        activeDay: 1,
        activeSchedule: trip.days[0],
        onDayChange: () => {},
        onSelectStop: () => {},
        onMoveStop: () => {},
        onRemoveStop: () => {},
        onSwapStop: () => {},
        onChangeTransport: () => undefined,
        nearbyDiscovery: null,
        addStopSlideoutRef: createRef(),
      }),
    );

    expect(markup).toContain(
      '<h1 class="editorial-heading">Brooklyn, New York, NY, USA</h1>',
    );
    expect(markup).not.toContain('A little more living.');
    expect(markup).not.toContain('UNITED STATES OF AMERICA');
    expect(markup).toContain('3 days');
    expect(markup).toContain('Moderate pace');
  });
});
