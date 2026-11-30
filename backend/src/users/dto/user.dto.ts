import type { PasswordHash } from '@atlas/domain';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type { User } from '../../generated/prisma/client';

/** A user as the clients see it: never the password or the account status. */
export class UserDto {
  @ApiProperty({ example: 'usr_mfz3k9a1b2c3d4e5' })
  id!: string;

  @ApiProperty({ example: 'ana@example.com' })
  email!: string;

  @ApiProperty({ example: 'Ana López' })
  name!: string;

  @ApiPropertyOptional({ description: 'Avatar photo as a data URL.' })
  avatar?: string;

  @ApiProperty({ example: '2026-11-29T12:00:00.000Z' })
  createdAt!: string;
}

export function toUserDto(user: User): UserDto {
  return { id: user.id, email: user.email, name: user.name, ...(user.avatar ? { avatar: user.avatar } : {}), createdAt: user.createdAt.toISOString() };
}

export function passwordOf(user: User): PasswordHash {
  return { algorithm: user.passwordAlgorithm as PasswordHash['algorithm'], iterations: user.passwordIterations, salt: user.passwordSalt, hash: user.passwordHash };
}

/** The User columns that store a password hash. */
export function passwordColumns(hash: PasswordHash) {
  return { passwordAlgorithm: hash.algorithm, passwordIterations: hash.iterations, passwordSalt: hash.salt, passwordHash: hash.hash };
}
