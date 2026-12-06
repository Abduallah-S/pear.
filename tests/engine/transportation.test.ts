import { describe, expect, it } from 'vitest';
import {
  estimateTransportMinutes,
  recalculateDaySchedule,
  recalculateEditedDay,
  recalculateTransportationDay,
  retainTransportation,
  transportChoiceFor,
  transportLegKey,
  transportScheduleOptions,
  type TransportChoice,
  type TripWithTransportation,
} from '../../src/engine/recalculate';
import {
  SchedulingError,
  validateSavedSchedule,
  type ScheduleOptions,
} from '../../src/engine/scheduleConstraints';
import { createStop, firstVenue, secondVenue, thirdVenue } from './fixtures';

const lunch = { ...thirdVenue, id: 'lunch' };
const dinner = { ...thirdVenue, id: 'dinner' };
const firstLeg = transportLegKey(firstVenue, secondVenue);
const dinnerLeg = transportLegKey(thirdVenue, dinner);
const options: ScheduleOptions = {
  validationMode: 'manual',
  estimateTravel: () => ({
    mode: 'walking',
    distanceMiles: 0.3,
    durationMinutes: 10,
  }),
};

function createDay(dayNumber = 1) {
  return recalculateDaySchedule(
    {
      dayNumber,
      stops: [
        createStop(firstVenue, dayNumber, `day-${dayNumber}-first`),
        createStop(secondVenue, dayNumber, `day-${dayNumber}-second`),
        {
          ...createStop(lunch, dayNumber, `day-${dayNumber}-lunch`),
          isMealSlot: true,
        },
        createStop(thirdVenue, dayNumber, `day-${dayNumber}-third`),
        {
          ...createStop(dinner, dayNumber, `day-${dayNumber}-dinner`),
          isMealSlot: true,
        },
      ],
      totalWalkingMiles: 0,
      totalDwellHours: 0,
    },
    undefined,
    options,
  );
}

