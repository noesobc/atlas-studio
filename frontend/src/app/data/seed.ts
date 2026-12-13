import { Alternative, AlternativeGroup, CurrencyCode, Destination, ISODate, ItemType, ItineraryItem, migrateTripZones, Payment, Place, Reservation, Scenario, Stay, Task, TransportMode, Trip, uid } from '@atlas/domain';

/** Sample data loaded on first run so every module has something to show. */

const AMALFI_PHOTO =
  'https://images.unsplash.com/photo-1612698093158-e07ac200d44e?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&q=85&w=1400';

const now = () => new Date().toISOString();

function dest(name: string, lat: number, lng: number, country = 'Italy'): Destination {
  return { id: uid('dst'), name, lat, lng, country };
}

function stay(destinationId: string, name: string, checkIn: ISODate, checkOut: ISODate, rate: number, currency: CurrencyCode = 'EUR', location?: { lat: number; lng: number }): Stay {
  return { id: uid('sty'), destinationId, name, checkIn, checkOut, nightlyRate: { amount: rate, currency }, location };
}

interface ItemSpec {
  type: ItemType;
  title: string;
  date?: ISODate;
  start?: string;
  end?: string;
  dest?: string;
  place?: Place;
  cost: number;
  qty?: number;
  currency?: CurrencyCode;
  mode?: TransportMode;
  subtitle?: string;
  /** Departure place of a transport (`place` is the arrival). */
  origin?: Place;
  endDate?: ISODate;
}

const AIRPORTS = {
  bcn: { name: 'Barcelona Airport', lat: 41.2974, lng: 2.0833 },
  mad: { name: 'Madrid-Barajas Airport', lat: 40.4983, lng: -3.5676 },
  lis: { name: 'Lisbon Airport', lat: 38.7742, lng: -9.1342 },
  kiv: { name: 'Chișinău Airport', lat: 46.9277, lng: 28.931 },
};

function item(s: ItemSpec): ItineraryItem {
  return {
    id: uid('itm'),
    type: s.type,
    title: s.title,
    date: s.date,
    startTime: s.start,
    endTime: s.end,
    destinationId: s.dest,
    location: s.place,
    cost: { amount: s.cost, currency: s.currency ?? 'EUR' },
    quantity: s.qty ?? 1,
    transportMode: s.mode,
    subtitle: s.subtitle,
    origin: s.origin,
    endDate: s.endDate,
  };
}

function alt(title: string, provider: string, details: string, price: number, extra: Partial<Alternative> = {}): Alternative {
  return { id: uid('alt'), title, provider, details, price: { amount: price, currency: 'EUR' }, ...extra };
}

function group(kind: AlternativeGroup['kind'], title: string, targetId: string, alternatives: Alternative[], selectedIndex: number): AlternativeGroup {
  return { id: uid('grp'), kind, title, targetId, alternatives, selectedAlternativeId: alternatives[selectedIndex].id };
}

// ---------------------------------------------------------------------------
// Amalfi Coast — three independent scenarios
// ---------------------------------------------------------------------------

type Variant = 'Balanced' | 'Comfort' | 'Adventure';

const P = {
  nap: { name: 'Naples Airport', lat: 40.886, lng: 14.2908 },
  praiano: { name: 'Praiano', lat: 40.6122, lng: 14.5233 },
  positano: { name: 'Positano', lat: 40.6281, lng: 14.485 },
  capriPort: { name: 'Marina Grande, Capri', lat: 40.556, lng: 14.238 },
  rufolo: { name: 'Villa Rufolo', lat: 40.6489, lng: 14.6116 },
  ravelloFood: { name: 'Trattoria da Cumpà Cosimo', lat: 40.6497, lng: 14.6125 },
  sentiero: { name: 'Path of the Gods (Bomerano)', lat: 40.6297, lng: 14.5367 },
  capriDinner: { name: 'Piazzetta, Capri', lat: 40.5507, lng: 14.2426 },
  anacapri: { name: 'Anacapri', lat: 40.5517, lng: 14.2167 },
  pompeii: { name: 'Pompeii', lat: 40.7506, lng: 14.4897 },
  furore: { name: 'Fiordo di Furore', lat: 40.6198, lng: 14.5503 },
};

