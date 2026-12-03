import type { Category } from '../../types/trip';

export const GEOAPIFY_CATEGORIES: Readonly<
  Record<Category, readonly string[]>
> = {
  Food: ['catering.restaurant', 'catering.cafe', 'catering.food_court'],
  Art: [
    'entertainment.culture.gallery',
    'entertainment.culture.arts_centre',
    'entertainment.museum',
  ],
  History: [
    'heritage',
    'tourism.sights.memorial',
    'tourism.sights.archaeological_site',
  ],
  Nature: ['leisure.park', 'natural.protected_area'],
  Architecture: [
    'tourism.sights.building',
    'tourism.sights.bridge',
    'tourism.sights.tower',
  ],
  Nightlife: ['catering.bar', 'catering.pub', 'adult.nightclub'],
};

const categories = Object.keys(GEOAPIFY_CATEGORIES) as Category[];

export function mapGeoapifyCategories(tags: string[]): Category[] {
  return categories.filter((category) =>
    GEOAPIFY_CATEGORIES[category].some((key) =>
      tags.some((tag) => tag === key || tag.startsWith(`${key}.`)),
    ),
  );
}
