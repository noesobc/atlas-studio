import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule, JwtSignOptions } from '@nestjs/jwt';
import { ThrottlerModule } from '@nestjs/throttler';
import { loadConfig } from '../config';
import { AuthThrottlerGuard } from './auth-throttler.guard';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { JwtAuthGuard } from './jwt-auth.guard';

@Module({
  imports: [
    // Only applied where AuthThrottlerGuard is used (sign-in and registration), not globally.
    ThrottlerModule.forRootAsync({
      useFactory: () => {
        const { authRateLimit, authRateWindowSeconds } = loadConfig();
        return { throttlers: [{ limit: authRateLimit, ttl: authRateWindowSeconds * 1000 }] };
      },
    }),
    JwtModule.registerAsync({
      global: true,
      useFactory: () => {
        const { jwtSecret, jwtExpiresIn } = loadConfig();
        // A bare number is seconds; otherwise a duration such as "7d".
        const expiresIn = (/^\d+$/.test(jwtExpiresIn) ? Number(jwtExpiresIn) : jwtExpiresIn) as JwtSignOptions['expiresIn'];
        return { secret: jwtSecret, signOptions: { expiresIn, algorithm: 'HS256' }, verifyOptions: { algorithms: ['HS256'] } };
      },
    }),
  ],
  controllers: [AuthController],
  providers: [AuthService, AuthThrottlerGuard, { provide: APP_GUARD, useClass: JwtAuthGuard }],
  exports: [AuthService],
})
export class AuthModule {}