function amalfiScenario(variant: Variant): { scenario: Scenario; refs: Record<string, string> } {
  const napoles = dest('Naples', 40.8518, 14.2681);
  const praiano = dest('Praiano', 40.6122, 14.5233);
  const capri = dest('Capri', 40.5507, 14.2426);
  const ravello = dest('Ravello', 40.6492, 14.6117);

  const stays = {
    Balanced: [
      ['Casa Angelina', 210],
      ['Hotel La Floridiana', 185],
      ['Villa Piedimonte', 120],
    ],
    Comfort: [
      ['Casa Angelina · Sea-view suite', 290],
      ['Hotel La Floridiana · Junior Suite', 260],
      ['Villa Piedimonte · Superior', 150],
    ],
    Adventure: [
      ['B&B Il Pino', 180],
      ['Capri Inn', 160],
      ['Ravello Rooms', 120],
    ],
  }[variant] as [string, number][];

  const sPraiano = stay(praiano.id, stays[0][0], '2029-09-12', '2029-09-15', stays[0][1], 'EUR', { lat: 40.6116, lng: 14.5262 });
  const sCapri = stay(capri.id, stays[1][0], '2029-09-15', '2029-09-17', stays[1][1], 'EUR', { lat: 40.5512, lng: 14.2453 });
  const sRavello = stay(ravello.id, stays[2][0], '2029-09-17', '2029-09-19', stays[2][1], 'EUR', { lat: 40.6486, lng: 14.6101 });

  const flight = item({ type: 'transport', mode: 'flight', title: 'Flight Barcelona → Naples', subtitle: 'VY 6502 · Vueling', date: '2029-09-12', start: '09:40', end: '11:35', dest: napoles.id, origin: AIRPORTS.bcn, place: P.nap, cost: 92, qty: 2 });
  const returnFlight = item({ type: 'transport', mode: 'flight', title: 'Return to Barcelona', subtitle: 'VY 6503 · Vueling', date: '2029-09-19', start: '18:15', end: '20:10', dest: napoles.id, origin: P.nap, place: AIRPORTS.bcn, cost: 78, qty: 2 });

  const v = <T,>(e: T, c: T, a: T): T => (variant === 'Balanced' ? e : variant === 'Comfort' ? c : a);

  const transfer = item(
    v(
      { type: 'transport', mode: 'car', title: 'Private transfer to Praiano', subtitle: 'Naples → Praiano · 1h 25m', date: '2029-09-12', start: '12:00', end: '13:25', dest: praiano.id, place: P.praiano, cost: 74 } as ItemSpec,
      { type: 'transport', mode: 'car', title: 'Private driver to Praiano', subtitle: 'Mercedes E-Class · 1h 25m', date: '2029-09-12', start: '12:00', end: '13:25', dest: praiano.id, place: P.praiano, cost: 120 } as ItemSpec,
      { type: 'transport', mode: 'bus', title: 'SITA bus to Praiano', subtitle: 'Via Sorrento · 2h 10m', date: '2029-09-12', start: '12:30', end: '14:40', dest: praiano.id, place: P.praiano, cost: 20, qty: 2 } as ItemSpec,
    ),
  );
  const toCapri = item(
    v(
      { type: 'transport', mode: 'ferry', title: 'Ferry Positano → Capri', subtitle: 'Positano Jet · 40m', date: '2029-09-15', start: '15:00', end: '15:40', dest: capri.id, place: P.capriPort, cost: 25, qty: 2 } as ItemSpec,
      { type: 'transport', mode: 'ferry', title: 'Private boat to Capri', subtitle: 'Skippered speedboat · 45m', date: '2029-09-15', start: '15:00', end: '15:45', dest: capri.id, place: P.capriPort, cost: 160 } as ItemSpec,
      { type: 'transport', mode: 'ferry', title: 'Ferry Positano → Capri', subtitle: 'Positano Jet · 40m', date: '2029-09-15', start: '15:00', end: '15:40', dest: capri.id, place: P.capriPort, cost: 25, qty: 2 } as ItemSpec,
    ),
  );
  const toRavello = item(
    v(
      { type: 'transport', mode: 'ferry', title: 'Transfer Capri → Ravello', subtitle: 'Ferry + taxi · 2h 30m', date: '2029-09-17', start: '10:00', end: '12:30', dest: ravello.id, place: P.rufolo, cost: 56 } as ItemSpec,
      { type: 'transport', mode: 'car', title: 'Private car to Ravello', subtitle: 'From Marina Grande · 2h', date: '2029-09-17', start: '10:00', end: '12:00', dest: ravello.id, place: P.rufolo, cost: 110 } as ItemSpec,
      { type: 'transport', mode: 'other', title: 'Scooter rental', subtitle: 'Pick-up in Amalfi · 2 days', date: '2029-09-17', start: '10:00', end: '12:30', dest: ravello.id, place: P.rufolo, cost: 50 } as ItemSpec,
    ),
  );

  const items: ItineraryItem[] = [
    flight,
    transfer,
    item({ type: 'activity', title: 'Walk around Positano', subtitle: 'Old town · 2h', date: '2029-09-12', start: '17:00', end: '19:00', dest: praiano.id, place: P.positano, cost: 0, qty: 2 }),
    item(
      v(
        { type: 'activity', title: 'Capri by boat', subtitle: 'Small-group tour', date: '2029-09-13', start: '08:30', end: '12:30', dest: capri.id, place: P.capriPort, cost: 95, qty: 2 } as ItemSpec,
        { type: 'activity', title: 'Private Capri tour', subtitle: 'Private boat and Blue Grotto', date: '2029-09-13', start: '08:30', end: '12:30', dest: capri.id, place: P.capriPort, cost: 150, qty: 2 } as ItemSpec,
        { type: 'activity', title: 'Kayaking in Capri', subtitle: 'Faraglioni and sea caves', date: '2029-09-13', start: '08:30', end: '12:30', dest: capri.id, place: P.capriPort, cost: 50, qty: 2 } as ItemSpec,
      ),
    ),
    item(
      v(
        { type: 'activity', title: 'Ravello and Villa Rufolo', subtitle: 'Gardens and viewpoint', date: '2029-09-14', start: '10:00', end: '13:30', dest: ravello.id, place: P.rufolo, cost: 10, qty: 2 } as ItemSpec,
        { type: 'activity', title: 'Guided visit to Villa Rufolo', subtitle: 'Private guide', date: '2029-09-14', start: '10:00', end: '13:30', dest: ravello.id, place: P.rufolo, cost: 10, qty: 2 } as ItemSpec,
        { type: 'activity', title: 'Coastal kayak route', subtitle: 'Fiordo di Furore', date: '2029-09-14', start: '10:00', end: '13:30', dest: praiano.id, place: P.furore, cost: 45, qty: 2 } as ItemSpec,
      ),
    ),
    item({ type: 'food', title: v('Lunch in Ravello', 'Lunch in Ravello', 'Lunch in Ravello'), subtitle: 'Coastal cooking', date: '2029-09-14', start: '12:30', end: '14:00', dest: ravello.id, place: P.ravelloFood, cost: v(40, 55, 30), qty: 2 }),
    item({ type: 'activity', title: 'Path of the Gods', subtitle: 'Bomerano → Nocelle · 3h', date: '2029-09-15', start: '08:00', end: '11:00', dest: praiano.id, place: P.sentiero, cost: 0, qty: 2 }),
    toCapri,
    item({ type: 'food', title: 'Dinner in Capri', subtitle: 'Table for 2', date: '2029-09-15', start: '20:00', end: '21:30', dest: capri.id, place: P.capriDinner, cost: v(65, 90, 50), qty: 2 }),
    toRavello,
    item({ type: 'activity', title: v('Pompeii', 'Pompeii with an archaeologist guide', 'Pompeii'), subtitle: 'Archaeological park', date: '2029-09-18', start: '09:30', end: '13:30', dest: ravello.id, place: P.pompeii, cost: v(18, 35, 18), qty: 2 }),
    returnFlight,
    item({ type: 'other', title: v('Travel insurance', 'Premium travel insurance', 'Basic travel insurance'), subtitle: 'Medical and cancellation cover', cost: v(30, 40, 25), qty: 2 }),
  ];

  if (variant !== 'Comfort') {
    items.splice(
      9,
      0,
      item({ type: 'activity', title: 'Limoncello class', subtitle: 'Family workshop in Anacapri', date: '2029-09-16', start: '16:00', end: '18:00', dest: capri.id, place: P.anacapri, cost: v(32, 32, 12), qty: 2 }),
    );
  }
  if (variant === 'Adventure') {
    items.push(item({ type: 'activity', title: 'Villa Rufolo at sunset', subtitle: 'General admission', date: '2029-09-17', start: '17:00', end: '18:30', dest: ravello.id, place: P.rufolo, cost: 10, qty: 2 }));
  }

  const flightGroup = group(
    'transport',
    'Outbound flight',
    flight.id,
    [
      alt('VY 6500', 'Vueling', 'Direct · Carry-on only', 82, { startTime: '07:15', endTime: '09:10', duration: '1h 55m' }),
      alt('VY 6502', 'Vueling', 'Direct · Changes included', 92, { startTime: '09:40', endTime: '11:35', duration: '1h 55m' }),
      alt('AZ 0077', 'ITA Airways', '1 stop · Non-refundable', 71, { startTime: '12:20', endTime: '15:50', duration: '3h 30m' }),
    ],
    1,
  );
  const returnGroup = group(
    'transport',
    'Return flight',
    returnFlight.id,
    [
      alt('VY 6503', 'Vueling', 'Direct · Carry-on only', 78, { startTime: '18:15', endTime: '20:10', duration: '1h 55m' }),
      alt('FR 2214', 'Ryanair', 'Direct · Small bag only', 54, { startTime: '06:30', endTime: '08:25', duration: '1h 55m' }),
    ],
    0,
  );
  const capriRate = stays[1][1];
  const capriGroup = group(
    'stay',
    'Accommodation in Capri',
    sCapri.id,
    [
      alt(stays[1][0], 'Booking', 'Breakfast included · Terrace', capriRate, { rating: 4.6, location: { lat: 40.5512, lng: 14.2453 } }),
      alt('Hotel Villa Sarah', 'Hotel direct', 'Garden and pool · 8 min to the Piazzetta', capriRate + 35, { rating: 4.8, location: { lat: 40.5526, lng: 14.2459 } }),
      alt('Il Girasole', 'Airbnb', 'Anacapri · Sea views · Kitchen', capriRate - 40, { rating: 4.4, location: { lat: 40.5534, lng: 14.2181 } }),
    ],
    0,
  );

  const capriTour = items[3];
  const tourGroup = group(
    'activity',
    'Capri excursion',
    capriTour.id,
    [
      alt(capriTour.title, 'Capri Boat Tours', capriTour.subtitle ?? '', capriTour.cost.amount, { startTime: '08:30', endTime: '12:30' }),
      alt('Ferry and Blue Grotto on your own', 'NLG Ferries', 'No guide · flexible schedule', 38, { startTime: '09:00', endTime: '15:00' }),
      alt('Island loop by private boat', 'Capri Blue Boats', 'Up to 6 people · aperitivo on board', 180, { startTime: '09:30', endTime: '13:30' }),
    ],
    0,
  );

  const descriptions: Record<Variant, string> = {
    Balanced: 'A good balance between comfort and price.',
    Comfort: 'Private transfers and rooms with a view.',
    Adventure: 'More outdoor activity and simple places to stay.',
  };

  return {
    scenario: {
      id: uid('sc'),
      name: variant,
      description: descriptions[variant],
      destinations: [napoles, praiano, capri, ravello],
      stays: [sPraiano, sCapri, sRavello],
      rentals: [],
      items,
      alternativeGroups: [flightGroup, returnGroup, capriGroup, tourGroup],
      createdAt: now(),
    },
    refs: { stayPraiano: sPraiano.id, flight: flight.id, transfer: transfer.id, capriTour: items[3].id, flightAlt: flightGroup.selectedAlternativeId },
  };
}

