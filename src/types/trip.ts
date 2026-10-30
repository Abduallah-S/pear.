// src/types/trip.ts

export type PacingStyle = 'Relaxed' | 'Moderate' | 'Packed';
export type Category =
  'History' | 'Art' | 'Food' | 'Nature' | 'Architecture' | 'Nightlife';
export type TimeBlock = 'Morning' | 'Afternoon' | 'Evening';

export interface Venue {
  id: string;
  name: string;
  category: Category;
  lat: number;
  lng: number;
  address: string;
  dwellTimeMinutes: number;
  costTier: '$' | '$$' | '$$$' | '$$$$';
  openingHour: number; // 24-hr format (e.g., 9 for 9:00 AM)
  closingHour: number; // 24-hr format (e.g., 18 for 6:00 PM)
  description: string;
  imageUrl?: string;
}

export interface TravelEstimate {
  distanceMiles: number;
  durationMinutes: number;
  mode: 'walking';
}

export interface ScheduledStop {
  id: string; // unique stop instance ID
  venueId: string;
  venue: Venue;
  dayNumber: number; // 1, 2, or 3
  timeBlock: TimeBlock;
  arrivalTime: string; // "09:30 AM"
  departureTime: string; // "11:00 AM"
  isMealSlot?: boolean;
  transitBufferMinutes: number; // estimated travel time from the previous stop
  travelFromPrevious?: TravelEstimate;
}

export interface DaySchedule {
  dayNumber: number;
  stops: ScheduledStop[];
  totalWalkingMiles: number;
  totalDwellHours: number;
}

export interface TripState {
  id: string;
  city: 'New York City';
  durationDays: 1 | 2 | 3;
  pacing: PacingStyle;
  selectedCategories: Category[];
  days: DaySchedule[];
  createdAt: string;
  lastUpdated: string;
}
