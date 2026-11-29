import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsString, MaxLength } from 'class-validator';
import { toEmail } from './register.dto';

export class LoginDto {
  @ApiProperty({ example: 'ana@example.com' })
  @Transform(toEmail)
  @IsString()
  @MaxLength(254)
  email!: string;

  @ApiProperty({ example: 'correct horse battery' })
  @IsString()
  @MaxLength(256)
  password!: string;
}
