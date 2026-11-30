import { BadRequestException, ValidationError, ValidationPipe } from '@nestjs/common';
import { ApiErrorCode, ApiErrorDto } from './api-error';

/** Attach to a class-validator rule so its failure is reported with that code. */
export function errorCode(code: ApiErrorCode): { context: { code: ApiErrorCode } } {
  return { context: { code } };
}

function flatten(errors: ValidationError[]): ValidationError[] {
  return errors.flatMap((e) => [e, ...flatten(e.children ?? [])]);
}

/**
 * Validates request bodies against their DTO classes; unknown fields are
 * rejected. The response carries the code of the first failed rule that has
 * one (e.g. `weakPassword`), otherwise `validation`.
 */
export function validationPipe(): ValidationPipe {
  return new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    exceptionFactory: (errors) => {
      const failed = flatten(errors);
      const messages = failed.flatMap((e) => Object.values(e.constraints ?? {}));
      const code = failed.flatMap((e) => Object.values(e.contexts ?? {}).map((c: { code?: ApiErrorCode }) => c.code)).find(Boolean) ?? 'validation';
      const body: ApiErrorDto = { statusCode: 400, code, message: messages[0] ?? 'Invalid request.', errors: messages };
      return new BadRequestException(body);
    },
  });
}