function task(title: string, done = false, due?: ISODate): Task {
  return { id: uid('tsk'), title, done, due };
}

function amalfiTrip(): Trip {
  const eq = amalfiScenario('Balanced');
  const co = amalfiScenario('Comfort');
  const av = amalfiScenario('Adventure');

  const resStay: Reservation = { id: uid('res'), scenarioId: eq.scenario.id, targetType: 'stay', targetId: eq.refs['stayPraiano'], provider: 'Casa Angelina', confirmationCode: 'CA-48213', amount: { amount: 630, currency: 'EUR' }, createdAt: now() };
  const resFlight: Reservation = { id: uid('res'), scenarioId: eq.scenario.id, targetType: 'item', targetId: eq.refs['flight'], alternativeId: eq.refs['flightAlt'], provider: 'Vueling', confirmationCode: 'K7Q2LM', amount: { amount: 184, currency: 'EUR' }, createdAt: now() };
  const resTour: Reservation = { id: uid('res'), scenarioId: eq.scenario.id, targetType: 'item', targetId: eq.refs['capriTour'], provider: 'Capri Boat Tours', amount: { amount: 190, currency: 'EUR' }, createdAt: now() };
  const resTransfer: Reservation = { id: uid('res'), scenarioId: eq.scenario.id, targetType: 'item', targetId: eq.refs['transfer'], provider: 'Amalfi Drivers', amount: { amount: 74, currency: 'EUR' }, createdAt: now() };

  const payments: Payment[] = [
    { id: uid('pay'), reservationId: resStay.id, concept: 'Deposit', amount: { amount: 200, currency: 'EUR' }, dueDate: '2029-06-10', paidAt: '2029-06-10T10:00:00.000Z' },
    { id: uid('pay'), reservationId: resStay.id, concept: 'Balance of the stay', amount: { amount: 430, currency: 'EUR' }, dueDate: '2029-08-28' },
    { id: uid('pay'), reservationId: resFlight.id, concept: 'Tickets', amount: { amount: 184, currency: 'EUR' }, dueDate: '2029-05-02', paidAt: '2029-05-02T10:00:00.000Z' },
    { id: uid('pay'), reservationId: resTour.id, concept: 'Tour payment', amount: { amount: 190, currency: 'EUR' }, dueDate: '2029-09-05' },
    { id: uid('pay'), reservationId: resTransfer.id, concept: 'Payment to the driver', amount: { amount: 74, currency: 'EUR' }, dueDate: '2029-09-12', dueLabel: 'On arrival' },
  ];

  return {
    id: uid('trp'),
    name: 'Amalfi Coast',
    country: 'Italy',
    startDate: '2029-09-12',
    endDate: '2029-09-19',
    travelers: 2,
    currency: 'EUR',
    budget: { target: 2800, categoryLimits: { stay: 1400, transport: 600 } },
    status: 'planning',
    coverImage: AMALFI_PHOTO,
    scenarios: [eq.scenario, co.scenario, av.scenario],
    activeScenarioId: eq.scenario.id,
    primaryScenarioId: eq.scenario.id,
    reservations: [resStay, resFlight, resTour, resTransfer],
    payments,
    tasks: [
      task('Book transfer to Praiano', true),
      task('Confirm the boat tour', false, '2029-09-05'),
      task('Buy Pompeii tickets', false),
      task('Check travel insurance', true),
    ],
    createdAt: now(),
    updatedAt: now(),
  };
}

