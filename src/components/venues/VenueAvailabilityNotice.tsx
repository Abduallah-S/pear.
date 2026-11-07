import type { ManualVenueAvailability } from '../../lib/venueFilters';

interface VenueAvailabilityNoticeProps {
  availability?: ManualVenueAvailability;
}

export function VenueAvailabilityNotice({
  availability,
}: VenueAvailabilityNoticeProps) {
  return (
    <div
      className="my-2 text-sm text-slate-900"
      data-availability={availability?.status ?? 'provisional'}
    >
      <strong className="block">
        {availability?.label ?? 'Availability unverified'}
      </strong>
      {(availability?.message || !availability) && (
        <span className="block">
          {availability?.message ??
            'Load the catalog and confirm hours before visiting. Planned times are unverified.'}
        </span>
      )}
    </div>
  );
}
