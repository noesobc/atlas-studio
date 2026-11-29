import { ApiProperty } from '@nestjs/swagger';
import { UserDto } from '../../users/dto/user.dto';

export class AuthResponseDto {
  @ApiProperty({ description: 'JWT to send as `Authorization: Bearer <token>`.' })
  accessToken!: string;

  @ApiProperty({ example: 'Bearer' })
  tokenType!: 'Bearer';

  @ApiProperty({ example: '7d', description: 'Token lifetime (JWT_EXPIRES_IN).' })
  expiresIn!: string;

  @ApiProperty({ type: UserDto })
  user!: UserDto;

  @ApiProperty({ description: 'True when signing in reactivated a deactivated account.' })
  reactivated!: boolean;
}