// ---------------------------------------------------------------------------
// Smaller trips (demonstrate statuses and multiple currencies)
// ---------------------------------------------------------------------------

function simpleTrip(opts: {
  name: string;
  country: string;
  start: ISODate;
  end: ISODate;
  travelers: number;
  status: Trip['status'];
  target: number;
  destinations: Destination[];
  stays: (d: Destination[]) => Stay[];
  items: (d: Destination[]) => ItineraryItem[];
  reserveAll?: boolean;
  tasks?: Task[];
}): Trip {
  const destinations = opts.destinations;
  const stays = opts.stays(destinations);
  const items = opts.items(destinations);
  const scenario: Scenario = { id: uid('sc'), name: 'Main plan', description: '', destinations, stays, rentals: [], items, alternativeGroups: [], createdAt: now() };
  const reservations: Reservation[] = [];
  const payments: Payment[] = [];
  if (opts.reserveAll) {
    for (const s of stays) {
      const nights = Math.round((Date.parse(s.checkOut) - Date.parse(s.checkIn)) / 86_400_000);
      const r: Reservation = { id: uid('res'), scenarioId: scenario.id, targetType: 'stay', targetId: s.id, provider: s.name, amount: { amount: s.nightlyRate.amount * nights, currency: s.nightlyRate.currency }, createdAt: now() };
      reservations.push(r);
      payments.push({ id: uid('pay'), reservationId: r.id, concept: 'Stay', amount: r.amount, paidAt: now() });
    }
    for (const i of items.filter((x) => x.type === 'transport')) {
      const r: Reservation = { id: uid('res'), scenarioId: scenario.id, targetType: 'item', targetId: i.id, provider: i.subtitle ?? i.title, amount: { amount: i.cost.amount * i.quantity, currency: i.cost.currency }, createdAt: now() };
      reservations.push(r);
      payments.push({ id: uid('pay'), reservationId: r.id, concept: 'Tickets', amount: r.amount, paidAt: now() });
    }
  }
  return {
    id: uid('trp'),
    name: opts.name,
    country: opts.country,
    startDate: opts.start,
    endDate: opts.end,
    travelers: opts.travelers,
    currency: 'EUR',
    budget: { target: opts.target, categoryLimits: {} },
    status: opts.status,
    scenarios: [scenario],
    activeScenarioId: scenario.id,
    primaryScenarioId: scenario.id,
    reservations,
    payments,
    tasks: opts.tasks ?? [],
    createdAt: now(),
    updatedAt: now(),
  };
}

