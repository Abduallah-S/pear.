import { History, MapPin } from 'lucide-react';

interface ResumeTripProps {
  destination: string;
  days: number;
  status: string;
  onResume: () => void;
}

export function ResumeTrip({
  destination,
  days,
  status,
  onResume,
}: ResumeTripProps) {
  return (
    <section className="resume-trip" aria-labelledby="resume-trip-heading">
      <h2 id="resume-trip-heading">
        <History size={17} aria-hidden="true" /> Pick up where you left off
      </h2>
      <div className="resume-trip-row">
        <span className="resume-trip-pin">
          <MapPin size={19} aria-hidden="true" />
        </span>
        <div>
          <strong>{destination}</strong>
          <p>
            {days}-day trip · {status}
          </p>
        </div>
        <button type="button" className="ghost-button" onClick={onResume}>
          Resume trip
        </button>
      </div>
    </section>
  );
}
