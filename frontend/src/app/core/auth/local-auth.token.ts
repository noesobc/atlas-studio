import { InjectionToken } from '@angular/core';
import type { DemoAccounts } from '../demo';
import type { AuthService } from './auth.service';

/** Accounts kept in this browser (LocalAuthService): development builds only, for the demo account. */
export const LOCAL_AUTH = new InjectionToken<AuthService & DemoAccounts>('LOCAL_AUTH');
