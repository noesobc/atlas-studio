import { HttpStatus, Injectable } from '@nestjs/common';
import { hashPassword, verifyPassword } from '../auth/password';
import { apiError } from '../common/api-error';
import type { Preferences, User } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { ChangePasswordDto, UpdateProfileDto } from './dto/account.dto';
import { ExchangeRatesDto, PreferencesDto } from './dto/preferences.dto';
import { passwordColumns, passwordOf, toUserDto, UserDto } from './dto/user.dto';

const CURRENCIES = ['EUR', 'USD', 'GBP', 'JPY', 'CHF', 'DKK', 'MXN', 'MDL'] as const;
type RateColumn = `rate${(typeof CURRENCIES)[number]}`;

const DEFAULT_PREFERENCES: PreferencesDto = { currentTripId: null, rates: null, sidebarCollapsed: false };

/** The signed-in user's own account: profile, password, status and preferences. */
@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  async updateProfile(user: User, dto: UpdateProfileDto): Promise<UserDto> {
    if (dto.email !== undefined && dto.email !== user.email) {
      const other = await this.prisma.user.findUnique({ where: { email: dto.email } });
      if (other) throw apiError(HttpStatus.CONFLICT, 'emailTaken', 'An account with this email already exists.');
    }
    const updated = await this.prisma.user.update({
      where: { id: user.id },
      data: { name: dto.name, email: dto.email, avatar: dto.avatar },
    });
    return toUserDto(updated);
  }

  async changePassword(user: User, dto: ChangePasswordDto): Promise<void> {
    await this.checkPassword(user, dto.currentPassword);
    await this.prisma.user.update({ where: { id: user.id }, data: passwordColumns(await hashPassword(dto.newPassword)) });
  }

  /** Pauses the account until the next sign-in; its tokens stop working. */
  async deactivate(user: User, password: string): Promise<void> {
    await this.checkPassword(user, password);
    await this.prisma.user.update({ where: { id: user.id }, data: { deactivatedAt: new Date() } });
  }

  /** Deletes the account with its preferences and trips (in cascade, with everything in them). */
  async delete(user: User, password: string): Promise<void> {
    await this.checkPassword(user, password);
    await this.prisma.user.delete({ where: { id: user.id } });
  }

  async preferences(user: User): Promise<PreferencesDto> {
    const row = await this.prisma.preferences.findUnique({ where: { userId: user.id } });
    return row ? toPreferencesDto(row) : DEFAULT_PREFERENCES;
  }

  async savePreferences(user: User, dto: PreferencesDto): Promise<PreferencesDto> {
    if (dto.currentTripId !== null) {
      const trip = await this.prisma.trip.findFirst({ where: { id: dto.currentTripId, ownerId: user.id }, select: { id: true } });
      if (!trip) throw apiError(HttpStatus.NOT_FOUND, 'tripNotFound', 'currentTripId is not one of your trips.');
    }
    const data = { currentTripId: dto.currentTripId, sidebarCollapsed: dto.sidebarCollapsed, ...rateColumns(dto.rates) };
    const row = await this.prisma.preferences.upsert({ where: { userId: user.id }, create: { userId: user.id, ...data }, update: data });
    return toPreferencesDto(row);
  }

  private async checkPassword(user: User, password: string): Promise<void> {
    if (!(await verifyPassword(password, passwordOf(user)))) throw apiError(HttpStatus.FORBIDDEN, 'wrongPassword', 'The password is not correct.');
  }
}

function rateColumns(rates: ExchangeRatesDto | null): Record<RateColumn, number | null> {
  return Object.fromEntries(CURRENCIES.map((c) => [`rate${c}`, rates ? rates[c] : null])) as Record<RateColumn, number | null>;
}

function toPreferencesDto(row: Preferences): PreferencesDto {
  const values = CURRENCIES.map((c) => row[`rate${c}`]);
  const rates = values.every((v) => v !== null)
    ? (Object.fromEntries(CURRENCIES.map((c, i) => [c, Number(values[i])])) as unknown as ExchangeRatesDto)
    : null;
  return { currentTripId: row.currentTripId, rates, sidebarCollapsed: row.sidebarCollapsed };
}
