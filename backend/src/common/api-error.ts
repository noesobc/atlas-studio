import { HttpException, HttpStatus } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional, ApiResponse } from '@nestjs/swagger';

/**
 * Error codes the clients can rely on (the frontend maps the account ones to
 * `auth.errors.<code>`), with the message each one is sent with by default.
 * The message is for people reading logs or Swagger, not for the UI.
 */
export const ERROR_MESSAGES = {
  invalidCredentials: 'Incorrect email or password.',
  emailTaken: 'An account with this email already exists.',
  wrongPassword: 'The password is not correct.',
  weakPassword: 'newPassword must be longer than or equal to 8 characters',
  invalidEmail: 'email must be a valid email address',
  nameRequired: 'name should not be empty',
  notSignedIn: 'Sign in to continue: the access token is missing.',
  validation: 'property unknown should not exist',
  tripNotFound: 'This trip does not exist or is not yours.',
  scenarioNotFound: 'This scenario does not exist in the trip.',
  referenceNotFound: 'A referenced plan, stay, destination, scenario, option or booking does not exist in this trip.',
  idConflict: 'This id is already used by another record.',
  bookingExists: 'This change would delete booking records; repeat it with removeBookings=true to confirm.',
  optionLocked: 'The chosen option of a booked plan or stay cannot be changed.',
  lastScenario: 'A trip needs at least one scenario.',
  tooManyAttempts: 'Too many attempts from this address. Wait a minute and try again (see Retry-After).',
  currencyInUse: 'This currency cannot be removed: some of your trips use it.',
} as const;

export type ApiErrorCode = keyof typeof ERROR_MESSAGES;

export class ApiErrorDto {
  @ApiProperty({ example: 400 })
  statusCode!: number;

  @ApiProperty({ enum: Object.keys(ERROR_MESSAGES), description: 'Stable error code.' })
  code!: ApiErrorCode;

  @ApiProperty()
  message!: string;

  @ApiPropertyOptional({ type: [String], description: 'Every validation problem, for 400 responses.' })
  errors?: string[];
}

export function apiError(status: HttpStatus, code: ApiErrorCode, message: string = ERROR_MESSAGES[code]): HttpException {
  // Validation errors always list their problems, like the ones from the validation pipe.
  const body: ApiErrorDto = { statusCode: status, code, message, ...(code === 'validation' ? { errors: [message] } : {}) };
  return new HttpException(body, status);
}

/** Documents an error response in Swagger with one example per code it can carry. */
export function ApiErrorResponse(status: HttpStatus, ...codes: ApiErrorCode[]): MethodDecorator & ClassDecorator {
  return ApiResponse({
    status,
    type: ApiErrorDto,
    description: codes.map((c) => `\`${c}\``).join(', '),
    examples: Object.fromEntries(codes.map((code) => [code, { summary: code, value: { statusCode: status, code, message: ERROR_MESSAGES[code] } }])),
  });
}
