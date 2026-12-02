import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { LanguageService } from '../core/i18n/language.service';
import { Language, LANGUAGE_NAMES } from '../core/i18n/locale';
import { IconComponent } from './icon.component';

/** Compact language picker for screens without the sidebar (sign-in, registration, 404). */
@Component({
  selector: 'app-language-select',
  imports: [TranslocoPipe, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host { display: inline-flex; }
    label { position: relative; display: inline-flex; align-items: center; }
    .icon { position: absolute; left: 10px; width: 15px; color: var(--teal-700); pointer-events: none; }
    select { height: 36px; padding: 0 30px 0 32px; border: 1px solid var(--line); border-radius: 9px; background-color: white; font-size: 13px; color: var(--ink); }
    @media (max-width: 767.98px) { select { height: 44px; } }
  `,
  template: `
    <label>
      <app-icon name="globe" />
      <select [attr.aria-label]="'shared.language.choose' | transloco" [value]="languages.current()" (change)="choose($any($event.target).value)">
        @for (lang of languages.languages; track lang) {
          <option [value]="lang" [attr.lang]="lang" [selected]="lang === languages.current()">{{ names[lang] }}</option>
        }
      </select>
    </label>
  `,
})
export class LanguageSelectComponent {
  protected readonly languages = inject(LanguageService);
  protected readonly names = LANGUAGE_NAMES;

  protected choose(lang: Language): void {
    void this.languages.use(lang, { remember: true });
  }
}
