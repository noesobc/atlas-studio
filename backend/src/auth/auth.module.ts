import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule, JwtSignOptions } from '@nestjs/jwt';
import { loadConfig } from '../config';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { JwtAuthGuard } from './jwt-auth.guard';

@Module({
  imports: [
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
  providers: [AuthService, { provide: APP_GUARD, useClass: JwtAuthGuard }],
  exports: [AuthService],
})
export class AuthModule {}