describe('transportation edits', () => {
  it.each([
    ['subway', 0.9],
    ['walk', 1.2],
  ] as const)(
    'applies a custom %s duration while preserving stop order and protected meal windows',
    (mode, walkingMiles) => {
      const day = createDay();
      const transportation = { [firstLeg]: { mode, minutes: 17 } };
      const updated = recalculateTransportationDay(
        day,
        transportation,
        options,
      );

      expect(updated.stops.map((stop) => stop.id)).toEqual(
        day.stops.map((stop) => stop.id),
      );
      expect(updated.stops[0]).toEqual(day.stops[0]);
      expect(updated.stops[1].transitBufferMinutes).toBe(32);
      expect(updated.stops[1].travelFromPrevious?.durationMinutes).toBe(17);
      expect(updated.stops.map((stop) => stop.arrivalTime)).toEqual([
        '9:00 AM',
        '10:32 AM',
        '12:27 PM',
        '1:52 PM',
        '6:30 PM',
      ]);
      expect(updated.totalWalkingMiles).toBe(walkingMiles);

      const restored: Pick<TripWithTransportation, 'days' | 'transportation'> =
        JSON.parse(JSON.stringify({ days: [updated], transportation }));
      expect(
        validateSavedSchedule(
          restored.days[0],
          transportScheduleOptions(options, restored.transportation),
        ),
      ).toBe(true);
    },
  );

  it.each(['walk', 'subway', 'bus', 'bike', 'drive'] as const)(
    'uses the displayed %s estimate when no duration was entered',
    (mode) => {
      const choice: TransportChoice = { mode };
      const adjusted = transportScheduleOptions({}, { [firstLeg]: choice });
      const travel = adjusted.estimateTravel?.(firstVenue, secondVenue);

      expect(travel?.durationMinutes).toBe(
        estimateTransportMinutes(firstVenue, secondVenue, mode),
      );
      expect(travel?.durationMinutes).toBeGreaterThan(0);
    },
  );

  it('keeps choices only for consecutive legs in the same direction', () => {
    const day = createDay();
    const transportation: TripWithTransportation['transportation'] = {
      [firstLeg]: { mode: 'bus', minutes: 24 },
      [dinnerLeg]: { mode: 'bike', minutes: 7 },
    };
    const [first, second, ...laterStops] = day.stops;
    const adjusted = transportScheduleOptions(options, transportation);

    expect(adjusted.estimateTravel?.(secondVenue, firstVenue)).toEqual(
      options.estimateTravel?.(secondVenue, firstVenue),
    );
    expect(
      retainTransportation(
        [{ ...day, stops: [second, first, ...laterStops] }],
        transportation,
      ),
    ).toEqual({ [dinnerLeg]: { mode: 'bike', minutes: 7 } });
  });

  it('applies a choice only to the specified day when a later day repeats a leg', () => {
    const firstDay = createDay();
    const seventhDay = createDay(7);
    const seventhDayLeg = transportLegKey(firstVenue, secondVenue, 7);
    const transportation = {
      [seventhDayLeg]: { mode: 'bike', minutes: 12 },
      [dinnerLeg]: { mode: 'bus', minutes: 9 },
    } as const;
    const first = recalculateTransportationDay(
      firstDay,
      transportation,
      options,
    );
    const seventh = recalculateTransportationDay(
      seventhDay,
      transportation,
      options,
    );

    expect(first.stops[1].travelFromPrevious?.durationMinutes).toBe(10);
    expect(seventh.stops[1].travelFromPrevious?.durationMinutes).toBe(12);
    expect(
      transportChoiceFor(transportation, firstVenue, secondVenue, 1),
    ).toBeUndefined();
    expect(transportChoiceFor(transportation, thirdVenue, dinner, 1)).toEqual(
      transportation[dinnerLeg],
    );
    expect(
      retainTransportation([firstDay, seventhDay], transportation),
    ).toEqual(transportation);
    expect(retainTransportation([firstDay], transportation)).toEqual({
      [dinnerLeg]: transportation[dinnerLeg],
    });
  });

  it.each([
    [7, 'Relaxed'],
    [2, 'Packed'],
  ] as const)(
    'allows separate-day revisits on %i-day %s trips',
    (durationDays, pacing) => {
      const days = Array.from({ length: durationDays }, (_, index) =>
        createDay(index + 1),
      );
      const trip: TripWithTransportation = {
        id: 'calendar-trip',
        city: 'New York City',
        durationDays,
        pacing,
        selectedCategories: ['History'],
        days,
        createdAt: '2026-12-05T00:00:00Z',
        lastUpdated: '2026-12-05T00:00:00Z',
      };
      const lastDay = days[durationDays - 1];

      expect(
        recalculateEditedDay(trip, durationDays, lastDay.stops, options),
      ).toEqual(lastDay);
      expect(() =>
        recalculateEditedDay(
          trip,
          durationDays,
          [...lastDay.stops, lastDay.stops[0]],
          options,
        ),
      ).toThrow('one day');
    },
  );

  it('preserves saved waiting time before the edited leg', () => {
    const day = createDay();
    day.stops[1] = {
      ...day.stops[1],
      arrivalTime: '10:35 AM',
      departureTime: '12:05 PM',
    };
    day.stops[2] = {
      ...day.stops[2],
      arrivalTime: '12:30 PM',
      departureTime: '1:30 PM',
    };
    const leg = transportLegKey(lunch, thirdVenue);
    const updated = recalculateTransportationDay(
      day,
      { [leg]: { mode: 'bike', minutes: 10 } },
      options,
      3,
    );

    expect(updated.stops.slice(0, 3)).toEqual(day.stops.slice(0, 3));
    expect(updated.stops[3].arrivalTime).toBe('1:55 PM');
  });

  it('rejects an infeasible duration without mutating the saved day', () => {
    const day = createDay();
    const snapshot = structuredClone(day);

    expect(() =>
      recalculateTransportationDay(
        day,
        { [firstLeg]: { mode: 'drive', minutes: 500 } },
        options,
      ),
    ).toThrow(SchedulingError);
    expect(day).toEqual(snapshot);
  });
});
