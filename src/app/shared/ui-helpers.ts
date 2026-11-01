import { ExpenseCategory, GeoPoint, ItineraryItem, Trip, TripCover } from '../domain/models';
import type { MapMarker } from '../map/trip-map.component';
import { visitedDestinations } from '../domain/scenario';
import { IconName } from './icon.component';

export function itemIcon(item: Pick<ItineraryItem, 'type' | 'transportMode'>): IconName {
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

export const COVER_GRADIENTS: Record<TripCover, string> = {
  sea: 'linear-gradient(130deg,#26445c,#7ca5a0)',
  terracotta: 'linear-gradient(130deg,#a15f48,#d8ad82)',
  sage: 'linear-gradient(130deg,#506c72,#b8c8c1)',
  night: 'linear-gradient(130deg,#1d2c4a,#6f6aa0)',
};

export const COVERS: { value: TripCover; label: string }[] = [
  { value: 'sea', label: 'Mar' },
  { value: 'terracotta', label: 'Terracota' },
  { value: 'sage', label: 'Salvia' },
  { value: 'night', label: 'Noche' },
];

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
