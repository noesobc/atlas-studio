import { HttpStatus, Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import { apiError } from '../common/api-error';

/**
 * Limits sign-in and registration attempts per client IP (AUTH_RATE_LIMIT per
 * AUTH_RATE_WINDOW seconds; each route counts apart). Every attempt counts,
 * successful or not. Past the limit it answers `429 tooManyAttempts` in the
 * usual error shape, with `Retry-After` in seconds.
 *
 * Counters live in memory, so they are per API process and reset on restart.
 */
@Injectable()
export class AuthThrottlerGuard extends ThrottlerGuard {
  protected override async throwThrottlingException(): Promise<void> {
    throw apiError(HttpStatus.TOO_MANY_REQUESTS, 'tooManyAttempts');
  }
}
