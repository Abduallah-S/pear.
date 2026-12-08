import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { TripSyncStatus } from '../../src/components/sharing/TripSharing';
import {
  describeSharedStatus,
  type SharedTripSnapshot,
} from '../../src/lib/storage/sharedTrip';

const baseSnapshot: SharedTripSnapshot = {
  id: '0e951b87-c943-4627-8d05-49af0955ffc8',
  revision: 1,
  hostId: 'host-1',
  hostActive: true,
  activeCollaborators: 0,
  hasCollaboratorJoined: false,
  trip: {
    id: 'trip-1',
    city: 'New York City',
    durationDays: 1,
    pacing: 'Moderate',
    selectedCategories: ['History'],
    days: [
      {
        dayNumber: 1,
        stops: [],
        totalWalkingMiles: 0,
        totalDwellHours: 0,
      },
    ],
    createdAt: '2026-12-05T12:00:00Z',
    lastUpdated: '2026-12-05T12:00:00Z',
  },
};

describe('shared trip status clarity', () => {
  it('distinguishes live presence, waiting, collaborator left, and host left states', () => {
    expect(
      describeSharedStatus({
        offline: false,
        saving: false,
        isHost: true,
        presencePeers: 1,
        snapshot: {
          ...baseSnapshot,
          activeCollaborators: 1,
          hasCollaboratorJoined: true,
        },
        notice: '',
      }),
    ).toMatchObject({
      tone: 'live',
      label: 'Live · Connected with collaborator',
    });

    expect(
      describeSharedStatus({
        offline: false,
        saving: false,
        isHost: true,
        presencePeers: 0,
        snapshot: baseSnapshot,
        notice: '',
      }),
    ).toMatchObject({
      tone: 'active',
      label: 'Waiting for collaborator to open link',
    });

    expect(
      describeSharedStatus({
        offline: false,
        saving: false,
        isHost: true,
        presencePeers: 0,
        snapshot: {
          ...baseSnapshot,
          activeCollaborators: 0,
          hasCollaboratorJoined: true,
        },
        notice: '',
      }),
    ).toMatchObject({
      tone: 'warning',
      label: 'Collaborator left · Only you are on this link',
    });

    expect(
      describeSharedStatus({
        offline: false,
        saving: false,
        isHost: false,
        presencePeers: 0,
        snapshot: {
          ...baseSnapshot,
          hostActive: false,
          activeCollaborators: 1,
          hasCollaboratorJoined: true,
        },
        notice: '',
      }),
    ).toMatchObject({
      tone: 'warning',
      label: 'Host left this session · Link stays active',
    });
  });

  it('renders clear local vs shared sync indicators', () => {
    const localMarkup = renderToStaticMarkup(
      createElement(TripSyncStatus, { hasEditLink: false }),
    );
    expect(localMarkup).toContain('Local itinerary · Only on this device');

    const warningMarkup = renderToStaticMarkup(
      createElement(TripSyncStatus, {
        hasEditLink: true,
        status: {
          tone: 'warning',
          label: 'Host left this session · Link stays active',
          detail: 'Your edits still save to this link.',
        },
      }),
    );
    expect(warningMarkup).toContain('Host left this session · Link stays active');
    expect(warningMarkup).toContain('Your edits still save to this link.');
    expect(warningMarkup).not.toContain('Leave shared trip');

    const withLeaveMarkup = renderToStaticMarkup(
      createElement(TripSyncStatus, {
        hasEditLink: true,
        status: {
          tone: 'live',
          label: 'Live · Connected with collaborator',
        },
        onLeave: () => {},
      }),
    );
    expect(withLeaveMarkup).toContain('aria-label="Leave shared trip"');
    expect(withLeaveMarkup).toContain('>Leave<');
  });
});
