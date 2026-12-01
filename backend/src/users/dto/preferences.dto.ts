import { isCurrencyCode, type ExchangeRates } from '@atlas/domain';
import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean, IsString, MaxLength, ValidateBy, ValidateIf } from 'class-validator';

/** More currencies than anyone plans a trip with; keeps the request bounded. */
export const MAX_RATES = 100;
/** Rates fit numeric(18, 6). */
const MAX_RATE = 999_999_999_999;

/**
 * Exchange rates against EUR, keyed by ISO 4217 code: any code, so users can
 * add currencies besides the built-in ones. Each rate is units of that
 * currency per 1 EUR, greater than 0.
 */
export function isExchangeRates(value: unknown): value is ExchangeRates {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const entries = Object.entries(value);
  return (
    entries.length <= MAX_RATES &&
    entries.every(([code, rate]) => isCurrencyCode(code) && typeof rate === 'number' && Number.isFinite(rate) && rate > 0 && rate <= MAX_RATE)
  );
}

const IsExchangeRates = () =>
  ValidateBy({
    name: 'isExchangeRates',
    validator: {
      validate: (value) => isExchangeRates(value),
      defaultMessage: () => `$property must map ISO 4217 codes to rates greater than 0 (at most ${MAX_RATES} currencies)`,
    },
  });

/** What is kept per user besides the trips (AppSettings in the frontend). */
export class PreferencesDto {
  @ApiProperty({ type: String, nullable: true, description: 'Last trip opened; must be one of your trips.' })
  @ValidateIf((o: PreferencesDto) => o.currentTripId !== null)
  @IsString()
  @MaxLength(64)
  currentTripId!: string | null;

  @ApiProperty({
    type: 'object',
    additionalProperties: { type: 'number' },
    nullable: true,
    example: { EUR: 1, USD: 1.08, RON: 4.97 },
    description:
      'Units of each currency per 1 EUR, keyed by ISO 4217 code. null uses the default rates. A built-in currency left out uses its default; ' +
      'a currency you added and left out is removed, which is refused (409 currencyInUse) while a trip, plan, stay, option, booking or payment uses it.',
  })
  @ValidateIf((o: PreferencesDto) => o.rates !== null)
  @IsExchangeRates()
  rates!: ExchangeRates | null;

  @ApiProperty()
  @IsBoolean()
  sidebarCollapsed!: boolean;
}
