import { CanActivate, ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { apiError } from '../common/api-error';
import { PrismaService } from '../prisma/prisma.service';
import type { AuthenticatedRequest } from './current-user.decorator';
import { IS_PUBLIC } from './public.decorator';

export interface TokenPayload {
  /** User id. */
  sub: string;
  /** Issued at (seconds since the epoch), added by jsonwebtoken. */
  iat: number;
}

/**
 * Global guard: every route needs `Authorization: Bearer <token>` unless it is
 * marked @Public(). The token must be valid, its account must still exist and
 * be active (deleting or deactivating an account ends its sessions), and it
 * must be newer than the last password change.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [context.getHandler(), context.getClass()])) return true;

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const [scheme, token] = (request.headers.authorization ?? '').split(' ');
    if (scheme !== 'Bearer' || !token) throw apiError(HttpStatus.UNAUTHORIZED, 'notSignedIn');

    let payload: TokenPayload;
    try {
      payload = await this.jwt.verifyAsync<TokenPayload>(token);
    } catch {
      throw apiError(HttpStatus.UNAUTHORIZED, 'notSignedIn', 'The access token is invalid or has expired.');
    }

    const user = await this.prisma.user.findUnique({ where: { id: payload.sub } });
    if (!user || user.deactivatedAt) throw apiError(HttpStatus.UNAUTHORIZED, 'notSignedIn', 'The account no longer exists or is deactivated.');
    // iat has whole seconds, so a token from the same second as the change is still accepted.
    if (user.passwordChangedAt && payload.iat < Math.floor(user.passwordChangedAt.getTime() / 1000)) {
      throw apiError(HttpStatus.UNAUTHORIZED, 'notSignedIn', 'The password changed after this access token was issued.');
    }
    request.user = user;
    return true;
  }
}
