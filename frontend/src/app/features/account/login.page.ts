import { ChangeDetectionStrategy, Component, inject, input, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { safeReturnUrl } from '../../core/auth/auth.guards';
import { AuthError, AuthErrorCode, AuthService } from '../../core/auth/auth.service';
import { t } from '../../core/i18n/locale';
import { ToastService } from '../../core/toast.service';
import { IconComponent } from '../../shared/icon.component';
import { LanguageSelectComponent } from '../../shared/language-select.component';

@Component({
  selector: 'app-login-page',
  imports: [ReactiveFormsModule, RouterLink, TranslocoPipe, IconComponent, LanguageSelectComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './auth-page.scss',
  template: `
    <section class="auth-page">
      <app-language-select class="auth-language" />
      <div class="auth-card">
        <span class="auth-brand"><span class="brand-mark"><app-icon name="compass" /></span>atlas.</span>
        <h1>{{ 'auth.login.heading' | transloco }}</h1>
        <p class="auth-subtitle">{{ 'auth.login.subtitle' | transloco }}</p>

        <form [formGroup]="form" (ngSubmit)="submit()" novalidate>
          <label class="field">
            <span>{{ 'auth.fields.email' | transloco }} <span class="req" aria-hidden="true">*</span></span>
            <input type="email" formControlName="email" name="email" autocomplete="email" required [attr.aria-invalid]="submitted() && form.controls.email.invalid" />
          </label>
          <label class="field">
            <span>{{ 'auth.fields.password' | transloco }} <span class="req" aria-hidden="true">*</span></span>
            <input type="password" formControlName="password" name="password" autocomplete="current-password" required [attr.aria-invalid]="submitted() && form.controls.password.invalid" />
          </label>
          @if (error(); as code) {
            <p class="field-error" role="alert">{{ 'auth.errors.' + code | transloco }}</p>
          }
          <button class="primary-button full" type="submit" [disabled]="busy()">{{ (busy() ? 'auth.login.signingIn' : 'auth.login.submit') | transloco }}</button>
        </form>

        <p class="auth-switch">
          {{ 'auth.login.noAccount' | transloco }}
          <a routerLink="/register" queryParamsHandling="preserve">{{ 'auth.login.createAccount' | transloco }}</a>
        </p>
      </div>
    </section>
  `,
})
export class LoginPage {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);
  /** Bound from the query string by the router. */
  readonly returnUrl = input<string>();

  protected readonly busy = signal(false);
  protected readonly submitted = signal(false);
  protected readonly error = signal<AuthErrorCode | 'required' | null>(null);

  protected readonly form = inject(FormBuilder).nonNullable.group({
    email: ['', [Validators.required, Validators.email]],
    password: ['', Validators.required],
  });

  protected async submit(): Promise<void> {
    this.submitted.set(true);
    this.error.set(null);
    if (this.form.invalid) {
      this.error.set(this.form.controls.email.hasError('email') ? 'invalidEmail' : 'required');
      return;
    }
    this.busy.set(true);
    try {
      const { email, password } = this.form.getRawValue();
      const { reactivated } = await this.auth.login(email, password);
      if (reactivated) this.toast.show(t('account.danger.reactivated'));
      await this.router.navigateByUrl(safeReturnUrl(this.returnUrl()));
    } catch (err) {
      this.error.set(err instanceof AuthError ? err.code : 'unavailable');
    } finally {
      this.busy.set(false);
    }
  }
}
