import {
  Building2,
  Landmark,
  Moon,
  Palette,
  Trees,
  Utensils,
} from 'lucide-react';
import type { Category } from '../../types/trip';

export const categoryIcons = {
  Art: Palette,
  Architecture: Building2,
  Food: Utensils,
  History: Landmark,
  Nature: Trees,
  Nightlife: Moon,
} satisfies Record<Category, typeof Palette>;
