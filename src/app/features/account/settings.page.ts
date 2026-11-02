import { NgComponentOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { DEV_TOOLS } from '../../core/dev-tools';
import { LanguageService } from '../../core/i18n/language.service';
import { Language, LANGUAGE_NAMES } from '../../core/i18n/locale';
import { IconComponent } from '../../shared/icon.component';
import { AtlasStore } from '../../state/atlas.store';
import { AccountActions } from './account-actions.service';
import { AccountProfileComponent } from './account-profile.component';

/**
 * Settings, opened from the ⋯ menu next to the profile: profile and password
 * on the left; language, session and account options on the right
 * (one column on narrow screens).
 */
@Component({
  selector: 'app-settings-page',
  imports: [TranslocoPipe, IconComponent, AccountProfileComponent, NgComponentOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './account-page.scss',
  template: `
    <section class="page account-page">
      <div class="page-head">
        <div>
          <span class="eyebrow">{{ 'account.eyebrow' | transloco }}</span>
          <h1 class="page-title">{{ 'account.settings.title' | transloco }}</h1>
          <p class="page-subtitle">{{ 'account.settings.subtitle' | transloco }}</p>
        </div>
      </div>

      <div class="settings-grid">
        <app-account-profile />

        <div class="account-column">
          <article class="account-card">
            <h2 id="language-title">{{ 'account.settings.language' | transloco }}</h2>
            <p>{{ 'account.settings.languageHint' | transloco }}</p>
            <fieldset aria-labelledby="language-title">
              @for (lang of languages.languages; track lang) {
                <label class="option-row" [attr.lang]="lang">
                  <input type="radio" name="language" [value]="lang" [checked]="lang === languages.current()" (change)="choose(lang)" />
                  <span>{{ names[lang] }}</span>
                  <span class="code" aria-hidden="true">{{ lang.toUpperCase() }}</span>
                </label>
              }
            </fieldset>
          </article>

          <article class="account-card">
            <h2>{{ 'account.settings.session' | transloco }}</h2>
            <div class="link-list">
              @if (store.isDemoUser()) {
                <button type="button" class="link-row" (click)="account.resetDemo()"><app-icon name="refresh" /> {{ 'shared.shell.resetDemo' | transloco }}</button>
              }
              <button type="button" class="link-row" (click)="account.logout()"><app-icon name="logout" /> {{ 'account.logout' | transloco }}</button>
            </div>
          </article>

          <article class="account-card danger-zone">
            <h2>{{ 'account.danger.title' | transloco }}</h2>
            <div class="danger-row">
              <div>
                <strong>{{ 'account.danger.deactivate.title' | transloco }}</strong>
                <span>{{ 'account.danger.deactivate.summary' | transloco }}</span>
              </div>
              <button type="button" class="secondary-button" (click)="account.deactivate()">{{ 'account.danger.deactivate.action' | transloco }}</button>
            </div>
            <div class="danger-row">
              <div>
                <strong>{{ 'account.danger.delete.title' | transloco }}</strong>
                <span>{{ 'account.danger.delete.summary' | transloco }}</span>
              </div>
              <button type="button" class="danger-button" (click)="account.deleteAccount()">{{ 'account.danger.delete.action' | transloco }}</button>
            </div>
          </article>
        </div>
      </div>

      <!-- Development builds only: simulated network delay and failures. -->
      @if (devPanel) {
        <div class="dev-row">
          <ng-container *ngComponentOutlet="devPanel; inputs: { reload: reload }" />
        </div>
      }
    </section>
  `,
})
export class SettingsPage {
  protected readonly languages = inject(LanguageService);
  protected readonly account = inject(AccountActions);
  protected readonly store = inject(AtlasStore);
  protected readonly names = LANGUAGE_NAMES;
  protected readonly devPanel = inject(DEV_TOOLS)?.panel ?? null;
  protected readonly reload = () => void this.store.reload();

  protected choose(lang: Language): void {
    void this.languages.use(lang, { remember: true });
  }
}
