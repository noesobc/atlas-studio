import { ChangeDetectionStrategy, Component, inject, input, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { safeReturnUrl } from '../../core/auth/auth.guards';
import { AuthError, AuthErrorCode, AuthService, MIN_PASSWORD_LENGTH } from '../../core/auth/auth.service';
import { IconComponent } from '../../shared/icon.component';
import { LanguageSelectComponent } from '../../shared/language-select.component';

@Component({
  selector: 'app-register-page',
  imports: [ReactiveFormsModule, RouterLink, TranslocoPipe, IconComponent, LanguageSelectComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './auth-page.scss',
  template: `
    <section class="auth-page">
      <app-language-select class="auth-language" />
      <div class="auth-card">
        <span class="auth-brand"><span class="brand-mark"><app-icon name="compass" /></span>atlas.</span>
        <h1>{{ 'auth.register.heading' | transloco }}</h1>
        <p class="auth-subtitle">{{ 'auth.register.subtitle' | transloco }}</p>

        <form [formGroup]="form" (ngSubmit)="submit()" novalidate>
          <label class="field">
            <span>{{ 'auth.fields.name' | transloco }} <span class="req" aria-hidden="true">*</span></span>
            <input formControlName="name" name="name" autocomplete="name" required [attr.aria-invalid]="submitted() && form.controls.name.invalid" />
          </label>
          <label class="field">
            <span>{{ 'auth.fields.email' | transloco }} <span class="req" aria-hidden="true">*</span></span>
            <input type="email" formControlName="email" name="email" autocomplete="email" required [attr.aria-invalid]="submitted() && form.controls.email.invalid" />
          </label>
          <label class="field">
            <span>{{ 'auth.fields.password' | transloco }} <span class="req" aria-hidden="true">*</span></span>
            <input type="password" formControlName="password" name="password" autocomplete="new-password" required [attr.minlength]="minLength" aria-describedby="password-hint" [attr.aria-invalid]="submitted() && form.controls.password.invalid" />
            <span class="field-hint" id="password-hint">{{ 'auth.fields.passwordHint' | transloco: { min: minLength } }}</span>
          </label>
          <label class="field">
            <span>{{ 'auth.fields.confirmPassword' | transloco }} <span class="req" aria-hidden="true">*</span></span>
            <input type="password" formControlName="confirm" name="confirm" autocomplete="new-password" required [attr.aria-invalid]="submitted() && mismatch()" />
          </label>
          @if (error(); as code) {
            <p class="field-error" role="alert">{{ 'auth.errors.' + code | transloco: { min: minLength } }}</p>
          }
          <button class="primary-button full" type="submit" [disabled]="busy()">{{ (busy() ? 'auth.register.creating' : 'auth.register.submit') | transloco }}</button>
        </form>

        <p class="auth-switch">
          {{ 'auth.register.haveAccount' | transloco }}
          <a routerLink="/login" queryParamsHandling="preserve">{{ 'auth.register.signIn' | transloco }}</a>
        </p>
      </div>
    </section>
  `,
})
export class RegisterPage {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  readonly returnUrl = input<string>();
  protected readonly minLength = MIN_PASSWORD_LENGTH;

  protected readonly busy = signal(false);
  protected readonly submitted = signal(false);
  protected readonly error = signal<AuthErrorCode | 'required' | 'passwordsDiffer' | null>(null);

  protected readonly form = inject(FormBuilder).nonNullable.group({
    name: ['', Validators.required],
    email: ['', [Validators.required, Validators.email]],
    password: ['', [Validators.required, Validators.minLength(MIN_PASSWORD_LENGTH)]],
    confirm: ['', Validators.required],
  });

  protected mismatch(): boolean {
    const { password, confirm } = this.form.getRawValue();
    return !!confirm && password !== confirm;
  }

  protected async submit(): Promise<void> {
    this.submitted.set(true);
    this.error.set(null);
    const c = this.form.controls;
    if (c.name.invalid || c.email.hasError('required') || c.password.hasError('required') || c.confirm.invalid) return this.error.set('required');
    if (c.email.invalid) return this.error.set('invalidEmail');
    if (c.password.invalid) return this.error.set('weakPassword');
    if (this.mismatch()) return this.error.set('passwordsDiffer');
    this.busy.set(true);
    try {
      const { name, email, password } = this.form.getRawValue();
      await this.auth.register({ name, email, password });
      await this.router.navigateByUrl(safeReturnUrl(this.returnUrl()));
    } catch (err) {
      this.error.set(err instanceof AuthError ? err.code : 'unavailable');
    } finally {
      this.busy.set(false);
    }
  }
}
