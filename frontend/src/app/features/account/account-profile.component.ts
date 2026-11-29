import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoPipe } from '@jsverse/transloco';
import { AuthError, AuthErrorCode, AuthService, MIN_PASSWORD_LENGTH } from '../../core/auth/auth.service';
import { compressCoverImage, CoverImageError, ImageError } from '../../core/image';
import { t } from '../../core/i18n/locale';
import { ToastService } from '../../core/toast.service';
import { IconComponent } from '../../shared/icon.component';
import { initials } from '../../shared/ui-helpers';

/** Avatars are resized like cover photos, to a smaller size. */
const AVATAR_MAX_SIZE = 400;

/** Name, avatar, email and password of the signed-in user (shown on the settings page). */
@Component({
  selector: 'app-account-profile',
  imports: [ReactiveFormsModule, TranslocoPipe, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './account-page.scss',
  host: { class: 'account-column' },
  template: `
      <form class="account-card" [formGroup]="profile" (ngSubmit)="saveProfile()" novalidate aria-labelledby="profile-title">
        <h2 id="profile-title">{{ 'account.profile.details' | transloco }}</h2>

        <div class="avatar-row" role="group" aria-labelledby="avatar-label" aria-describedby="avatar-hint">
          <span class="avatar-large">
            @if (avatar(); as src) {
              <img [src]="src" [alt]="'account.profile.avatarAlt' | transloco" />
            } @else {
              <span aria-hidden="true">{{ initialsOf(profile.controls.name.value) }}</span>
            }
          </span>
          <div class="avatar-tools">
            <span id="avatar-label" class="sr-only">{{ 'account.profile.avatar' | transloco }}</span>
            <div class="avatar-actions">
              <label class="secondary-button file-button" [class.busy]="processing()">
                <input type="file" class="sr-only" name="avatar" accept="image/*" aria-describedby="avatar-hint" [disabled]="processing()" (change)="pickAvatar($event)" />
                <app-icon [name]="avatar() ? 'refresh' : 'plus'" />
                {{ (processing() ? 'trips.form.photo.processing' : avatar() ? 'account.profile.changePhoto' : 'account.profile.addPhoto') | transloco }}
              </label>
              @if (avatar()) {
                <button type="button" class="secondary-button" (click)="removeAvatar()"><app-icon name="trash" /> {{ 'trips.form.photo.remove' | transloco }}</button>
              }
            </div>
            <span class="field-hint" id="avatar-hint">{{ 'trips.form.photo.hint' | transloco }}</span>
            @if (photoError(); as err) {
              <span class="field-error" role="alert">{{ 'trips.form.photo.error.' + err | transloco }}</span>
            }
          </div>
        </div>

        <div class="form-grid">
          <label class="field">
            <span>{{ 'auth.fields.name' | transloco }} <span class="req" aria-hidden="true">*</span></span>
            <input formControlName="name" name="name" autocomplete="name" required />
          </label>
          <label class="field">
            <span>{{ 'auth.fields.email' | transloco }} <span class="req" aria-hidden="true">*</span></span>
            <input type="email" formControlName="email" name="email" autocomplete="email" required />
          </label>
        </div>
        @if (profileError(); as code) {
          <p class="field-error" role="alert">{{ 'auth.errors.' + code | transloco }}</p>
        }
        <div class="form-actions">
          <button type="submit" class="primary-button" [disabled]="savingProfile()">{{ 'shared.actions.saveChanges' | transloco }}</button>
        </div>
      </form>

      <form class="account-card" [formGroup]="password" (ngSubmit)="savePassword()" novalidate aria-labelledby="password-title">
        <h2 id="password-title">{{ 'account.profile.password' | transloco }}</h2>
        <label class="field">
          <span>{{ 'account.profile.currentPassword' | transloco }} <span class="req" aria-hidden="true">*</span></span>
          <input type="password" formControlName="current" name="current-password" autocomplete="current-password" required />
        </label>
        <div class="form-grid">
          <label class="field">
            <span>{{ 'account.profile.newPassword' | transloco }} <span class="req" aria-hidden="true">*</span></span>
            <input type="password" formControlName="next" name="new-password" autocomplete="new-password" required [attr.minlength]="minLength" aria-describedby="new-password-hint" />
            <span class="field-hint" id="new-password-hint">{{ 'auth.fields.passwordHint' | transloco: { min: minLength } }}</span>
          </label>
          <label class="field">
            <span>{{ 'auth.fields.confirmPassword' | transloco }} <span class="req" aria-hidden="true">*</span></span>
            <input type="password" formControlName="confirm" name="confirm-password" autocomplete="new-password" required />
          </label>
        </div>
        @if (passwordError(); as code) {
          <p class="field-error" role="alert">{{ 'auth.errors.' + code | transloco: { min: minLength } }}</p>
        }
        <div class="form-actions">
          <button type="submit" class="primary-button" [disabled]="savingPassword()">{{ 'account.profile.changePassword' | transloco }}</button>
        </div>
      </form>
  `,
})
export class AccountProfileComponent {
  private readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);
  private readonly fb = inject(FormBuilder);
  protected readonly minLength = MIN_PASSWORD_LENGTH;
  protected readonly initialsOf = initials;

  // May be null for an instant while signing out (the page is still on screen).
  private readonly user = this.auth.user();
  protected readonly avatar = signal<string | null>(this.user?.avatar ?? null);
  protected readonly processing = signal(false);
  protected readonly photoError = signal<ImageError | null>(null);
  protected readonly savingProfile = signal(false);
  protected readonly profileError = signal<AuthErrorCode | 'required' | null>(null);
  protected readonly savingPassword = signal(false);
  protected readonly passwordError = signal<AuthErrorCode | 'required' | 'passwordsDiffer' | null>(null);

  protected readonly profile = this.fb.nonNullable.group({
    name: [this.user?.name ?? '', Validators.required],
    email: [this.user?.email ?? '', [Validators.required, Validators.email]],
  });

  protected readonly password = this.fb.nonNullable.group({
    current: ['', Validators.required],
    next: ['', [Validators.required, Validators.minLength(MIN_PASSWORD_LENGTH)]],
    confirm: ['', Validators.required],
  });

  protected async pickAvatar(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    this.photoError.set(null);
    this.processing.set(true);
    try {
      this.avatar.set(await compressCoverImage(file, AVATAR_MAX_SIZE));
    } catch (err) {
      this.photoError.set(err instanceof CoverImageError ? err.reason : 'read');
    } finally {
      this.processing.set(false);
    }
  }

  protected removeAvatar(): void {
    this.avatar.set(null);
    this.photoError.set(null);
  }

  protected async saveProfile(): Promise<void> {
    this.profileError.set(null);
    const c = this.profile.controls;
    if (c.name.invalid || c.email.hasError('required')) return this.profileError.set('required');
    if (c.email.invalid) return this.profileError.set('invalidEmail');
    this.savingProfile.set(true);
    try {
      const { name, email } = this.profile.getRawValue();
      await this.auth.updateProfile({ name, email, avatar: this.avatar() });
      this.profile.markAsPristine();
      this.toast.show(t('account.profile.saved'));
    } catch (err) {
      this.profileError.set(err instanceof AuthError ? err.code : 'unavailable');
    } finally {
      this.savingProfile.set(false);
    }
  }

  protected async savePassword(): Promise<void> {
    this.passwordError.set(null);
    const c = this.password.controls;
    if (c.current.invalid || c.next.hasError('required') || c.confirm.invalid) return this.passwordError.set('required');
    if (c.next.invalid) return this.passwordError.set('weakPassword');
    const { current, next, confirm } = this.password.getRawValue();
    if (next !== confirm) return this.passwordError.set('passwordsDiffer');
    this.savingPassword.set(true);
    try {
      await this.auth.changePassword(current, next);
      this.password.reset();
      this.toast.show(t('account.profile.passwordChanged'));
    } catch (err) {
      this.passwordError.set(err instanceof AuthError ? err.code : 'unavailable');
    } finally {
      this.savingPassword.set(false);
    }
  }
}
