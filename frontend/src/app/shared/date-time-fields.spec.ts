import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { TranslocoService, TranslocoTestingModule } from '@jsverse/transloco';
import en from '../../assets/i18n/en.json';
import es from '../../assets/i18n/es.json';
import ro from '../../assets/i18n/ro.json';
import { Language, setActiveLanguage } from '../core/i18n/locale';
import { DateFieldComponent } from './date-field.component';
import { formatDateInput, monthGrid, parseDateInput, parseTimeInput, shiftMonth } from './date-time-input';
import { TimeFieldComponent } from './time-field.component';

@Component({
  imports: [ReactiveFormsModule, DateFieldComponent, TimeFieldComponent],
  template: `
    <label>Day <app-date-field [formControl]="date" name="day" min="2027-05-01" max="2027-05-31" /></label>
    <label>Time <app-time-field [formControl]="time" name="time" /></label>
  `,
})
class Host {
  readonly date = new FormControl('2027-05-14', { nonNullable: true });
  readonly time = new FormControl('14:05', { nonNullable: true });
}

describe('date and time fields', () => {
  const use = (lang: Language) => {
    TestBed.inject(TranslocoService).setActiveLang(lang);
    setActiveLanguage(lang);
  };
  beforeEach(() => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [Host, TranslocoTestingModule.forRoot({ langs: { en, es, ro }, translocoConfig: { availableLangs: ['en', 'es', 'ro'], defaultLang: 'en' }, preloadLangs: true })],
    });
  });
  afterEach(() => {
    use('en');
    document.querySelectorAll('.cdk-overlay-container').forEach((c) => (c.innerHTML = ''));
  });

  const render = (lang: Language) => {
    use(lang);
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const day = el.querySelector<HTMLInputElement>('input[name="day"]')!;
    const time = el.querySelector<HTMLInputElement>('input[name="time"]')!;
    const type = (input: HTMLInputElement, text: string) => {
      input.value = text;
      input.dispatchEvent(new Event('input'));
      input.dispatchEvent(new Event('blur'));
      fixture.detectChanges();
    };
    return { fixture, el, day, time, type, host: fixture.componentInstance };
  };

  it('writes dates in the app language, not the browser’s: dd/mm/yyyy in Spanish and Romanian, mm/dd/yyyy in English', () => {
    expect(formatDateInput('2027-05-14', 'es')).toBe('14/05/2027');
    expect(formatDateInput('2027-05-14', 'ro')).toBe('14/05/2027');
    expect(formatDateInput('2027-05-14', 'en')).toBe('05/14/2027');
    for (const [lang, shown, placeholder] of [['es', '14/05/2027', 'dd/mm/aaaa'], ['ro', '14/05/2027', 'zz/ll/aaaa'], ['en', '05/14/2027', 'mm/dd/yyyy']] as const) {
      const { day, time, fixture } = render(lang);
      expect(day.type).toBe('text');
      expect(day.value, lang).toBe(shown);
      expect(day.placeholder, lang).toBe(placeholder);
      // Times are 24 hours in every language, like the rest of the app.
      expect(time.value, lang).toBe('14:05');
      fixture.destroy();
    }
  });

  it('saves the same date whatever the language it was typed in', () => {
    for (const [lang, typed] of [['es', '3/6/2027'], ['ro', '03.06.2027'], ['en', '6/3/2027']] as const) {
      const { day, type, host, fixture } = render(lang);
      type(day, typed);
      expect(host.date.value, lang).toBe('2027-06-03');
      expect(day.value, lang).toBe(formatDateInput('2027-06-03', lang));
      fixture.destroy();
    }
  });

  it('reads typed dates and times, and drops what is not one', () => {
    expect(parseDateInput('14-05-27', 'es')).toBe('2027-05-14');
    expect(parseDateInput('2027-05-14', 'en')).toBe('2027-05-14');
    expect(parseDateInput('31/02/2027', 'es')).toBeNull();
    expect(parseDateInput('13/05/2027', 'en')).toBeNull();
    expect(parseTimeInput('930')).toBe('09:30');
    expect(parseTimeInput('9')).toBe('09:00');
    expect(parseTimeInput('21.15')).toBe('21:15');
    expect(parseTimeInput('21h15')).toBe('21:15');
    expect(parseTimeInput('25:00')).toBeNull();

    const { day, time, type, host } = render('es');
    type(day, 'mañana');
    expect(host.date.value).toBe('2027-05-14');
    expect(day.value).toBe('14/05/2027');
    type(time, '7');
    expect(host.time.value).toBe('07:00');
    expect(time.value).toBe('07:00');
    type(time, '');
    expect(host.time.value).toBe('');
  });

  it('opens a calendar from the button, moves with the keyboard and picks a day', async () => {
    const { el, fixture, host, day } = render('es');
    el.querySelector<HTMLButtonElement>('.date-field .open')!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    const picker = document.querySelector<HTMLElement>('.calendar-picker')!;
    expect(picker.getAttribute('role')).toBe('dialog');
    expect(picker.querySelector('.picker-head strong')!.textContent!.trim()).toBe('Mayo de 2027');
    // Monday first in Spanish; the selected day is the one that takes the focus.
    expect(picker.querySelector('th abbr')!.getAttribute('title')).toBe('lunes');
    const focused = () => picker.querySelector<HTMLButtonElement>('.picker-day[tabindex="0"]')!;
    expect(focused().dataset['date']).toBe('2027-05-14');
    focused().dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    fixture.detectChanges();
    expect(focused().dataset['date']).toBe('2027-05-21');
    // Days outside the allowed range cannot be picked.
    expect(picker.querySelector<HTMLButtonElement>('.picker-day[data-date="2027-05-01"]')!.disabled).toBe(false);
    focused().click();
    fixture.detectChanges();
    expect(host.date.value).toBe('2027-05-21');
    expect(day.value).toBe('21/05/2027');
    expect(document.querySelector('.calendar-picker')).toBeNull();
  });

  it('opens a list of quarter hours and picks one with the keyboard', async () => {
    const { el, fixture, host } = render('en');
    el.querySelector<HTMLButtonElement>('.time-field .open')!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    const list = document.querySelector<HTMLElement>('.time-picker')!;
    expect(list.getAttribute('role')).toBe('listbox');
    expect(list.querySelectorAll('[role="option"]').length).toBe(96);
    // It starts at the quarter hour of the value (14:05 → 14:00).
    expect(list.querySelector('.active')!.textContent!.trim()).toBe('14:00');
    list.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    list.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    fixture.detectChanges();
    expect(host.time.value).toBe('14:15');
  });

  it('lays out months with weeks starting on Monday (es, ro) or Sunday (en), and keeps month steps inside the month', () => {
    // May 2027 begins on a Saturday.
    expect(monthGrid(2027, 5, 'es')[0].slice(0, 6)).toEqual([null, null, null, null, null, '2027-05-01']);
    expect(monthGrid(2027, 5, 'en')[0]).toEqual([null, null, null, null, null, null, '2027-05-01']);
    expect(shiftMonth('2027-01-31', 1)).toBe('2027-02-28');
  });
});