// ---------------------------------------------------------------------------
// Moldova — two scenarios with costs mostly in lei (MDL)
// ---------------------------------------------------------------------------

const M = {
  airport: { name: 'Chișinău Airport', lat: 46.9277, lng: 28.931 },
  center: { name: 'Nativity Cathedral', lat: 47.0247, lng: 28.8322 },
  market: { name: 'Piața Centrală', lat: 47.0176, lng: 28.8478 },
  museum: { name: 'National History Museum', lat: 47.0262, lng: 28.8297 },
  cricova: { name: 'Cricova Winery', lat: 47.1386, lng: 28.8619 },
  milestii: { name: 'Mileștii Mici', lat: 46.9133, lng: 28.8306 },
  orhei: { name: 'Orheiul Vechi', lat: 47.3017, lng: 28.9786 },
  soroca: { name: 'Soroca Fortress', lat: 48.1597, lng: 28.3036 },
  saharna: { name: 'Saharna Monastery', lat: 47.6936, lng: 28.9667 },
  tipova: { name: 'Țipova Monastery', lat: 47.6236, lng: 28.9919 },
  purcari: { name: 'Purcari Winery', lat: 46.5214, lng: 29.8603 },
  valea: { name: 'Valea Morilor Park', lat: 47.0306, lng: 28.8156 },
  dinner: { name: 'Restaurant in the center', lat: 47.0228, lng: 28.8355 },
  rental: { name: 'Car rental office, Ștefan cel Mare', lat: 47.0236, lng: 28.8348 },
};

