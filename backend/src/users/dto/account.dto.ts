import { EMAIL_PATTERN, MIN_PASSWORD_LENGTH } from '@atlas/domain';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsNotEmpty, IsOptional, IsString, Matches, MaxLength, MinLength, ValidateIf } from 'class-validator';
import { toEmail, trim } from '../../auth/dto/register.dto';
import { errorCode } from '../../common/validation';

/** Avatar photos are data URLs of an image, already resized in the browser. */
const IMAGE_DATA_URL = /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/;

export class UpdateProfileDto {
  @ApiPropertyOptional({ example: 'Ana López', maxLength: 100 })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @IsNotEmpty(errorCode('nameRequired'))
  @MaxLength(100)
  name?: string;

  @ApiPropertyOptional({ example: 'ana@example.com' })
  @IsOptional()
  @Transform(toEmail)
  @IsString()
  @Matches(EMAIL_PATTERN, { message: 'email must be a valid email address', ...errorCode('invalidEmail') })
  @MaxLength(254)
  email?: string;

  @ApiPropertyOptional({ type: String, nullable: true, description: 'Image data URL; null removes the photo.' })
  @ValidateIf((o: UpdateProfileDto) => o.avatar !== undefined && o.avatar !== null)
  @IsString()
  @Matches(IMAGE_DATA_URL, { message: 'avatar must be an image data URL' })
  @MaxLength(4_000_000)
  avatar?: string | null;
}

export class ChangePasswordDto {
  @ApiProperty()
  @IsString()
  @MaxLength(256)
  currentPassword!: string;

  @ApiProperty({ minLength: MIN_PASSWORD_LENGTH, maxLength: 256 })
  @IsString()
  @MinLength(MIN_PASSWORD_LENGTH, errorCode('weakPassword'))
  @MaxLength(256)
  newPassword!: string;
}

/** Deactivating or deleting the account asks for the password again. */
export class PasswordConfirmationDto {
  @ApiProperty()
  @IsString()
  @MaxLength(256)
  password!: string;
}
