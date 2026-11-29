import { uid } from '@atlas/domain';
import { HttpStatus, Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { apiError } from '../common/api-error';
import { loadConfig } from '../config';
import { Prisma, type User } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { passwordColumns, passwordOf, toUserDto } from '../users/dto/user.dto';
import { AuthResponseDto, TokenDto } from './dto/auth-response.dto';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import type { TokenPayload } from './jwt-auth.guard';
import { hashPassword, simulatePasswordCheck, verifyPassword } from './password';

@Injectable()
export class AuthService {
  private readonly expiresIn = loadConfig().jwtExpiresIn;

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
  ) {}

  async register(dto: RegisterDto): Promise<AuthResponseDto> {
    if (await this.prisma.user.findUnique({ where: { email: dto.email } })) throw emailTaken();
    try {
      const user = await this.prisma.user.create({
        data: { id: uid('usr'), email: dto.email, name: dto.name, createdAt: new Date(), ...passwordColumns(await hashPassword(dto.password)) },
      });
      return this.session(user, false);
    } catch (error) {
      // Two registrations with the same email at once: the unique index decides.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw emailTaken();
      throw error;
    }
  }

  /** Signing in also reactivates a deactivated account. */
  async login(dto: LoginDto): Promise<AuthResponseDto> {
    const user = await this.prisma.user.findUnique({ where: { email: dto.email } });
    // Same answer, and the same work, whether the email or the password is wrong.
    if (!user) {
      await simulatePasswordCheck(dto.password);
      throw invalidCredentials();
    }
    if (!(await verifyPassword(dto.password, passwordOf(user)))) throw invalidCredentials();

    const reactivated = !!user.deactivatedAt;
    const active = reactivated ? await this.prisma.user.update({ where: { id: user.id }, data: { deactivatedAt: null } }) : user;
    return this.session(active, reactivated);
  }

  private async session(user: User, reactivated: boolean): Promise<AuthResponseDto> {
    return { ...(await this.issueToken(user)), user: toUserDto(user), reactivated };
  }

  /** A new access token for the user. */
  async issueToken(user: User): Promise<TokenDto> {
    const accessToken = await this.jwt.signAsync({ sub: user.id } satisfies Omit<TokenPayload, 'iat'>);
    return { accessToken, tokenType: 'Bearer', expiresIn: this.expiresIn };
  }
}

const emailTaken = () => apiError(HttpStatus.CONFLICT, 'emailTaken');
const invalidCredentials = () => apiError(HttpStatus.UNAUTHORIZED, 'invalidCredentials');
