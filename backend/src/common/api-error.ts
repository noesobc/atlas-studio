import { HttpException, HttpStatus } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

/**
 * Error codes the clients can rely on (the frontend maps them to `auth.errors.<code>`).
 * The message is for people reading logs or Swagger, not for the UI.
 */
export type ApiErrorCode =
  | 'invalidCredentials'
  | 'emailTaken'
  | 'wrongPassword'
  | 'weakPassword'
  | 'invalidEmail'
  | 'nameRequired'
  | 'notSignedIn'
  | 'tripNotFound'
  | 'validation';

export class ApiErrorDto {
  @ApiProperty({ example: 401 })
  statusCode!: number;

  @ApiProperty({ example: 'invalidCredentials', description: 'Stable error code.' })
  code!: ApiErrorCode;

  @ApiProperty({ example: 'Incorrect email or password.' })
  message!: string;

  @ApiPropertyOptional({ type: [String], description: 'Every validation problem, for 400 responses.' })
  errors?: string[];
}

export function apiError(status: HttpStatus, code: ApiErrorCode, message: string): HttpException {
  return new HttpException({ statusCode: status, code, message } satisfies ApiErrorDto, status);
}