function moldovaScenario(variant: 'base' | 'north'): { scenario: Scenario; refs: Record<string, string> } {
  const chisinau = dest('Chișinău', 47.0105, 28.8638, 'Moldova');
  const orhei = dest('Orheiul Vechi', 47.3017, 28.9786, 'Moldova');
  const soroca = dest('Soroca', 48.1581, 28.2994, 'Moldova');
  const mdl = (s: Omit<ItemSpec, 'currency'>) => item({ ...s, currency: 'MDL' });

  const outbound = item({ type: 'transport', mode: 'flight', title: 'Flight Madrid → Chișinău', subtitle: 'TAROM · via Bucharest', date: '2027-05-14', start: '13:10', end: '20:45', dest: chisinau.id, origin: AIRPORTS.mad, place: M.airport, cost: 165, qty: 2 });
  const inbound = item({ type: 'transport', mode: 'flight', title: 'Flight Chișinău → Madrid', subtitle: 'TAROM · via Bucharest', date: '2027-05-21', start: '06:30', end: '12:40', dest: chisinau.id, origin: AIRPORTS.kiv, place: AIRPORTS.mad, cost: 140, qty: 2 });

  const common: ItineraryItem[] = [
    outbound,
    mdl({ type: 'transport', mode: 'car', title: 'Taxi to the center', subtitle: 'Airport → center · 30m', date: '2027-05-14', start: '21:00', end: '21:30', dest: chisinau.id, place: M.center, cost: 150 }),
    item({ type: 'activity', title: 'Walk around central Chișinău', subtitle: 'Cathedral and Ștefan cel Mare park', date: '2027-05-15', start: '10:00', end: '13:00', dest: chisinau.id, place: M.center, cost: 0, qty: 2 }),
    mdl({ type: 'food', title: 'Lunch at the Central Market', subtitle: 'Plăcinte and local produce', date: '2027-05-15', start: '13:00', end: '14:00', dest: chisinau.id, place: M.market, cost: 300, qty: 2 }),
    mdl({ type: 'activity', title: 'National History Museum', date: '2027-05-15', start: '16:00', end: '18:00', dest: chisinau.id, place: M.museum, cost: 50, qty: 2 }),
    mdl({ type: 'activity', title: 'Cricova Winery with tasting', subtitle: 'Underground galleries · booking required', date: '2027-05-16', start: '11:00', end: '14:00', dest: chisinau.id, place: M.cricova, cost: 650, qty: 2 }),
    inbound,
    mdl({ type: 'transport', mode: 'car', title: 'Taxi to the airport', date: '2027-05-21', start: '04:30', end: '05:00', dest: chisinau.id, place: M.airport, cost: 150 }),
    item({ type: 'other', title: 'Travel insurance', subtitle: 'Medical cover', cost: 28, qty: 2 }),
    item({ type: 'other', title: 'Data eSIM', subtitle: '10 GB · 15 days', cost: 10 }),
  ];

  if (variant === 'base') {
    const apartment = stay(chisinau.id, 'Apartment in the center', '2027-05-14', '2027-05-21', 1300, 'MDL', { lat: 47.0221, lng: 28.8373 });
    const items = [
      ...common,
      mdl({ type: 'food', title: 'Dinner with plăcinte and wine', date: '2027-05-16', start: '20:00', end: '21:30', dest: chisinau.id, place: M.dinner, cost: 450, qty: 2 }),
      mdl({ type: 'activity', title: 'Trip to Orheiul Vechi', subtitle: 'Cave monastery · day tour', date: '2027-05-17', start: '09:00', end: '17:00', dest: orhei.id, place: M.orhei, cost: 900, qty: 2 }),
      mdl({ type: 'transport', mode: 'bus', title: 'Bus to Soroca', subtitle: 'From the north station · 3h', date: '2027-05-18', start: '07:30', end: '10:30', dest: soroca.id, place: M.soroca, cost: 140, qty: 2 }),
      mdl({ type: 'activity', title: 'Soroca Fortress', date: '2027-05-18', start: '11:00', end: '13:00', dest: soroca.id, place: M.soroca, cost: 50, qty: 2 }),
      mdl({ type: 'transport', mode: 'bus', title: 'Bus back to Chișinău', date: '2027-05-18', start: '16:00', end: '19:00', dest: chisinau.id, place: M.center, cost: 140, qty: 2 }),
      mdl({ type: 'activity', title: 'Mileștii Mici galleries', subtitle: 'Drive-through cellar tour', date: '2027-05-19', start: '11:00', end: '13:30', dest: chisinau.id, place: M.milestii, cost: 750, qty: 2 }),
      // Overlaps the visit above on purpose, to try the conflict tools.
      mdl({ type: 'food', title: 'Moldovan cooking class', subtitle: 'Sarmale and mămăligă', date: '2027-05-19', start: '13:00', end: '15:00', dest: chisinau.id, place: M.dinner, cost: 600, qty: 2 }),
      item({ type: 'activity', title: 'Valea Morilor Park', date: '2027-05-20', start: '10:00', end: '12:00', dest: chisinau.id, place: M.valea, cost: 0, qty: 2 }),
      mdl({ type: 'food', title: 'Farewell dinner', date: '2027-05-20', start: '20:00', end: '22:00', dest: chisinau.id, place: M.dinner, cost: 700, qty: 2 }),
    ];
    const flightGroup = group(
      'transport',
      'Outbound flight',
      outbound.id,
      [
        alt('TAROM', 'via Bucharest', '1 stop · Checked bag', 165, { startTime: '13:10', endTime: '20:45', duration: '6h 35m' }),
        alt('Turkish Airlines', 'via Istanbul', '1 stop · Meal on board', 210, { startTime: '07:05', endTime: '17:40', duration: '9h 35m' }),
        alt('LOT', 'via Warsaw', '1 stop · Carry-on only', 139, { startTime: '10:20', endTime: '19:55', duration: '8h 35m' }),
      ],
      0,
    );
    const stayGroup = group(
      'stay',
      'Accommodation in Chișinău',
      apartment.id,
      [
        alt('Apartment in the center', 'Airbnb', 'Kitchen · 5 min to the cathedral', 1300, { price: { amount: 1300, currency: 'MDL' }, rating: 4.7, location: { lat: 47.0221, lng: 28.8373 } }),
        alt('4-star hotel', 'Booking', 'Breakfast included · Gym', 1900, { price: { amount: 1900, currency: 'MDL' }, rating: 4.5, location: { lat: 47.0262, lng: 28.8398 } }),
        alt('Hostel double room', 'Hostelworld', 'Private bathroom · Young crowd', 800, { price: { amount: 800, currency: 'MDL' }, rating: 4.3, location: { lat: 47.0189, lng: 28.8421 } }),
      ],
      0,
    );
    return {
      scenario: {
        id: uid('sc'),
        name: 'Base in Chișinău',
        description: 'One place to stay and day trips by public transport.',
        destinations: [chisinau, orhei, soroca],
        stays: [apartment],
        rentals: [],
        items,
        alternativeGroups: [flightGroup, stayGroup],
        createdAt: now(),
      },
      refs: { outbound: outbound.id, cricova: items[5].id },
    };
  }

  const saharna = dest('Saharna', 47.6936, 28.9667, 'Moldova');
  const stays = [
    stay(chisinau.id, 'Apartment in the center', '2027-05-14', '2027-05-16', 1300, 'MDL', { lat: 47.0221, lng: 28.8373 }),
    stay(orhei.id, 'Guesthouse in Butuceni', '2027-05-16', '2027-05-18', 1100, 'MDL', { lat: 47.3, lng: 28.9842 }),
    stay(soroca.id, 'Guesthouse by the Dniester', '2027-05-18', '2027-05-19', 900, 'MDL', { lat: 48.1561, lng: 28.2975 }),
    stay(chisinau.id, 'Apartment in the center', '2027-05-19', '2027-05-21', 1300, 'MDL', { lat: 47.0221, lng: 28.8373 }),
  ];
  const items = [
    ...common,
    mdl({ type: 'transport', mode: 'other', title: 'Fuel', subtitle: '≈ 600 km', cost: 1400 }),
    mdl({ type: 'activity', title: 'Walking route at Orheiul Vechi', subtitle: 'Cave monastery and viewpoints', date: '2027-05-17', start: '09:30', end: '13:00', dest: orhei.id, place: M.orhei, cost: 0, qty: 2 }),
    mdl({ type: 'food', title: 'Home-cooked dinner in Butuceni', subtitle: 'Included with the guesthouse', date: '2027-05-17', start: '19:30', end: '21:00', dest: orhei.id, place: M.orhei, cost: 350, qty: 2 }),
    mdl({ type: 'activity', title: 'Saharna and Țipova monasteries', date: '2027-05-18', start: '09:00', end: '13:00', dest: saharna.id, place: M.saharna, cost: 0, qty: 2 }),
    mdl({ type: 'activity', title: 'Soroca Fortress', subtitle: 'At sunset', date: '2027-05-18', start: '17:00', end: '19:00', dest: soroca.id, place: M.soroca, cost: 50, qty: 2 }),
    mdl({ type: 'activity', title: 'Purcari Winery', subtitle: 'Tour and lunch with wine pairing', date: '2027-05-20', start: '11:00', end: '16:00', dest: chisinau.id, place: M.purcari, cost: 1200, qty: 2 }),
    mdl({ type: 'food', title: 'Farewell dinner', date: '2027-05-20', start: '20:30', end: '22:00', dest: chisinau.id, place: M.dinner, cost: 700, qty: 2 }),
  ];
  return {
    scenario: {
      id: uid('sc'),
      name: 'Northern route',
      description: 'Rental car and nights in Orheiul Vechi and Soroca.',
      destinations: [chisinau, orhei, saharna, soroca],
      stays,
      rentals: [
        {
          id: uid('rnt'),
          destinationId: chisinau.id,
          name: 'Compact car',
          provider: 'Rent a Car Moldova',
          pickup: M.rental,
          pickupDate: '2027-05-16',
          pickupTime: '10:00',
          dropoffDate: '2027-05-20',
          dropoffTime: '18:00',
          priceMode: 'day',
          price: { amount: 35, currency: 'EUR' },
          notes: 'Full to full · green card for Romania not needed',
        },
      ],
      items,
      alternativeGroups: [],
      createdAt: now(),
    },
    refs: {},
  };
}

