import { ID, Scenario, Trip } from '@atlas/domain';

/**
 * The small label above the heading of a "new …" form: where it goes, which
 * the heading ("Add car rental") doesn't say. The destination when known,
 * else the trip (with the scenario when it has more than one).
 */
export function formContext(trip: Trip | null | undefined, scenario: Scenario | null | undefined, destinationId?: ID | null): string {
  const destination = destinationId ? scenario?.destinations.find((d) => d.id === destinationId) : undefined;
  if (destination) return destination.name;
  if (!trip) return '';
  return scenario && trip.scenarios.length > 1 ? `${trip.name} · ${scenario.name}` : trip.name;
}
