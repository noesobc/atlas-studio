import { uid } from '../domain/ids';
import { migrateTripZones } from '../domain/timezones';
import {
  Alternative,
  AlternativeGroup,
  CurrencyCode,
  Destination,
  ISODate,
  ItemType,
  ItineraryItem,
  Payment,
  Place,
  Reservation,
  Scenario,
  Stay,
  Task,
  TransportMode,
  Trip,
} from '../domain/models';

/** Sample data loaded on first run so every module has something to show. */

/** Bump when sample trips are added so existing installs receive them (see AtlasStore.load). */
export const SEED_VERSION = 3;

const AMALFI_PHOTO =
  'https://images.unsplash.com/photo-1612698093158-e07ac200d44e?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&q=85&w=1400';

const now = () => new Date().toISOString();

function dest(name: string, lat: number, lng: number, country = 'Italia'): Destination {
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
  bcn: { name: 'Aeropuerto de Barcelona', lat: 41.2974, lng: 2.0833 },
  mad: { name: 'Aeropuerto de Madrid-Barajas', lat: 40.4983, lng: -3.5676 },
  lis: { name: 'Aeropuerto de Lisboa', lat: 38.7742, lng: -9.1342 },
  kiv: { name: 'Aeropuerto de Chișinău', lat: 46.9277, lng: 28.931 },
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
// Costa Amalfitana — three independent scenarios
// ---------------------------------------------------------------------------

type Variant = 'Equilibrado' | 'Confort' | 'Aventura';

const P = {
  nap: { name: 'Aeropuerto de Nápoles', lat: 40.886, lng: 14.2908 },
  praiano: { name: 'Praiano', lat: 40.6122, lng: 14.5233 },
  positano: { name: 'Positano', lat: 40.6281, lng: 14.485 },
  capriPort: { name: 'Marina Grande, Capri', lat: 40.556, lng: 14.238 },
  rufolo: { name: 'Villa Rufolo', lat: 40.6489, lng: 14.6116 },
  ravelloFood: { name: 'Trattoria da Cumpà Cosimo', lat: 40.6497, lng: 14.6125 },
  sentiero: { name: 'Sendero de los Dioses (Bomerano)', lat: 40.6297, lng: 14.5367 },
  capriDinner: { name: 'Piazzetta, Capri', lat: 40.5507, lng: 14.2426 },
  anacapri: { name: 'Anacapri', lat: 40.5517, lng: 14.2167 },
  pompeii: { name: 'Pompeya', lat: 40.7506, lng: 14.4897 },
  furore: { name: 'Fiordo di Furore', lat: 40.6198, lng: 14.5503 },
};

function amalfiScenario(variant: Variant): { scenario: Scenario; refs: Record<string, string> } {
  const napoles = dest('Nápoles', 40.8518, 14.2681);
  const praiano = dest('Praiano', 40.6122, 14.5233);
  const capri = dest('Capri', 40.5507, 14.2426);
  const ravello = dest('Ravello', 40.6492, 14.6117);

  const stays = {
    Equilibrado: [
      ['Casa Angelina', 210],
      ['Hotel La Floridiana', 185],
      ['Villa Piedimonte', 120],
    ],
    Confort: [
      ['Casa Angelina · Suite vista mar', 290],
      ['Hotel La Floridiana · Junior Suite', 260],
      ['Villa Piedimonte · Superior', 150],
    ],
    Aventura: [
      ['B&B Il Pino', 180],
      ['Capri Inn', 160],
      ['Ravello Rooms', 120],
    ],
  }[variant] as [string, number][];

  const sPraiano = stay(praiano.id, stays[0][0], '2029-09-12', '2029-09-15', stays[0][1], 'EUR', { lat: 40.6116, lng: 14.5262 });
  const sCapri = stay(capri.id, stays[1][0], '2029-09-15', '2029-09-17', stays[1][1], 'EUR', { lat: 40.5512, lng: 14.2453 });
  const sRavello = stay(ravello.id, stays[2][0], '2029-09-17', '2029-09-19', stays[2][1], 'EUR', { lat: 40.6486, lng: 14.6101 });

  const flight = item({ type: 'transport', mode: 'flight', title: 'Vuelo Barcelona → Nápoles', subtitle: 'VY 6502 · Vueling', date: '2029-09-12', start: '09:40', end: '11:35', dest: napoles.id, origin: AIRPORTS.bcn, place: P.nap, cost: 92, qty: 2 });
  const returnFlight = item({ type: 'transport', mode: 'flight', title: 'Regreso a Barcelona', subtitle: 'VY 6503 · Vueling', date: '2029-09-19', start: '18:15', end: '20:10', dest: napoles.id, origin: P.nap, place: AIRPORTS.bcn, cost: 78, qty: 2 });

  const v = <T,>(e: T, c: T, a: T): T => (variant === 'Equilibrado' ? e : variant === 'Confort' ? c : a);

  const transfer = item(
    v(
      { type: 'transport', mode: 'transfer', title: 'Traslado privado a Praiano', subtitle: 'Nápoles → Praiano · 1 h 25 min', date: '2029-09-12', start: '12:00', end: '13:25', dest: praiano.id, place: P.praiano, cost: 74 } as ItemSpec,
      { type: 'transport', mode: 'transfer', title: 'Chófer privado a Praiano', subtitle: 'Mercedes Clase E · 1 h 25 min', date: '2029-09-12', start: '12:00', end: '13:25', dest: praiano.id, place: P.praiano, cost: 120 } as ItemSpec,
      { type: 'transport', mode: 'bus', title: 'Autobús SITA a Praiano', subtitle: 'Vía Sorrento · 2 h 10 min', date: '2029-09-12', start: '12:30', end: '14:40', dest: praiano.id, place: P.praiano, cost: 20, qty: 2 } as ItemSpec,
    ),
  );
  const toCapri = item(
    v(
      { type: 'transport', mode: 'ferry', title: 'Ferry Positano → Capri', subtitle: 'Positano Jet · 40 min', date: '2029-09-15', start: '15:00', end: '15:40', dest: capri.id, place: P.capriPort, cost: 25, qty: 2 } as ItemSpec,
      { type: 'transport', mode: 'ferry', title: 'Barco privado a Capri', subtitle: 'Lancha con patrón · 45 min', date: '2029-09-15', start: '15:00', end: '15:45', dest: capri.id, place: P.capriPort, cost: 160 } as ItemSpec,
      { type: 'transport', mode: 'ferry', title: 'Ferry Positano → Capri', subtitle: 'Positano Jet · 40 min', date: '2029-09-15', start: '15:00', end: '15:40', dest: capri.id, place: P.capriPort, cost: 25, qty: 2 } as ItemSpec,
    ),
  );
  const toRavello = item(
    v(
      { type: 'transport', mode: 'ferry', title: 'Traslado Capri → Ravello', subtitle: 'Ferry + taxi · 2 h 30 min', date: '2029-09-17', start: '10:00', end: '12:30', dest: ravello.id, place: P.rufolo, cost: 56 } as ItemSpec,
      { type: 'transport', mode: 'car', title: 'Coche privado a Ravello', subtitle: 'Desde Marina Grande · 2 h', date: '2029-09-17', start: '10:00', end: '12:00', dest: ravello.id, place: P.rufolo, cost: 110 } as ItemSpec,
      { type: 'transport', mode: 'other', title: 'Alquiler de scooter', subtitle: 'Recogida en Amalfi · 2 días', date: '2029-09-17', start: '10:00', end: '12:30', dest: ravello.id, place: P.rufolo, cost: 50 } as ItemSpec,
    ),
  );

  const items: ItineraryItem[] = [
    flight,
    transfer,
    item({ type: 'activity', title: 'Paseo por Positano', subtitle: 'Centro histórico · 2 h', date: '2029-09-12', start: '17:00', end: '19:00', dest: praiano.id, place: P.positano, cost: 0, qty: 2 }),
    item(
      v(
        { type: 'activity', title: 'Capri en barco', subtitle: 'Tour en grupo reducido', date: '2029-09-13', start: '08:30', end: '12:30', dest: capri.id, place: P.capriPort, cost: 95, qty: 2 } as ItemSpec,
        { type: 'activity', title: 'Excursión privada por Capri', subtitle: 'Barco privado y Grotta Azzurra', date: '2029-09-13', start: '08:30', end: '12:30', dest: capri.id, place: P.capriPort, cost: 150, qty: 2 } as ItemSpec,
        { type: 'activity', title: 'Kayak en Capri', subtitle: 'Farallones y cuevas', date: '2029-09-13', start: '08:30', end: '12:30', dest: capri.id, place: P.capriPort, cost: 50, qty: 2 } as ItemSpec,
      ),
    ),
    item(
      v(
        { type: 'activity', title: 'Ravello y Villa Rufolo', subtitle: 'Jardines y mirador', date: '2029-09-14', start: '10:00', end: '13:30', dest: ravello.id, place: P.rufolo, cost: 10, qty: 2 } as ItemSpec,
        { type: 'activity', title: 'Visita guiada a Villa Rufolo', subtitle: 'Guía privado', date: '2029-09-14', start: '10:00', end: '13:30', dest: ravello.id, place: P.rufolo, cost: 10, qty: 2 } as ItemSpec,
        { type: 'activity', title: 'Ruta en kayak por la costa', subtitle: 'Fiordo di Furore', date: '2029-09-14', start: '10:00', end: '13:30', dest: praiano.id, place: P.furore, cost: 45, qty: 2 } as ItemSpec,
      ),
    ),
    item({ type: 'food', title: v('Almuerzo en Ravello', 'Almuerzo en Ravello', 'Almuerzo en Ravello'), subtitle: 'Cocina de la costa', date: '2029-09-14', start: '12:30', end: '14:00', dest: ravello.id, place: P.ravelloFood, cost: v(40, 55, 30), qty: 2 }),
    item({ type: 'activity', title: 'Sendero de los Dioses', subtitle: 'Bomerano → Nocelle · 3 h', date: '2029-09-15', start: '08:00', end: '11:00', dest: praiano.id, place: P.sentiero, cost: 0, qty: 2 }),
    toCapri,
    item({ type: 'food', title: 'Cena en Capri', subtitle: 'Reserva para 2', date: '2029-09-15', start: '20:00', end: '21:30', dest: capri.id, place: P.capriDinner, cost: v(65, 90, 50), qty: 2 }),
    toRavello,
    item({ type: 'activity', title: v('Pompeya', 'Pompeya con guía arqueólogo', 'Pompeya'), subtitle: 'Parque arqueológico', date: '2029-09-18', start: '09:30', end: '13:30', dest: ravello.id, place: P.pompeii, cost: v(18, 35, 18), qty: 2 }),
    returnFlight,
    item({ type: 'other', title: v('Seguro de viaje', 'Seguro de viaje premium', 'Seguro de viaje básico'), subtitle: 'Cobertura médica y cancelación', cost: v(30, 40, 25), qty: 2 }),
  ];

  if (variant !== 'Confort') {
    items.splice(
      9,
      0,
      item({ type: 'activity', title: 'Clase de limoncello', subtitle: 'Taller familiar en Anacapri', date: '2029-09-16', start: '16:00', end: '18:00', dest: capri.id, place: P.anacapri, cost: v(32, 32, 12), qty: 2 }),
    );
  }
  if (variant === 'Aventura') {
    items.push(item({ type: 'activity', title: 'Villa Rufolo al atardecer', subtitle: 'Entrada general', date: '2029-09-17', start: '17:00', end: '18:30', dest: ravello.id, place: P.rufolo, cost: 10, qty: 2 }));
  }

  const flightGroup = group(
    'transport',
    'Vuelo de ida',
    flight.id,
    [
      alt('VY 6500', 'Vueling', 'Directo · Equipaje de mano', 82, { startTime: '07:15', endTime: '09:10', duration: '1 h 55 min' }),
      alt('VY 6502', 'Vueling', 'Directo · Cambios incluidos', 92, { startTime: '09:40', endTime: '11:35', duration: '1 h 55 min' }),
      alt('AZ 0077', 'ITA Airways', '1 escala · No reembolsable', 71, { startTime: '12:20', endTime: '15:50', duration: '3 h 30 min' }),
    ],
    1,
  );
  const returnGroup = group(
    'transport',
    'Vuelo de regreso',
    returnFlight.id,
    [
      alt('VY 6503', 'Vueling', 'Directo · Equipaje de mano', 78, { startTime: '18:15', endTime: '20:10', duration: '1 h 55 min' }),
      alt('FR 2214', 'Ryanair', 'Directo · Solo bolso', 54, { startTime: '06:30', endTime: '08:25', duration: '1 h 55 min' }),
    ],
    0,
  );
  const capriRate = stays[1][1];
  const capriGroup = group(
    'stay',
    'Alojamiento en Capri',
    sCapri.id,
    [
      alt(stays[1][0], 'Booking', 'Desayuno incluido · Terraza', capriRate, { rating: 4.6, location: { lat: 40.5512, lng: 14.2453 } }),
      alt('Hotel Villa Sarah', 'Hotel directo', 'Jardín y piscina · 8 min a la Piazzetta', capriRate + 35, { rating: 4.8, location: { lat: 40.5526, lng: 14.2459 } }),
      alt('Il Girasole', 'Airbnb', 'Anacapri · Vistas al mar · Cocina', capriRate - 40, { rating: 4.4, location: { lat: 40.5534, lng: 14.2181 } }),
    ],
    0,
  );

  const capriTour = items[3];
  const tourGroup = group(
    'activity',
    'Excursión a Capri',
    capriTour.id,
    [
      alt(capriTour.title, 'Capri Boat Tours', capriTour.subtitle ?? '', capriTour.cost.amount, { startTime: '08:30', endTime: '12:30' }),
      alt('Ferry y Grotta Azzurra por libre', 'NLG Ferries', 'Sin guía · horario flexible', 38, { startTime: '09:00', endTime: '15:00' }),
      alt('Vuelta a la isla en barco privado', 'Capri Blue Boats', 'Hasta 6 personas · aperitivo a bordo', 180, { startTime: '09:30', endTime: '13:30' }),
    ],
    0,
  );

  const descriptions: Record<Variant, string> = {
    Equilibrado: 'Buen equilibrio entre comodidad y precio.',
    Confort: 'Traslados privados y habitaciones con vistas.',
    Aventura: 'Más actividad al aire libre y alojamientos sencillos.',
  };

  return {
    scenario: {
      id: uid('sc'),
      name: variant,
      description: descriptions[variant],
      destinations: [napoles, praiano, capri, ravello],
      stays: [sPraiano, sCapri, sRavello],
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
  const eq = amalfiScenario('Equilibrado');
  const co = amalfiScenario('Confort');
  const av = amalfiScenario('Aventura');

  const resStay: Reservation = { id: uid('res'), scenarioId: eq.scenario.id, targetType: 'stay', targetId: eq.refs['stayPraiano'], provider: 'Casa Angelina', confirmationCode: 'CA-48213', amount: { amount: 630, currency: 'EUR' }, createdAt: now() };
  const resFlight: Reservation = { id: uid('res'), scenarioId: eq.scenario.id, targetType: 'item', targetId: eq.refs['flight'], alternativeId: eq.refs['flightAlt'], provider: 'Vueling', confirmationCode: 'K7Q2LM', amount: { amount: 184, currency: 'EUR' }, createdAt: now() };
  const resTour: Reservation = { id: uid('res'), scenarioId: eq.scenario.id, targetType: 'item', targetId: eq.refs['capriTour'], provider: 'Capri Boat Tours', amount: { amount: 190, currency: 'EUR' }, createdAt: now() };
  const resTransfer: Reservation = { id: uid('res'), scenarioId: eq.scenario.id, targetType: 'item', targetId: eq.refs['transfer'], provider: 'Amalfi Drivers', amount: { amount: 74, currency: 'EUR' }, createdAt: now() };

  const payments: Payment[] = [
    { id: uid('pay'), reservationId: resStay.id, concept: 'Depósito', amount: { amount: 200, currency: 'EUR' }, dueDate: '2029-06-10', paidAt: '2029-06-10T10:00:00.000Z' },
    { id: uid('pay'), reservationId: resStay.id, concept: 'Resto de la estancia', amount: { amount: 430, currency: 'EUR' }, dueDate: '2029-08-28' },
    { id: uid('pay'), reservationId: resFlight.id, concept: 'Billetes', amount: { amount: 184, currency: 'EUR' }, dueDate: '2029-05-02', paidAt: '2029-05-02T10:00:00.000Z' },
    { id: uid('pay'), reservationId: resTour.id, concept: 'Pago del tour', amount: { amount: 190, currency: 'EUR' }, dueDate: '2029-09-05' },
    { id: uid('pay'), reservationId: resTransfer.id, concept: 'Pago al conductor', amount: { amount: 74, currency: 'EUR' }, dueDate: '2029-09-12', dueLabel: 'En destino' },
  ];

  return {
    id: uid('trp'),
    name: 'Costa Amalfitana',
    country: 'Italia',
    startDate: '2029-09-12',
    endDate: '2029-09-19',
    travelers: 2,
    currency: 'EUR',
    budget: { target: 2800, categoryLimits: { stay: 1400, transport: 600 } },
    status: 'planning',
    cover: 'sea',
    coverImage: AMALFI_PHOTO,
    scenarios: [eq.scenario, co.scenario, av.scenario],
    activeScenarioId: eq.scenario.id,
    primaryScenarioId: eq.scenario.id,
    reservations: [resStay, resFlight, resTour, resTransfer],
    payments,
    tasks: [
      task('Reservar traslado a Praiano', true),
      task('Confirmar tour en barco', false, '2029-09-05'),
      task('Comprar entradas de Pompeya', false),
      task('Revisar seguro de viaje', true),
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
  cover: Trip['cover'];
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
  const scenario: Scenario = { id: uid('sc'), name: 'Plan principal', description: '', destinations, stays, items, alternativeGroups: [], createdAt: now() };
  const reservations: Reservation[] = [];
  const payments: Payment[] = [];
  if (opts.reserveAll) {
    for (const s of stays) {
      const nights = Math.round((Date.parse(s.checkOut) - Date.parse(s.checkIn)) / 86_400_000);
      const r: Reservation = { id: uid('res'), scenarioId: scenario.id, targetType: 'stay', targetId: s.id, provider: s.name, amount: { amount: s.nightlyRate.amount * nights, currency: s.nightlyRate.currency }, createdAt: now() };
      reservations.push(r);
      payments.push({ id: uid('pay'), reservationId: r.id, concept: 'Estancia', amount: r.amount, paidAt: now() });
    }
    for (const i of items.filter((x) => x.type === 'transport')) {
      const r: Reservation = { id: uid('res'), scenarioId: scenario.id, targetType: 'item', targetId: i.id, provider: i.subtitle ?? i.title, amount: { amount: i.cost.amount * i.quantity, currency: i.cost.currency }, createdAt: now() };
      reservations.push(r);
      payments.push({ id: uid('pay'), reservationId: r.id, concept: 'Billetes', amount: r.amount, paidAt: now() });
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
    cover: opts.cover,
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
// Moldavia — two scenarios with costs mostly in lei (MDL)
// ---------------------------------------------------------------------------

const M = {
  airport: { name: 'Aeropuerto de Chișinău', lat: 46.9277, lng: 28.931 },
  center: { name: 'Catedral de la Natividad', lat: 47.0247, lng: 28.8322 },
  market: { name: 'Piața Centrală', lat: 47.0176, lng: 28.8478 },
  museum: { name: 'Museo Nacional de Historia', lat: 47.0262, lng: 28.8297 },
  cricova: { name: 'Bodega Cricova', lat: 47.1386, lng: 28.8619 },
  milestii: { name: 'Mileștii Mici', lat: 46.9133, lng: 28.8306 },
  orhei: { name: 'Orheiul Vechi', lat: 47.3017, lng: 28.9786 },
  soroca: { name: 'Fortaleza de Soroca', lat: 48.1597, lng: 28.3036 },
  saharna: { name: 'Monasterio de Saharna', lat: 47.6936, lng: 28.9667 },
  tipova: { name: 'Monasterio de Țipova', lat: 47.6236, lng: 28.9919 },
  purcari: { name: 'Bodega Purcari', lat: 46.5214, lng: 29.8603 },
  valea: { name: 'Parque Valea Morilor', lat: 47.0306, lng: 28.8156 },
  dinner: { name: 'Restaurante en el centro', lat: 47.0228, lng: 28.8355 },
};

function moldovaScenario(variant: 'base' | 'north'): { scenario: Scenario; refs: Record<string, string> } {
  const chisinau = dest('Chișinău', 47.0105, 28.8638, 'Moldavia');
  const orhei = dest('Orheiul Vechi', 47.3017, 28.9786, 'Moldavia');
  const soroca = dest('Soroca', 48.1581, 28.2994, 'Moldavia');
  const mdl = (s: Omit<ItemSpec, 'currency'>) => item({ ...s, currency: 'MDL' });

  const outbound = item({ type: 'transport', mode: 'flight', title: 'Vuelo Madrid → Chișinău', subtitle: 'TAROM · vía Bucarest', date: '2027-05-14', start: '13:10', end: '20:45', dest: chisinau.id, origin: AIRPORTS.mad, place: M.airport, cost: 165, qty: 2 });
  const inbound = item({ type: 'transport', mode: 'flight', title: 'Vuelo Chișinău → Madrid', subtitle: 'TAROM · vía Bucarest', date: '2027-05-21', start: '06:30', end: '12:40', dest: chisinau.id, origin: AIRPORTS.kiv, place: AIRPORTS.mad, cost: 140, qty: 2 });

  const common: ItineraryItem[] = [
    outbound,
    mdl({ type: 'transport', mode: 'transfer', title: 'Taxi al centro', subtitle: 'Aeropuerto → centro · 30 min', date: '2027-05-14', start: '21:00', end: '21:30', dest: chisinau.id, place: M.center, cost: 150 }),
    item({ type: 'activity', title: 'Paseo por el centro de Chișinău', subtitle: 'Catedral y parque Ștefan cel Mare', date: '2027-05-15', start: '10:00', end: '13:00', dest: chisinau.id, place: M.center, cost: 0, qty: 2 }),
    mdl({ type: 'food', title: 'Almuerzo en el Mercado Central', subtitle: 'Placinte y productos locales', date: '2027-05-15', start: '13:00', end: '14:00', dest: chisinau.id, place: M.market, cost: 300, qty: 2 }),
    mdl({ type: 'activity', title: 'Museo Nacional de Historia', date: '2027-05-15', start: '16:00', end: '18:00', dest: chisinau.id, place: M.museum, cost: 50, qty: 2 }),
    mdl({ type: 'activity', title: 'Bodega Cricova con cata', subtitle: 'Galerías subterráneas · reserva previa', date: '2027-05-16', start: '11:00', end: '14:00', dest: chisinau.id, place: M.cricova, cost: 650, qty: 2 }),
    inbound,
    mdl({ type: 'transport', mode: 'transfer', title: 'Taxi al aeropuerto', date: '2027-05-21', start: '04:30', end: '05:00', dest: chisinau.id, place: M.airport, cost: 150 }),
    item({ type: 'other', title: 'Seguro de viaje', subtitle: 'Cobertura médica', cost: 28, qty: 2 }),
    item({ type: 'other', title: 'eSIM con datos', subtitle: '10 GB · 15 días', cost: 10 }),
  ];

  if (variant === 'base') {
    const apartment = stay(chisinau.id, 'Apartamento en el centro', '2027-05-14', '2027-05-21', 1300, 'MDL', { lat: 47.0221, lng: 28.8373 });
    const items = [
      ...common,
      mdl({ type: 'food', title: 'Cena con placinte y vino', date: '2027-05-16', start: '20:00', end: '21:30', dest: chisinau.id, place: M.dinner, cost: 450, qty: 2 }),
      mdl({ type: 'activity', title: 'Excursión a Orheiul Vechi', subtitle: 'Monasterio rupestre · tour de día', date: '2027-05-17', start: '09:00', end: '17:00', dest: orhei.id, place: M.orhei, cost: 900, qty: 2 }),
      mdl({ type: 'transport', mode: 'bus', title: 'Autobús a Soroca', subtitle: 'Desde la estación norte · 3 h', date: '2027-05-18', start: '07:30', end: '10:30', dest: soroca.id, place: M.soroca, cost: 140, qty: 2 }),
      mdl({ type: 'activity', title: 'Fortaleza de Soroca', date: '2027-05-18', start: '11:00', end: '13:00', dest: soroca.id, place: M.soroca, cost: 50, qty: 2 }),
      mdl({ type: 'transport', mode: 'bus', title: 'Autobús de vuelta a Chișinău', date: '2027-05-18', start: '16:00', end: '19:00', dest: chisinau.id, place: M.center, cost: 140, qty: 2 }),
      mdl({ type: 'activity', title: 'Galerías de Mileștii Mici', subtitle: 'Visita en coche por las bodegas', date: '2027-05-19', start: '11:00', end: '13:30', dest: chisinau.id, place: M.milestii, cost: 750, qty: 2 }),
      // Overlaps the visit above on purpose, to try the conflict tools.
      mdl({ type: 'food', title: 'Clase de cocina moldava', subtitle: 'Sarmale y mămăligă', date: '2027-05-19', start: '13:00', end: '15:00', dest: chisinau.id, place: M.dinner, cost: 600, qty: 2 }),
      item({ type: 'activity', title: 'Parque Valea Morilor', date: '2027-05-20', start: '10:00', end: '12:00', dest: chisinau.id, place: M.valea, cost: 0, qty: 2 }),
      mdl({ type: 'food', title: 'Cena de despedida', date: '2027-05-20', start: '20:00', end: '22:00', dest: chisinau.id, place: M.dinner, cost: 700, qty: 2 }),
    ];
    const flightGroup = group(
      'transport',
      'Vuelo de ida',
      outbound.id,
      [
        alt('TAROM', 'vía Bucarest', '1 escala · Maleta facturada', 165, { startTime: '13:10', endTime: '20:45', duration: '6 h 35 min' }),
        alt('Turkish Airlines', 'vía Estambul', '1 escala · Comida a bordo', 210, { startTime: '07:05', endTime: '17:40', duration: '9 h 35 min' }),
        alt('LOT', 'vía Varsovia', '1 escala · Solo equipaje de mano', 139, { startTime: '10:20', endTime: '19:55', duration: '8 h 35 min' }),
      ],
      0,
    );
    const stayGroup = group(
      'stay',
      'Alojamiento en Chișinău',
      apartment.id,
      [
        alt('Apartamento en el centro', 'Airbnb', 'Cocina · 5 min a la catedral', 1300, { price: { amount: 1300, currency: 'MDL' }, rating: 4.7, location: { lat: 47.0221, lng: 28.8373 } }),
        alt('Hotel de 4 estrellas', 'Booking', 'Desayuno incluido · Gimnasio', 1900, { price: { amount: 1900, currency: 'MDL' }, rating: 4.5, location: { lat: 47.0262, lng: 28.8398 } }),
        alt('Hostal con habitación doble', 'Hostelworld', 'Baño privado · Ambiente joven', 800, { price: { amount: 800, currency: 'MDL' }, rating: 4.3, location: { lat: 47.0189, lng: 28.8421 } }),
      ],
      0,
    );
    return {
      scenario: {
        id: uid('sc'),
        name: 'Base en Chișinău',
        description: 'Un solo alojamiento y excursiones de un día en transporte público.',
        destinations: [chisinau, orhei, soroca],
        stays: [apartment],
        items,
        alternativeGroups: [flightGroup, stayGroup],
        createdAt: now(),
      },
      refs: { outbound: outbound.id, cricova: items[5].id },
    };
  }

  const saharna = dest('Saharna', 47.6936, 28.9667, 'Moldavia');
  const stays = [
    stay(chisinau.id, 'Apartamento en el centro', '2027-05-14', '2027-05-16', 1300, 'MDL', { lat: 47.0221, lng: 28.8373 }),
    stay(orhei.id, 'Casa rural en Butuceni', '2027-05-16', '2027-05-18', 1100, 'MDL', { lat: 47.3, lng: 28.9842 }),
    stay(soroca.id, 'Pensión junto al Dniéster', '2027-05-18', '2027-05-19', 900, 'MDL', { lat: 48.1561, lng: 28.2975 }),
    stay(chisinau.id, 'Apartamento en el centro', '2027-05-19', '2027-05-21', 1300, 'MDL', { lat: 47.0221, lng: 28.8373 }),
  ];
  const items = [
    ...common,
    item({ type: 'transport', mode: 'car', title: 'Alquiler de coche', subtitle: 'Compacto · 5 días', date: '2027-05-16', start: '15:00', end: '15:30', dest: chisinau.id, place: M.center, cost: 35, qty: 5 }),
    mdl({ type: 'transport', mode: 'other', title: 'Combustible', subtitle: '≈ 600 km', cost: 1400 }),
    mdl({ type: 'activity', title: 'Ruta a pie por Orheiul Vechi', subtitle: 'Monasterio rupestre y miradores', date: '2027-05-17', start: '09:30', end: '13:00', dest: orhei.id, place: M.orhei, cost: 0, qty: 2 }),
    mdl({ type: 'food', title: 'Cena casera en Butuceni', subtitle: 'Incluida con la casa rural', date: '2027-05-17', start: '19:30', end: '21:00', dest: orhei.id, place: M.orhei, cost: 350, qty: 2 }),
    mdl({ type: 'activity', title: 'Monasterios de Saharna y Țipova', date: '2027-05-18', start: '09:00', end: '13:00', dest: saharna.id, place: M.saharna, cost: 0, qty: 2 }),
    mdl({ type: 'activity', title: 'Fortaleza de Soroca', subtitle: 'Al atardecer', date: '2027-05-18', start: '17:00', end: '19:00', dest: soroca.id, place: M.soroca, cost: 50, qty: 2 }),
    mdl({ type: 'activity', title: 'Bodega Purcari', subtitle: 'Visita y almuerzo con maridaje', date: '2027-05-20', start: '11:00', end: '16:00', dest: chisinau.id, place: M.purcari, cost: 1200, qty: 2 }),
    mdl({ type: 'food', title: 'Cena de despedida', date: '2027-05-20', start: '20:30', end: '22:00', dest: chisinau.id, place: M.dinner, cost: 700, qty: 2 }),
  ];
  return {
    scenario: {
      id: uid('sc'),
      name: 'Ruta por el norte',
      description: 'Coche de alquiler y noches en Orheiul Vechi y Soroca.',
      destinations: [chisinau, orhei, saharna, soroca],
      stays,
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
    name: 'Moldavia: vino y monasterios',
    country: 'República de Moldavia',
    startDate: '2027-05-14',
    endDate: '2027-05-21',
    travelers: 2,
    currency: 'EUR',
    budget: { target: 1800, categoryLimits: { stay: 500 } },
    status: 'planning',
    cover: 'sage',
    scenarios: [base.scenario, north.scenario],
    activeScenarioId: base.scenario.id,
    primaryScenarioId: base.scenario.id,
    reservations: [flightRes, cricovaRes],
    payments: [
      { id: uid('pay'), reservationId: flightRes.id, concept: 'Billetes', amount: { amount: 330, currency: 'EUR' }, paidAt: now() },
      { id: uid('pay'), reservationId: cricovaRes.id, concept: 'Pago en la bodega', amount: { amount: 1300, currency: 'MDL' }, dueDate: '2027-05-16', dueLabel: 'En destino' },
    ],
    tasks: [
      task('Comprobar validez del pasaporte'),
      task('Reservar la cata en Cricova', true),
      task('Cambiar algo de efectivo a lei', false, '2027-05-10'),
      task('Elegir entre base fija o ruta por el norte'),
    ],
    createdAt: now(),
    updatedAt: now(),
  };
}

export function buildSeedTrips(): Trip[] {
  const lisboa = simpleTrip({
    name: 'Lisboa en otoño',
    country: 'Portugal',
    start: '2027-10-04',
    end: '2027-10-08',
    travelers: 2,
    status: 'confirmed',
    cover: 'terracotta',
    target: 1400,
    destinations: [dest('Lisboa', 38.7223, -9.1393, 'Portugal'), dest('Sintra', 38.8029, -9.3817, 'Portugal')],
    stays: ([l, s]) => [stay(l.id, 'Memmo Alfama', '2027-10-04', '2027-10-07', 165), stay(s.id, 'Quinta da Capela', '2027-10-07', '2027-10-08', 140)],
    items: ([l, s]) => [
      item({ type: 'transport', mode: 'flight', title: 'Vuelo Madrid → Lisboa', subtitle: 'TP 1015 · TAP', date: '2027-10-04', start: '08:10', end: '08:25', dest: l.id, origin: AIRPORTS.mad, place: { name: 'Aeropuerto de Lisboa', lat: 38.7742, lng: -9.1342 }, cost: 96, qty: 2 }),
      item({ type: 'activity', title: 'Tranvía 28 y Alfama', date: '2027-10-04', start: '16:00', end: '18:30', dest: l.id, place: { name: 'Alfama', lat: 38.7139, lng: -9.1300 }, cost: 3, qty: 2 }),
      item({ type: 'food', title: 'Cena con fado', date: '2027-10-05', start: '20:30', end: '23:00', dest: l.id, place: { name: 'Clube de Fado', lat: 38.7105, lng: -9.1296 }, cost: 55, qty: 2 }),
      item({ type: 'activity', title: 'Palacio da Pena', date: '2027-10-07', start: '10:00', end: '13:00', dest: s.id, place: { name: 'Palacio da Pena', lat: 38.7876, lng: -9.3906 }, cost: 20, qty: 2 }),
      item({ type: 'transport', mode: 'flight', title: 'Vuelo Lisboa → Madrid', subtitle: 'TP 1026 · TAP', date: '2027-10-08', start: '19:40', end: '21:55', dest: l.id, origin: AIRPORTS.lis, place: AIRPORTS.mad, cost: 88, qty: 2 }),
    ],
    reserveAll: true,
    tasks: [task('Imprimir tarjetas de embarque'), task('Reservar mesa con fado', true)],
  });

  const tokio = simpleTrip({
    name: 'Tokio 2027',
    country: 'Japón',
    start: '2027-04-16',
    end: '2027-04-27',
    travelers: 2,
    status: 'planning',
    cover: 'night',
    target: 5200,
    destinations: [dest('Tokio', 35.6762, 139.6503, 'Japón'), dest('Kioto', 35.0116, 135.7681, 'Japón'), dest('Osaka', 34.6937, 135.5023, 'Japón')],
    stays: ([t, k, o]) => [
      stay(t.id, 'Hotel Gracery Shinjuku', '2027-04-16', '2027-04-21', 21000, 'JPY'),
      stay(k.id, 'Ryokan Yachiyo', '2027-04-21', '2027-04-25', 38000, 'JPY'),
      stay(o.id, 'Cross Hotel Osaka', '2027-04-25', '2027-04-27', 19000, 'JPY'),
    ],
    items: ([t, k, o]) => [
      item({ type: 'transport', mode: 'flight', title: 'Vuelo Madrid → Tokio', subtitle: 'Iberia · directo', date: '2027-04-16', start: '12:30', end: '08:00', endDate: '2027-04-17', dest: t.id, origin: AIRPORTS.mad, place: { name: 'Aeropuerto de Narita', lat: 35.772, lng: 140.3929 }, cost: 890, qty: 2 }),
      item({ type: 'activity', title: 'teamLab Planets', date: '2027-04-18', start: '10:00', end: '12:00', dest: t.id, place: { name: 'teamLab Planets', lat: 35.6491, lng: 139.7898 }, cost: 3800, currency: 'JPY', qty: 2 }),
      item({ type: 'transport', mode: 'train', title: 'Shinkansen a Kioto', subtitle: 'Nozomi · 2 h 15 min', date: '2027-04-21', start: '09:00', end: '11:15', dest: k.id, place: { name: 'Estación de Kioto', lat: 34.9858, lng: 135.7588 }, cost: 14170, currency: 'JPY', qty: 2 }),
      item({ type: 'activity', title: 'Fushimi Inari al amanecer', date: '2027-04-22', start: '06:30', end: '09:00', dest: k.id, place: { name: 'Fushimi Inari', lat: 34.9671, lng: 135.7727 }, cost: 0, currency: 'JPY', qty: 2 }),
      item({ type: 'food', title: 'Kaiseki en Gion', date: '2027-04-23', start: '19:00', end: '21:00', dest: k.id, place: { name: 'Gion', lat: 35.0037, lng: 135.7788 }, cost: 16000, currency: 'JPY', qty: 2 }),
      item({ type: 'food', title: 'Ruta de street food en Dotonbori', date: '2027-04-26', start: '19:00', end: '21:00', dest: o.id, place: { name: 'Dotonbori', lat: 34.6687, lng: 135.5013 }, cost: 4500, currency: 'JPY', qty: 2 }),
    ],
    tasks: [task('Solicitar JR Pass', true), task('Reservar ryokan en Kioto', true), task('Añadir seguro de viaje'), task('Comprar tarjeta Suica')],
  });

  const copenhague = simpleTrip({
    name: 'Copenhague',
    country: 'Dinamarca',
    start: '2026-05-06',
    end: '2026-05-10',
    travelers: 3,
    status: 'finished',
    cover: 'sage',
    target: 2100,
    destinations: [dest('Copenhague', 55.6761, 12.5683, 'Dinamarca')],
    stays: ([c]) => [stay(c.id, 'Hotel SP34', '2026-05-06', '2026-05-10', 2100, 'DKK')],
    items: ([c]) => [
      item({ type: 'transport', mode: 'flight', title: 'Vuelo Barcelona → Copenhague', subtitle: 'SK 582 · SAS', date: '2026-05-06', start: '10:05', end: '13:10', dest: c.id, origin: AIRPORTS.bcn, place: { name: 'Aeropuerto de Kastrup', lat: 55.618, lng: 12.6508 }, cost: 145, qty: 3 }),
      item({ type: 'activity', title: 'Tivoli Gardens', date: '2026-05-07', start: '17:00', end: '21:00', dest: c.id, place: { name: 'Tivoli', lat: 55.6737, lng: 12.5681 }, cost: 165, currency: 'DKK', qty: 3 }),
      item({ type: 'food', title: 'Cena en Reffen', date: '2026-05-08', start: '19:30', end: '21:30', dest: c.id, place: { name: 'Reffen', lat: 55.6931, lng: 12.6081 }, cost: 220, currency: 'DKK', qty: 3 }),
    ],
    reserveAll: true,
  });

  return [amalfiTrip(), lisboa, tokio, copenhague, buildMoldovaTrip()].map((t) => migrateTripZones(t).trip);
}

/**
 * Seed v3: sample flights now know where they leave from. Trips saved from an
 * earlier seed get the origin (and Tokio its real next-morning arrival) on
 * matching, still-originless journeys; anything the user changed stays as is.
 */
export function patchSeedJourneys(trips: Trip[]): { trips: Trip[]; changed: Trip[] } {
  const reference = new Map<string, ItineraryItem>();
  for (const t of buildSeedTrips()) for (const s of t.scenarios) for (const i of s.items) if (i.origin) reference.set(`${t.name}|${i.title}`, i);
  const changed: Trip[] = [];
  const next = trips.map((trip) => {
    let touched = false;
    const scenarios = trip.scenarios.map((s) => ({
      ...s,
      items: s.items.map((item) => {
        const ref = reference.get(`${trip.name}|${item.title}`);
        if (!ref || item.origin || item.type !== 'transport') return item;
        touched = true;
        const legacyEnd = item.endTime === '23:59' && !item.endDate && ref.endDate;
        return {
          ...item,
          origin: ref.origin,
          location: ref.location,
          ...(legacyEnd ? { endTime: ref.endTime, endDate: ref.endDate } : {}),
          startZone: undefined,
          endZone: undefined,
        };
      }),
    }));
    if (!touched) return trip;
    const patched = { ...trip, scenarios };
    changed.push(patched);
    return patched;
  });
  return { trips: next, changed };
}