export function buildMoldovaTrip(): Trip {
  return migrateTripZones(moldovaTrip()).trip;
}

function moldovaTrip(): Trip {
  const base = moldovaScenario('base');
  const north = moldovaScenario('north');
  const flightRes: Reservation = {
    id: uid('res'),
    scenarioId: base.scenario.id,
    targetType: 'item',
    targetId: base.refs['outbound'],
    alternativeId: base.scenario.alternativeGroups[0].selectedAlternativeId,
    provider: 'TAROM',
    confirmationCode: 'RO7K2P',
    amount: { amount: 330, currency: 'EUR' },
    createdAt: now(),
  };
  const cricovaRes: Reservation = {
    id: uid('res'),
    scenarioId: base.scenario.id,
    targetType: 'item',
    targetId: base.refs['cricova'],
    provider: 'Cricova',
    amount: { amount: 1300, currency: 'MDL' },
    createdAt: now(),
  };
  return {
    id: uid('trp'),
    name: 'Moldova: wine and monasteries',
    country: 'Moldova',
    startDate: '2027-05-14',
    endDate: '2027-05-21',
    travelers: 2,
    currency: 'EUR',
    budget: { target: 1800, categoryLimits: { stay: 500 } },
    status: 'planning',
    scenarios: [base.scenario, north.scenario],
    activeScenarioId: base.scenario.id,
    primaryScenarioId: base.scenario.id,
    reservations: [flightRes, cricovaRes],
    payments: [
      { id: uid('pay'), reservationId: flightRes.id, concept: 'Tickets', amount: { amount: 330, currency: 'EUR' }, paidAt: now() },
      { id: uid('pay'), reservationId: cricovaRes.id, concept: 'Payment at the winery', amount: { amount: 1300, currency: 'MDL' }, dueDate: '2027-05-16', dueLabel: 'On arrival' },
    ],
    tasks: [
      task('Check passport validity'),
      task('Book the Cricova tasting', true),
      task('Change some cash into lei', false, '2027-05-10'),
      task('Choose between a fixed base and the northern route'),
    ],
    createdAt: now(),
    updatedAt: now(),
  };
}

