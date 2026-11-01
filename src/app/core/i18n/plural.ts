/**
 * Plural messages selected with Intl.PluralRules, so each language can declare
 * the categories it needs (es/en: one/other; ro: one/few/other). `#` is
 * replaced by the formatted count. Add a locale by adding its forms to each key.
 */
type PluralCategory = Intl.LDMLPluralRule;
type Forms = Partial<Record<PluralCategory, string>> & { other: string };

export const PLURALS = {
  scenario: { es: { one: '# escenario', other: '# escenarios' } },
  trip: { es: { one: '# viaje', other: '# viajes' } },
  savedTrip: { es: { one: '# viaje guardado', other: '# viajes guardados' } },
  night: { es: { one: '# noche', other: '# noches' } },
  nightAssigned: { es: { one: '# noche asignada', other: '# noches asignadas' } },
  day: { es: { one: '# día', other: '# días' } },
  dayWord: { es: { one: 'día', other: 'días' } },
  traveler: { es: { one: '# viajero', other: '# viajeros' } },
  person: { es: { one: '# persona', other: '# personas' } },
  destination: { es: { one: '# destino', other: '# destinos' } },
  plan: { es: { one: '# plan', other: '# planes' } },
  activity: { es: { one: '# actividad', other: '# actividades' } },
  option: { es: { one: '# opción', other: '# opciones' } },
  concept: { es: { one: '# concepto', other: '# conceptos' } },
  payment: { es: { one: '# pago', other: '# pagos' } },
  booking: { es: { one: '# reserva', other: '# reservas' } },
  confirmedBooking: { es: { one: '# reserva confirmada', other: '# reservas confirmadas' } },
  bookingRecord: { es: { one: 'registro de reserva', other: 'registros de reserva' } },
  bookedStays: { es: { one: 'una tiene reserva registrada', other: '# tienen reserva registrada' } },
  pendingDecision: { es: { one: '# decisión pendiente', other: '# decisiones pendientes' } },
  result: { es: { one: '# resultado', other: '# resultados' } },
  remainsUndated: { es: { one: 'quedará', other: 'quedarán' } },
} satisfies Record<string, Record<string, Forms>>;

export type PluralKey = keyof typeof PLURALS;

let defaultLocale = 'es';
const rulesCache = new Map<string, Intl.PluralRules>();
const numberCache = new Map<string, Intl.NumberFormat>();

/** Locale used when none is passed (set once from LOCALE_ID). */
export function setPluralLocale(locale: string): void {
  defaultLocale = locale;
}

function cached<T>(cache: Map<string, T>, locale: string, make: () => T): T {
  let value = cache.get(locale);
  if (!value) cache.set(locale, (value = make()));
  return value;
}

/** "1 noche", "3 noches"… in the given (or default) locale. */
export function plural(count: number, key: PluralKey, locale = defaultLocale): string {
  const byLocale = PLURALS[key] as Record<string, Forms>;
  const lang = locale.split('-')[0];
  const resolved = byLocale[locale] ? locale : byLocale[lang] ? lang : 'es';
  const forms = byLocale[resolved];
  const category = cached(rulesCache, resolved, () => new Intl.PluralRules(resolved)).select(count);
  const template = forms[category] ?? forms.other;
  return template.replace('#', cached(numberCache, resolved, () => new Intl.NumberFormat(resolved)).format(count));
}
