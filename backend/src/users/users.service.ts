import { isBuiltInCurrency, type CurrencyCode, type ExchangeRates } from '@atlas/domain';
import { HttpStatus, Injectable } from '@nestjs/common';
import { AuthService } from '../auth/auth.service';
import { TokenDto } from '../auth/dto/auth-response.dto';
import { hashPassword, verifyPassword } from '../auth/password';
import { apiError } from '../common/api-error';
import type { ExchangeRate, Preferences, User } from '../generated/prisma/client';
import type { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { ChangePasswordDto, UpdateProfileDto } from './dto/account.dto';
import { PreferencesDto } from './dto/preferences.dto';
import { passwordColumns, passwordOf, toUserDto, UserDto } from './dto/user.dto';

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
    const [row, rates] = await Promise.all([
      this.prisma.preferences.findUnique({ where: { userId: user.id } }),
      this.prisma.exchangeRate.findMany({ where: { userId: user.id }, orderBy: { code: 'asc' } }),
    ]);
    return toPreferencesDto(row, rates);
  }

  /**
   * Saves the preferences and replaces the exchange rates, in one transaction.
   * A currency the user added and leaves out is removed, which is refused while
   * anything of theirs is priced in it; built-in ones fall back to their defaults.
   */
  async savePreferences(user: User, dto: PreferencesDto): Promise<PreferencesDto> {
    if (dto.currentTripId !== null) {
      const trip = await this.prisma.trip.findFirst({ where: { id: dto.currentTripId, ownerId: user.id }, select: { id: true } });
      if (!trip) throw apiError(HttpStatus.NOT_FOUND, 'tripNotFound', 'currentTripId is not one of your trips.');
    }
    const data = { currentTripId: dto.currentTripId, sidebarCollapsed: dto.sidebarCollapsed };
    const next = Object.entries(dto.rates ?? {});
    const [row, rates] = await this.prisma.$transaction(async (tx) => {
      const current = await tx.exchangeRate.findMany({ where: { userId: user.id }, select: { code: true } });
      const removed = current.map((r) => r.code).filter((code) => !isBuiltInCurrency(code) && !(dto.rates && code in dto.rates));
      const inUse = await currenciesInUse(tx, user.id, removed);
      if (inUse.length) {
        throw apiError(HttpStatus.CONFLICT, 'currencyInUse', `${inUse.join(', ')} cannot be removed: some of your trips use it.`);
      }
      const prefs = await tx.preferences.upsert({ where: { userId: user.id }, create: { userId: user.id, ...data }, update: data });
      await tx.exchangeRate.deleteMany({ where: { userId: user.id } });
      if (next.length) await tx.exchangeRate.createMany({ data: next.map(([code, rate]) => ({ userId: user.id, code, rate })) });
      return [prefs, await tx.exchangeRate.findMany({ where: { userId: user.id }, orderBy: { code: 'asc' } })] as const;
    });
    return toPreferencesDto(row, rates);
  }

  private async checkPassword(user: User, password: string): Promise<void> {
    if (!(await verifyPassword(password, passwordOf(user)))) throw apiError(HttpStatus.FORBIDDEN, 'wrongPassword');
  }
}

/** Which of `codes` price anything of the user: a trip, plan, stay or rental (as saved or as entered), option, booking or payment. */
async function currenciesInUse(tx: Prisma.TransactionClient, userId: string, codes: CurrencyCode[]): Promise<CurrencyCode[]> {
  if (!codes.length) return [];
  const mine = { trip: { ownerId: userId } };
  const queries: (() => Promise<string[]>)[] = [
    () => tx.trip.findMany({ where: { ownerId: userId, currency: { in: codes } }, select: { currency: true } }).then((r) => r.map((x) => x.currency)),
    () => tx.itineraryItem.findMany({ where: { scenario: mine, costCurrency: { in: codes } }, select: { costCurrency: true } }).then((r) => r.map((x) => x.costCurrency)),
    () => tx.stay.findMany({ where: { scenario: mine, nightlyRateCurrency: { in: codes } }, select: { nightlyRateCurrency: true } }).then((r) => r.map((x) => x.nightlyRateCurrency)),
    // Prices entered in another currency (kept to convert them again) keep that currency in use too.
    () => tx.itineraryItem.findMany({ where: { scenario: mine, costOriginalCurrency: { in: codes } }, select: { costOriginalCurrency: true } }).then((r) => r.map((x) => x.costOriginalCurrency!)),
    () => tx.stay.findMany({ where: { scenario: mine, nightlyRateOriginalCurrency: { in: codes } }, select: { nightlyRateOriginalCurrency: true } }).then((r) => r.map((x) => x.nightlyRateOriginalCurrency!)),
    () => tx.rental.findMany({ where: { scenario: mine, priceCurrency: { in: codes } }, select: { priceCurrency: true } }).then((r) => r.map((x) => x.priceCurrency)),
    () => tx.rental.findMany({ where: { scenario: mine, priceOriginalCurrency: { in: codes } }, select: { priceOriginalCurrency: true } }).then((r) => r.map((x) => x.priceOriginalCurrency!)),
    () => tx.alternative.findMany({ where: { group: { scenario: mine }, priceCurrency: { in: codes } }, select: { priceCurrency: true } }).then((r) => r.map((x) => x.priceCurrency)),
    () => tx.reservation.findMany({ where: { ...mine, currency: { in: codes } }, select: { currency: true } }).then((r) => r.map((x) => x.currency)),
    () => tx.payment.findMany({ where: { ...mine, currency: { in: codes } }, select: { currency: true } }).then((r) => r.map((x) => x.currency)),
  ];
  // One after another: a transaction is a single connection, which runs one query at a time.
  const used = new Set<string>();
  for (const query of queries) (await query()).forEach((code) => used.add(code));
  return codes.filter((code) => used.has(code));
}

/** No saved rates means "use the defaults": `rates: null`. */
function toPreferencesDto(row: Preferences | null, rates: ExchangeRate[]): PreferencesDto {
  return {
    currentTripId: row?.currentTripId ?? DEFAULT_PREFERENCES.currentTripId,
    rates: rates.length ? (Object.fromEntries(rates.map((r) => [r.code, Number(r.rate)])) as ExchangeRates) : null,
    sidebarCollapsed: row?.sidebarCollapsed ?? DEFAULT_PREFERENCES.sidebarCollapsed,
  };
}
