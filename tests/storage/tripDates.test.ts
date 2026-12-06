import { describe, expect, it } from 'vitest';
import { tripDateAt, tripDateDuration } from '../../src/lib/storage/tripDates';

describe('calendar trip dates', () => {
  it.each([
    ['2027-03-14', '2027-03-14', 1],
    ['2027-03-12', '2027-03-18', 7],
    ['2026-12-28', '2027-01-03', 7],
    ['2028-02-27', '2028-03-02', 5],
  ] as const)('counts %s through %s inclusively', (start, end, days) => {
    expect(tripDateDuration(start, end)).toBe(days);
    expect(tripDateAt(start, days - 1)).toBe(end);
  });

  it.each([
    ['2027-03-12', '2027-03-19'],
    ['2027-03-12', '2027-03-11'],
    ['', '2027-03-12'],
    ['2027-03-12', ''],
    ['2027-02-29', '2027-03-01'],
    ['0000-12-31', '0001-01-01'],
  ])('rejects the range %s through %s', (start, end) => {
    expect(tripDateDuration(start, end)).toBeUndefined();
  });

  it('returns an empty date for invalid input or a year beyond 9999', () => {
    expect(tripDateAt('2027-02-29', 1)).toBe('');
    expect(tripDateAt('9999-12-31', 1)).toBe('');
  });
});
