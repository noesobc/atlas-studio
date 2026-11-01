import { TestBed } from '@angular/core/testing';
import { TranslocoService, TranslocoTestingModule } from '@jsverse/transloco';
import en from '../../../assets/i18n/en.json';
import es from '../../../assets/i18n/es.json';
import ro from '../../../assets/i18n/ro.json';
import { formatDate, formatHour, formatTime, rangeLabel } from '../../domain/dates';
import { formatMoney } from '../../domain/money';
import { LanguageService } from './language.service';
import { Language, LANGUAGES, setActiveLanguage, t } from './locale';
import { plural } from './plural';

type Tree = { [key: string]: string | Tree };

function keys(tree: Tree, prefix = ''): string[] {
  return Object.entries(tree).flatMap(([k, v]) => (typeof v === 'string' ? [prefix + k] : keys(v, `${prefix}${k}.`)));
}

function values(tree: Tree): string[] {
  return Object.values(tree).flatMap((v) => (typeof v === 'string' ? [v] : values(v)));
}

const files: Record<Language, Tree> = { en, es, ro };

describe('translation files', () => {
  it('en, es and ro have exactly the same keys', () => {
    const base = keys(en).sort();
    expect(base.length).toBeGreaterThan(500);
    expect(keys(es).sort()).toEqual(base);
    expect(keys(ro).sort()).toEqual(base);
  });

  it('every language has a file and a locale', () => {
    expect(Object.keys(LANGUAGES).sort()).toEqual(Object.keys(files).sort());
  });

  it('keeps the same {{params}} as English in every text', () => {
    const params = (s: string) => [...s.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((m) => m[1]).sort().join(',');
    const enKeys = keys(en);
    const lookup = (tree: Tree, key: string) => key.split('.').reduce<Tree | string>((node, k) => (node as Tree)[k], tree) as string;
    for (const lang of ['es', 'ro'] as const) {
      const mismatched = enKeys.filter((k) => params(lookup(files[lang], k)) !== params(lookup(en, k)));
      expect(mismatched, lang).toEqual([]);
    }
  });

  it('writes Romanian with comma-below ș and ț, never the cedilla forms', () => {
    const text = values(ro).join(' ');
    expect(text).not.toMatch(/[şţŞŢ]/);
    expect(text).toMatch(/[șț]/);
  });

  it('gives every plural the one/few/other forms', () => {
    for (const lang of Object.keys(files) as Language[]) {
      const plurals = (files[lang]['shared'] as Tree)['plural'] as Tree;
      for (const [key, forms] of Object.entries(plurals)) expect(Object.keys(forms).sort(), `${lang}.${key}`).toEqual(['few', 'one', 'other']);
    }
  });
});

describe('active language', () => {
  let transloco: TranslocoService;

  beforeAll(() => {
    TestBed.configureTestingModule({
      imports: [TranslocoTestingModule.forRoot({ langs: { en, es, ro }, translocoConfig: { availableLangs: ['en', 'es', 'ro'], defaultLang: 'en' }, preloadLangs: true })],
    });
    transloco = TestBed.inject(TranslocoService);
  });

  const use = (lang: Language) => {
    transloco.setActiveLang(lang);
    setActiveLanguage(lang);
  };
  afterAll(() => use('en'));

  it('formats times with the 24-hour clock in every language', () => {
    use('en');
    expect(formatTime('15:00')).toBe('15:00');
    expect(formatTime('09:05')).toBe('09:05');
    expect(formatHour(7)).toBe('07:00');
    expect(formatHour(0)).toBe('00:00');
    use('es');
    expect(formatTime('15:00')).toBe('15:00');
    expect(formatHour(7)).toBe('07:00');
    use('ro');
    expect(formatTime('09:05')).toBe('09:05');
  });

  it('formats money and dates per locale', () => {
    use('en');
    expect(formatMoney(4270, 'USD')).toBe('$4,270');
    expect(formatDate('2027-07-16', { day: 'numeric', month: 'short', year: 'numeric' })).toBe('Jul 16, 2027');
    use('es');
    expect(formatMoney(4270, 'EUR').replace(/\s/g, ' ')).toBe('4270 €');
    expect(formatMoney(14270, 'EUR').replace(/\s/g, ' ')).toBe('14.270 €');
    expect(rangeLabel('2027-07-16', '2027-07-26').replace(/\s/g, ' ')).toBe('16–26 jul 2027');
    use('ro');
    expect(formatMoney(4270, 'EUR').replace(/\s/g, ' ')).toBe('4.270 EUR');
  });

  it('picks Romanian plural forms: one, few (0, 2–19) and other (20+ with "de")', () => {
    use('ro');
    expect(plural(1, 'night')).toBe('1 noapte');
    expect(plural(3, 'night')).toBe('3 nopți');
    expect(plural(0, 'night')).toBe('0 nopți');
    expect(plural(20, 'night')).toBe('20 de nopți');
    use('es');
    expect(plural(1, 'night')).toBe('1 noche');
    expect(plural(5, 'night')).toBe('5 noches');
  });

  it('translates code-side texts in the active language', () => {
    use('es');
    expect(t('shared.nav.trips')).toBe('Mis viajes');
    use('ro');
    expect(t('shared.nav.trips')).toBe('Călătoriile mele');
    use('en');
    expect(t('shared.nav.trips')).toBe('My trips');
  });
});

describe('initial language', () => {
  beforeEach(() => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ imports: [TranslocoTestingModule.forRoot({ langs: { en }, translocoConfig: { availableLangs: ['en', 'es', 'ro'], defaultLang: 'en' } })] });
  });
  const setup = (saved: string | null, browser: string[]) => {
    localStorage.clear();
    if (saved) localStorage.setItem('atlas.language', saved);
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(browser);
    vi.spyOn(navigator, 'language', 'get').mockReturnValue(browser[0] ?? '');
    return TestBed.inject(LanguageService).initialLanguage();
  };
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('prefers the saved choice', () => expect(setup('ro', ['es-ES'])).toBe('ro'));
  it('otherwise uses the browser language', () => expect(setup(null, ['es-MX', 'en'])).toBe('es'));
  it('falls back to English for unsupported languages', () => expect(setup(null, ['fr-FR', 'de'])).toBe('en'));
  it('ignores an invalid saved value', () => expect(setup('xx', ['ro-RO'])).toBe('ro'));
});
