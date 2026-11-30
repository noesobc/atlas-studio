import type { CurrencyCode } from '@atlas/domain';
import { HttpStatus, Injectable } from '@nestjs/common';
import { AuthService } from '../auth/auth.service';
import { TokenDto } from '../auth/dto/auth-response.dto';
import { hashPassword, verifyPassword } from '../auth/password';
import { apiError } from '../common/api-error';
import type { Preferences, User } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CURRENCY_CODES as CURRENCIES } from '../trips/dto/common.dto';
import { ChangePasswordDto, UpdateProfileDto } from './dto/account.dto';
import { ExchangeRatesDto, PreferencesDto } from './dto/preferences.dto';
import { passwordColumns, passwordOf, toUserDto, UserDto } from './dto/user.dto';

type RateColumn = `rate${CurrencyCode}`;

const DEFAULT_PREFERENCES: PreferencesDto = { currentTripId: null, rates: null, sidebarCollapsed: false };

/** The signed-in user's own account: profile, password, status and preferences. */
@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auth: AuthService,
  ) {}

  async updateProfile(user: User, dto: UpdateProfileDto): Promise<UserDto> {
    if (dto.email !== undefined && dto.email !== user.email) {
      const other = await this.prisma.user.findUnique({ where: { email: dto.email } });
      if (other) throw apiError(HttpStatus.CONFLICT, 'emailTaken');
    }
    const updated = await this.prisma.user.update({
      where: { id: user.id },
      data: { name: dto.name, email: dto.email, avatar: dto.avatar },
    });
    return toUserDto(updated);
  }

  /** Changes the password and ends every other session: tokens issued before now stop working, and a new one is returned. */
  async changePassword(user: User, dto: ChangePasswordDto): Promise<TokenDto> {
    await this.checkPassword(user, dto.currentPassword);
    const updated = await this.prisma.user.update({
      where: { id: user.id },
      data: { ...passwordColumns(await hashPassword(dto.newPassword)), passwordChangedAt: new Date() },
    });
    return this.auth.issueToken(updated);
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
    if (!(await verifyPassword(password, passwordOf(user)))) throw apiError(HttpStatus.FORBIDDEN, 'wrongPassword');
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
