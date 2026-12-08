import { describe, expect, it } from 'vitest';
import { formatStopAddress } from '../../src/components/timeline/formatStopAddress';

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
});
