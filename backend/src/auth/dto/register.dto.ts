import { EMAIL_PATTERN, MIN_PASSWORD_LENGTH, normalizeEmail } from '@atlas/domain';
import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { errorCode } from '../../common/validation';

/** Trims strings; leaves anything else for the type checks to reject. */
export const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
export const toEmail = ({ value }: { value: unknown }) => (typeof value === 'string' ? normalizeEmail(value) : value);

export class RegisterDto {
  @ApiProperty({ example: 'Ana López', maxLength: 100 })
  @Transform(trim)
  @IsString()
  @IsNotEmpty(errorCode('nameRequired'))
  @MaxLength(100)
  name!: string;

  @ApiProperty({ example: 'ana@example.com', description: 'Stored trimmed and in lower case.' })
  @Transform(toEmail)
  @IsString()
  @Matches(EMAIL_PATTERN, { message: 'email must be a valid email address', ...errorCode('invalidEmail') })
  @MaxLength(254)
  email!: string;

  @ApiProperty({ example: 'correct horse battery', minLength: MIN_PASSWORD_LENGTH, maxLength: 256 })
  @IsString()
  @MinLength(MIN_PASSWORD_LENGTH, errorCode('weakPassword'))
  @MaxLength(256)
  password!: string;
}
