import type { PacingStyle } from '../types/trip';
import { SchedulingError } from './schedulingError';

export const PACE_ACTIVITY_TARGETS: Readonly<Record<PacingStyle, number>> = {
  Relaxed: 2,
  Moderate: 3,
  Packed: 4,
};

export const PREFERRED_MEAL_WALKING_MILES = 0.5;

export interface PlanningPolicy {
  readonly maxMealWalkingMiles: number;
  readonly minimumActivities: Readonly<Partial<Record<PacingStyle, number>>>;
}

export const STRICT_PLANNING_POLICY: PlanningPolicy = {
  maxMealWalkingMiles: PREFERRED_MEAL_WALKING_MILES,
  minimumActivities: {},
};

export const MANHATTAN_MVP_POLICY: PlanningPolicy = {
  maxMealWalkingMiles: 2,
  minimumActivities: { Moderate: 2 },
};

// Change this one setting to STRICT_PLANNING_POLICY to disable the UI fallback.
// Automatic generation uses this policy; manual customization treats geography
// as advisory through the explicit manual validation mode.
export const ACTIVE_PLANNING_POLICY = MANHATTAN_MVP_POLICY;

export function mealWalkingLimit(
  policy: PlanningPolicy = STRICT_PLANNING_POLICY,
): number {
  if (
    !Number.isFinite(policy.maxMealWalkingMiles) ||
    policy.maxMealWalkingMiles < PREFERRED_MEAL_WALKING_MILES
  )
    throw new SchedulingError(
      'The meal walking limit must be at least 0.5 miles.',
    );
  return policy.maxMealWalkingMiles;
}

export function mealWalkingAttempts(policy?: PlanningPolicy): number[] {
  return [...new Set([PREFERRED_MEAL_WALKING_MILES, mealWalkingLimit(policy)])];
}

export function activityTargets(
  pacing: PacingStyle,
  policy: PlanningPolicy = STRICT_PLANNING_POLICY,
): number[] {
  const target = PACE_ACTIVITY_TARGETS[pacing];
  const minimum = policy.minimumActivities[pacing] ?? target;
  if (!Number.isInteger(minimum) || minimum < 1 || minimum > target)
    throw new SchedulingError(
      'The fallback activity count must be within the requested pacing target.',
    );
  return Array.from(
    { length: target - minimum + 1 },
    (_, index) => target - index,
  );
}
