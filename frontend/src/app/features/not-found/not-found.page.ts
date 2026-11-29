import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { AuthService } from '../../core/auth/auth.service';
import { IconComponent } from '../../shared/icon.component';
import { LanguageSelectComponent } from '../../shared/language-select.component';

/** Shown for any unknown address, signed in or not. */
@Component({
  selector: 'app-not-found-page',
  imports: [RouterLink, TranslocoPipe, IconComponent, LanguageSelectComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host { display: block; }
    .not-found { min-height: 70vh; display: grid; place-items: center; padding: 48px 16px; position: relative; }
    .signed-out { min-height: 100vh; }
    .not-found-language { position: absolute; top: 16px; right: 16px; }
    .card { max-width: 440px; text-align: center; display: grid; gap: 14px; justify-items: center; }
    .code { font: 700 72px/1 var(--font-display); letter-spacing: -0.04em; color: var(--teal-700); }
    h1 { margin: 0; font: 600 26px var(--font-display); color: var(--ink); }
    p { margin: 0; color: var(--muted); font-size: 14px; }
    .primary-button .icon { width: 16px; }
  `,
  template: `
    <section class="not-found" [class.signed-out]="!auth.user()">
      @if (!auth.user()) {
        <app-language-select class="not-found-language" />
      }
      <div class="card">
        <span class="code" aria-hidden="true">404</span>
        <h1>{{ 'notFound.title' | transloco }}</h1>
        <p>{{ 'notFound.message' | transloco }}</p>
        @if (auth.user()) {
          <a class="primary-button" routerLink="/"><app-icon name="grid" /> {{ 'notFound.home' | transloco }}</a>
        } @else {
          <a class="primary-button" routerLink="/login"><app-icon name="arrow" /> {{ 'notFound.signIn' | transloco }}</a>
        }
      </div>
    </section>
  `,
})
export class NotFoundPage {
  protected readonly auth = inject(AuthService);
}
