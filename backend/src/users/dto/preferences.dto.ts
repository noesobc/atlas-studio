import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsBoolean, IsNumber, IsPositive, IsString, MaxLength, ValidateIf, ValidateNested } from 'class-validator';

const rate = () => (target: object, key: string) => {
  ApiProperty({ example: 1 })(target, key);
  IsNumber()(target, key);
  IsPositive()(target, key);
};

/** Exchange rates against EUR, one per currency the app supports (ExchangeRates). */
export class ExchangeRatesDto {
  @rate() EUR!: number;
  @rate() USD!: number;
  @rate() GBP!: number;
  @rate() JPY!: number;
  @rate() CHF!: number;
  @rate() DKK!: number;
  @rate() MXN!: number;
  @rate() MDL!: number;
}

/** What is kept per user besides the trips (AppSettings in the frontend). */
export class PreferencesDto {
  @ApiProperty({ type: String, nullable: true, description: 'Last trip opened; must be one of your trips.' })
  @ValidateIf((o: PreferencesDto) => o.currentTripId !== null)
  @IsString()
  @MaxLength(64)
  currentTripId!: string | null;

  @ApiProperty({ type: ExchangeRatesDto, nullable: true, description: 'null uses the default rates.' })
  @ValidateIf((o: PreferencesDto) => o.rates !== null)
  @ValidateNested()
  @Type(() => ExchangeRatesDto)
  rates!: ExchangeRatesDto | null;

  @ApiProperty()
  @IsBoolean()
  sidebarCollapsed!: boolean;
}
