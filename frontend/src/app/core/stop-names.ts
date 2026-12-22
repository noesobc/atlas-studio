import { configureStopPlaces } from '@atlas/domain';
import { nearestCity } from './geocoding.service';

/**
 * Stops on the way read as their city when they were saved as an address
 * ("via Basel", not "via Centralbahnstrasse 22"): the domain asks the offline
 * list of cities. Imported once, at start-up (app.config.ts).
 */
configureStopPlaces((point) => nearestCity(point));
