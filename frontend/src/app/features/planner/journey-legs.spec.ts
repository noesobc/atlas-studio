import { FormBuilder } from '@angular/forms';
import { Destination } from '@atlas/domain';
import { arrivalDestination, initialLegs, journeyFields, legGroup, legsCheck, LegValue, mergedLeg } from './journey-legs';

const lisbon: Destination = { id: 'lis', name: 'Lisbon', lat: 38.7223, lng: -9.1393 };
const sintra: Destination = { id: 'sin', name: 'Sintra', lat: 38.8029, lng: -9.3817 };
const porto: Destination = { id: 'opo', name: 'Porto', lat: 41.1579, lng: -8.6291 };
const destinations = [lisbon, sintra, porto];
const days = [
  { date: '2027-10-04', destinationId: 'lis' },
  { date: '2027-10-08', destinationId: 'opo' },
];

describe('the destination a journey arrives in', () => {
  it('is the nearest destination within 50 km of where the last leg lands', () => {
    // Lisbon airport: 7 km from Lisbon, 22 km from Sintra.
    expect(arrivalDestination(destinations, days, { name: 'Lisbon Airport', lat: 38.7742, lng: -9.1342 }, '2027-10-08')).toBe('lis');
    expect(arrivalDestination(destinations, days, { name: 'Cabo da Roca', lat: 38.7804, lng: -9.4989 }, '2027-10-04')).toBe('sin');
    expect(arrivalDestination(destinations, days, { name: 'Porto Airport', lat: 41.2481, lng: -8.6814 }, '2027-10-04')).toBe('opo');
  });

  it('is the destination of the arrival day when no destination is near the place', () => {
    expect(arrivalDestination(destinations, days, { name: 'Madrid', lat: 40.4168, lng: -3.7038 }, '2027-10-08', 'lis')).toBe('opo');
    // Nor a day with a destination: none.
    expect(arrivalDestination(destinations, days, { name: 'Madrid', lat: 40.4168, lng: -3.7038 }, '2027-10-20', 'lis')).toBeUndefined();
  });

  it('without a place, keeps the destination it was opened with, else the arrival day\'s', () => {
    expect(arrivalDestination(destinations, days, null, '2027-10-08', 'sin')).toBe('sin');
    expect(arrivalDestination(destinations, days, null, '2027-10-08')).toBe('opo');
    expect(arrivalDestination(destinations, days, null, '')).toBeUndefined();
  });
});

describe('a journey\'s legs', () => {
  const fb = new FormBuilder();
  const leg = (v: Partial<LegValue>): LegValue => legGroup(fb, v).getRawValue();
  const madrid = { name: 'Madrid', lat: 40.4168, lng: -3.7038 };
  const lisbonPlace = { name: 'Lisbon', lat: 38.7223, lng: -9.1393 };
  const portoPlace = { name: 'Porto', lat: 41.1579, lng: -8.6291 };
  const vigo = { name: 'Vigo', lat: 42.2406, lng: -8.7207 };

  it('give a multi-city journey of three legs its ends, and every leg to save', () => {
    const legs = [
      leg({ from: madrid, to: lisbonPlace, departDate: '2027-10-04', departTime: '08:00', arriveDate: '2027-10-04', arriveTime: '08:20', number: 'TP 1015', leaveAirport: true }),
      leg({ from: lisbonPlace, to: portoPlace, departDate: '2027-10-08', departTime: '09:00', arriveDate: '2027-10-08', arriveTime: '09:55' }),
      leg({ from: portoPlace, to: vigo, departDate: '2027-10-11', departTime: '23:30', arriveDate: '2027-10-12', arriveTime: '01:45', leaveAirport: true }),
    ];
    const fields = journeyFields(legs);
    expect(fields).toMatchObject({ date: '2027-10-04', startTime: '08:00', endTime: '01:45', endDate: '2027-10-12', origin: madrid, location: vigo });
    expect(fields.segments!.map((s) => [s.from.name, s.to.name, s.arriveDate, s.number, s.leaveAirport])).toEqual([
      ['Madrid', 'Lisbon', '2027-10-04', 'TP 1015', true],
      ['Lisbon', 'Porto', '2027-10-08', undefined, undefined],
      // The last leg has no stop after it.
      ['Porto', 'Vigo', '2027-10-12', undefined, undefined],
    ]);
    expect(legsCheck(() => undefined)(fb.group({ type: ['transport'], legs: fb.array(legs.map((l) => legGroup(fb, l))) }))).toBeNull();
    // Saved and opened again, the same three legs.
    expect(initialLegs({ segments: fields.segments }).map((l) => l.to?.name)).toEqual(['Lisbon', 'Porto', 'Vigo']);
  });

  it('as one leg, are a plain journey without segments', () => {
    const fields = journeyFields([leg({ from: madrid, to: lisbonPlace, departDate: '2027-10-04', departTime: '08:00', arriveDate: '2027-10-04', arriveTime: '08:20' })]);
    expect(fields).toMatchObject({ date: '2027-10-04', startTime: '08:00', endTime: '08:20', endDate: undefined, segments: undefined });
  });

  it('join into one for a mode with a single leg', () => {
    const merged = mergedLeg([leg({ from: madrid, to: lisbonPlace, departDate: '2027-10-04', departTime: '08:00', arriveTime: '08:20', leaveAirport: true }), leg({ from: lisbonPlace, to: portoPlace, departDate: '2027-10-04', departTime: '12:00', arriveDate: '2027-10-04', arriveTime: '15:00' })]);
    expect(merged).toMatchObject({ from: madrid, to: portoPlace, departTime: '08:00', arriveTime: '15:00', leaveAirport: false });
  });

  it('must follow each other in time', () => {
    const check = (legs: LegValue[]) => legsCheck(() => undefined)(fb.group({ type: ['transport'], legs: fb.array(legs.map((l) => legGroup(fb, l))) }));
    const first = leg({ from: madrid, to: lisbonPlace, departDate: '2027-10-04', departTime: '08:00', arriveDate: '2027-10-04', arriveTime: '08:20' });
    expect(check([first, leg({ from: lisbonPlace, to: portoPlace, departDate: '2027-10-04', departTime: '08:00', arriveDate: '2027-10-04', arriveTime: '09:00' })])).toEqual({ legGap: 1 });
    expect(check([first, leg({ from: lisbonPlace, to: portoPlace, departDate: '2027-10-04', departTime: '10:00', arriveDate: '2027-10-04', arriveTime: '09:00' })])).toEqual({ legOrder: 1 });
    expect(check([first, leg({ from: lisbonPlace, departDate: '2027-10-04', departTime: '10:00', arriveTime: '11:00' })])).toEqual({ legsIncomplete: true });
  });
});