export function buildSeedTrips(): Trip[] {
  const lisbon = simpleTrip({
    name: 'Lisbon in autumn',
    country: 'Portugal',
    start: '2027-10-04',
    end: '2027-10-08',
    travelers: 2,
    status: 'confirmed',
    target: 1400,
    destinations: [dest('Lisbon', 38.7223, -9.1393, 'Portugal'), dest('Sintra', 38.8029, -9.3817, 'Portugal')],
    stays: ([l, s]) => [stay(l.id, 'Memmo Alfama', '2027-10-04', '2027-10-07', 165), stay(s.id, 'Quinta da Capela', '2027-10-07', '2027-10-08', 140)],
    items: ([l, s]) => [
      item({ type: 'transport', mode: 'flight', title: 'Flight Madrid → Lisbon', subtitle: 'TP 1015 · TAP', date: '2027-10-04', start: '08:10', end: '08:25', dest: l.id, origin: AIRPORTS.mad, place: { name: 'Lisbon Airport', lat: 38.7742, lng: -9.1342 }, cost: 96, qty: 2 }),
      item({ type: 'activity', title: 'Tram 28 and Alfama', date: '2027-10-04', start: '16:00', end: '18:30', dest: l.id, place: { name: 'Alfama', lat: 38.7139, lng: -9.1300 }, cost: 3, qty: 2 }),
      item({ type: 'food', title: 'Dinner with fado', date: '2027-10-05', start: '20:30', end: '23:00', dest: l.id, place: { name: 'Clube de Fado', lat: 38.7105, lng: -9.1296 }, cost: 55, qty: 2 }),
      item({ type: 'activity', title: 'Pena Palace', date: '2027-10-07', start: '10:00', end: '13:00', dest: s.id, place: { name: 'Pena Palace', lat: 38.7876, lng: -9.3906 }, cost: 20, qty: 2 }),
      item({ type: 'transport', mode: 'flight', title: 'Flight Lisbon → Madrid', subtitle: 'TP 1026 · TAP', date: '2027-10-08', start: '19:40', end: '21:55', dest: l.id, origin: AIRPORTS.lis, place: AIRPORTS.mad, cost: 88, qty: 2 }),
    ],
    reserveAll: true,
    tasks: [task('Print boarding passes'), task('Book a fado table', true)],
  });

  const tokyo = simpleTrip({
    name: 'Tokyo 2027',
    country: 'Japan',
    start: '2027-04-16',
    end: '2027-04-27',
    travelers: 2,
    status: 'planning',
    target: 5200,
    destinations: [dest('Tokyo', 35.6762, 139.6503, 'Japan'), dest('Kyoto', 35.0116, 135.7681, 'Japan'), dest('Osaka', 34.6937, 135.5023, 'Japan')],
    stays: ([t, k, o]) => [
      stay(t.id, 'Hotel Gracery Shinjuku', '2027-04-16', '2027-04-21', 21000, 'JPY'),
      stay(k.id, 'Ryokan Yachiyo', '2027-04-21', '2027-04-25', 38000, 'JPY'),
      stay(o.id, 'Cross Hotel Osaka', '2027-04-25', '2027-04-27', 19000, 'JPY'),
    ],
    items: ([t, k, o]) => [
      item({ type: 'transport', mode: 'flight', title: 'Flight Madrid → Tokyo', subtitle: 'Iberia · direct', date: '2027-04-16', start: '12:30', end: '08:00', endDate: '2027-04-17', dest: t.id, origin: AIRPORTS.mad, place: { name: 'Narita Airport', lat: 35.772, lng: 140.3929 }, cost: 890, qty: 2 }),
      item({ type: 'activity', title: 'teamLab Planets', date: '2027-04-18', start: '10:00', end: '12:00', dest: t.id, place: { name: 'teamLab Planets', lat: 35.6491, lng: 139.7898 }, cost: 3800, currency: 'JPY', qty: 2 }),
      item({ type: 'transport', mode: 'train', title: 'Shinkansen to Kyoto', subtitle: 'Nozomi · 2h 15m', date: '2027-04-21', start: '09:00', end: '11:15', dest: k.id, place: { name: 'Kyoto Station', lat: 34.9858, lng: 135.7588 }, cost: 14170, currency: 'JPY', qty: 2 }),
      item({ type: 'activity', title: 'Fushimi Inari at dawn', date: '2027-04-22', start: '06:30', end: '09:00', dest: k.id, place: { name: 'Fushimi Inari', lat: 34.9671, lng: 135.7727 }, cost: 0, currency: 'JPY', qty: 2 }),
      item({ type: 'food', title: 'Kaiseki in Gion', date: '2027-04-23', start: '19:00', end: '21:00', dest: k.id, place: { name: 'Gion', lat: 35.0037, lng: 135.7788 }, cost: 16000, currency: 'JPY', qty: 2 }),
      item({ type: 'food', title: 'Street food crawl in Dotonbori', date: '2027-04-26', start: '19:00', end: '21:00', dest: o.id, place: { name: 'Dotonbori', lat: 34.6687, lng: 135.5013 }, cost: 4500, currency: 'JPY', qty: 2 }),
    ],
    tasks: [task('Apply for the JR Pass', true), task('Book a ryokan in Kyoto', true), task('Add travel insurance'), task('Buy a Suica card')],
  });

  const copenhagen = simpleTrip({
    name: 'Copenhagen',
    country: 'Denmark',
    start: '2026-05-06',
    end: '2026-05-10',
    travelers: 3,
    status: 'finished',
    target: 2100,
    destinations: [dest('Copenhagen', 55.6761, 12.5683, 'Denmark')],
    stays: ([c]) => [stay(c.id, 'Hotel SP34', '2026-05-06', '2026-05-10', 2100, 'DKK')],
    items: ([c]) => [
      item({ type: 'transport', mode: 'flight', title: 'Flight Barcelona → Copenhagen', subtitle: 'SK 582 · SAS', date: '2026-05-06', start: '10:05', end: '13:10', dest: c.id, origin: AIRPORTS.bcn, place: { name: 'Copenhagen Airport', lat: 55.618, lng: 12.6508 }, cost: 145, qty: 3 }),
      item({ type: 'activity', title: 'Tivoli Gardens', date: '2026-05-07', start: '17:00', end: '21:00', dest: c.id, place: { name: 'Tivoli', lat: 55.6737, lng: 12.5681 }, cost: 165, currency: 'DKK', qty: 3 }),
      item({ type: 'food', title: 'Dinner at Reffen', date: '2026-05-08', start: '19:30', end: '21:30', dest: c.id, place: { name: 'Reffen', lat: 55.6931, lng: 12.6081 }, cost: 220, currency: 'DKK', qty: 3 }),
    ],
    reserveAll: true,
  });

  return [amalfiTrip(), lisbon, tokyo, copenhagen, buildMoldovaTrip()].map((t) => migrateTripZones(t).trip);
}

/** Names the sample trips had before the app switched to English (seed v3 and earlier). */
const LEGACY_SAMPLE_NAMES: Record<string, string> = {
  'Costa Amalfitana': 'Amalfi Coast',
  'Lisboa en otoño': 'Lisbon in autumn',
  'Tokio 2027': 'Tokyo 2027',
  Copenhague: 'Copenhagen',
  'Moldavia: vino y monasterios': 'Moldova: wine and monasteries',
};

/**
 * Seed v4: the sample trips are now in English. Stored copies of the old
 * Spanish samples are replaced by the current ones (keeping their id, so links
 * and the selected trip still work). The user's own trips are never touched.
 */
export function localizeSampleTrips(trips: Trip[]): { trips: Trip[]; changed: Trip[] } {
  const samples = new Map(buildSeedTrips().map((t) => [t.name, t]));
  const changed: Trip[] = [];
  const next = trips.map((trip) => {
    const sample = samples.get(LEGACY_SAMPLE_NAMES[trip.name] ?? '');
    if (!sample) return trip;
    const replaced = { ...sample, id: trip.id };
    changed.push(replaced);
    return replaced;
  });
  return { trips: next, changed };
}
