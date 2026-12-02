import { ExpenseCategory, GeoPoint, ItineraryItem, Trip, visitedDestinations } from '@atlas/domain';
import type { MapMarker, PinIcon } from '../map/trip-map.component';
import { IconName } from './icon.component';

/** The plan's icon, in lists and on map pins. */
export function itemIcon(item: Pick<ItineraryItem, 'type' | 'transportMode'>): IconName & PinIcon {
  if (item.type === 'transport') {
    switch (item.transportMode) {
      case 'flight':
        return 'plane';
      case 'train':
        return 'train';
      case 'bus':
        return 'bus';
      case 'car':
      case 'transfer':
        return 'car';
      case 'ferry':
        return 'ferry';
      default:
        return 'route';
    }
  }
  if (item.type === 'food') return 'food';
  if (item.type === 'other') return 'receipt';
  return 'activity';
}

export const CATEGORY_ICONS: Record<ExpenseCategory, IconName> = {
  stay: 'hotel',
  transport: 'plane',
  activity: 'activity',
  food: 'food',
  other: 'receipt',
};

/** Background behind a trip that has neither a cover photo nor a route to map yet. */
export const EMPTY_COVER = 'linear-gradient(130deg,#26445c,#7ca5a0)';

/** Markers and line of a trip's route for small, non-interactive map previews. */
export function routePreview(trip: Trip): { markers: MapMarker[]; route: GeoPoint[]; fit: GeoPoint[] } {
  const scenario = trip.scenarios.find((s) => s.id === trip.activeScenarioId) ?? trip.scenarios[0];
  const route = scenario?.destinations ?? [];
  return {
    route,
    fit: visitedDestinations(trip),
    markers: route.map((d, i) => ({ id: `destination:${d.id}`, kind: 'stop', lat: d.lat, lng: d.lng, label: d.name, order: i + 1 })),
  };
}

/** "Marina Gil" → "MG" (for avatars without a photo). */
export function initials(name: string | null | undefined): string {
  const parts = (name ?? '').trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase() || '?';
}
