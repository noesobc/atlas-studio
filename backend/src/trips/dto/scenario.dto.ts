import { ALTERNATIVE_KINDS, type AlternativeKind, STAY_PRICE_MODES, type StayPriceMode } from '@atlas/domain';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsInt, IsNotEmpty, IsNumber, IsOptional, IsString, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import {
  DateField,
  GeoPointDto,
  IdField,
  MoneyDto,
  OriginalPriceDto,
  OptionalFlagField,
  OptionalIdField,
  OptionalTextField,
  OptionalTimeField,
  TextField,
  TimestampField,
} from './common.dto';
import { PlanDto } from './plan.dto';

/** A stop on the route; the array order is the route order. */
export class DestinationDto extends GeoPointDto {
  @IdField()
  id!: string;

  @TextField(200, 'Lisbon')
  name!: string;

  @OptionalTextField(100, 'Portugal')
  country?: string;

  @OptionalTextField(2000)
  notes?: string;

  @OptionalFlagField('Visited for the day without sleeping there.')
  dayTrip?: boolean;

  @OptionalTextField(64, 'Europe/Lisbon')
  timeZone?: string;
}

export class StayDto {
  @IdField()
  id!: string;

  @IdField('Destination of this scenario.')
  destinationId!: string;

  @TextField(200, 'Hotel Avenida')
  name!: string;

  @DateField()
  checkIn!: string;

  @DateField()
  checkOut!: string;

  @OptionalTimeField()
  checkInTime?: string;

  @OptionalTimeField()
  checkOutTime?: string;

  @ApiProperty({ type: MoneyDto, description: "Price per night in the trip's currency." })
  @ValidateNested()
  @Type(() => MoneyDto)
  nightlyRate!: MoneyDto;

  @ApiPropertyOptional({ type: OriginalPriceDto, description: 'The price per night as entered, when it was in another currency, with the rate used to convert it.' })
  @IsOptional()
  @ValidateNested()
  @Type(() => OriginalPriceDto)
  nightlyRateOriginal?: OriginalPriceDto;

  @ApiPropertyOptional({ enum: STAY_PRICE_MODES, default: 'night', description: 'night: the price is per night; total: for the whole stay. Both per room.' })
  @IsOptional()
  @IsIn(STAY_PRICE_MODES)
  priceMode?: StayPriceMode;

  @ApiPropertyOptional({ example: 2, default: 1, description: 'Rooms booked at that price.' })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(999)
  rooms?: number;

  @OptionalTextField(500)
  address?: string;

  @ApiPropertyOptional({ type: GeoPointDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => GeoPointDto)
  location?: GeoPointDto;

  @OptionalTextField(2000)
  notes?: string;
}

export class AlternativeDto {
  @IdField()
  id!: string;

  @TextField(200, 'VY 6502')
  title!: string;

  @TextField(200, 'Vueling')
  provider!: string;

  @TextField(2000, 'Direct · Changes included')
  details!: string;

  @ApiProperty({ type: MoneyDto, description: 'Unit price (per person for transport, per night for stays).' })
  @ValidateNested()
  @Type(() => MoneyDto)
  price!: MoneyDto;

  @OptionalTimeField()
  startTime?: string;

  @OptionalTimeField()
  endTime?: string;

  @OptionalTextField(50, '1h 55m')
  duration?: string;

  @ApiPropertyOptional({ example: 4.6 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(5)
  rating?: number;

  @OptionalTextField(2048, 'https://example.com/offer')
  url?: string;

  @ApiPropertyOptional({ type: GeoPointDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => GeoPointDto)
  location?: GeoPointDto;
}

/** The options compared for one transport, activity or stay. */
export class AlternativeGroupDto {
  @IdField()
  id!: string;

  @ApiProperty({ enum: ALTERNATIVE_KINDS })
  @IsIn(ALTERNATIVE_KINDS)
  kind!: AlternativeKind;

  @TextField(200, 'Flight to Naples')
  title!: string;

  @IdField('The plan (transport, activity) or stay (stay) this comparison decides; it must exist in the scenario.')
  targetId!: string;

  @IdField('One of `alternatives`. Cannot change while the target is booked.')
  selectedAlternativeId!: string;

  @ApiProperty({ type: [AlternativeDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => AlternativeDto)
  alternatives!: AlternativeDto[];

  @OptionalFlagField('The traveller made an explicit choice.')
  decided?: boolean;
}

/** ScenarioRecord: a scenario without its plans (a separate resource). */
export class ScenarioDto {
  @IdField()
  id!: string;

  @TextField(100, 'Comfort')
  name!: string;

  @TextField(2000, 'Better hotels, fewer early starts.')
  description!: string;

  @OptionalIdField('Scenario this one was duplicated from.')
  sourceScenarioId?: string;

  @ApiProperty({ type: [DestinationDto] })
  @IsArray()
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => DestinationDto)
  destinations!: DestinationDto[];

  @ApiProperty({ type: [StayDto] })
  @IsArray()
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => StayDto)
  stays!: StayDto[];

  @ApiProperty({ type: [AlternativeGroupDto] })
  @IsArray()
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => AlternativeGroupDto)
  alternativeGroups!: AlternativeGroupDto[];

  @TimestampField()
  createdAt!: string;
}

export class DuplicateScenarioDto {
  @ApiProperty({ example: 'Comfort (copy)', maxLength: 100, description: 'Name of the copy.' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name!: string;
}

/** A whole scenario with its plans (the result of duplicating one). */
export class ScenarioWithPlansDto extends ScenarioDto {
  @ApiProperty({ type: [PlanDto] })
  items!: PlanDto[];
}
