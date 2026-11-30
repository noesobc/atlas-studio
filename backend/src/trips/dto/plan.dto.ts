import { ITEM_TYPES, TRANSPORT_MODES, type ItemType, type TransportMode } from '@atlas/domain';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsIn, IsInt, IsOptional, IsString, Length, Max, Min, ValidateNested } from 'class-validator';
import { IdField, MoneyDto, OptionalDateField, OptionalIdField, OptionalTextField, OptionalTimeField, PlaceDto, TextField } from './common.dto';

/** A plan: an itinerary item of a scenario (transport, activity, meal…). */
export class PlanDto {
  @IdField()
  id!: string;

  @ApiProperty({ enum: ITEM_TYPES })
  @IsIn(ITEM_TYPES)
  type!: ItemType;

  @TextField(200, 'Flight Barcelona → Naples')
  title!: string;

  @OptionalDateField()
  date?: string;

  @OptionalTimeField()
  startTime?: string;

  @OptionalTimeField()
  endTime?: string;

  @OptionalDateField()
  endDate?: string;

  @OptionalTextField(64, 'Europe/Madrid')
  startZone?: string;

  @OptionalTextField(64, 'Europe/Rome')
  endZone?: string;

  @ApiPropertyOptional({ type: PlaceDto, description: 'Where a transport departs from.' })
  @IsOptional()
  @ValidateNested()
  @Type(() => PlaceDto)
  origin?: PlaceDto;

  @OptionalIdField('Destination of the same scenario.')
  destinationId?: string;

  @ApiPropertyOptional({ type: PlaceDto, description: 'Where it happens, or where a transport arrives.' })
  @IsOptional()
  @ValidateNested()
  @Type(() => PlaceDto)
  location?: PlaceDto;

  @ApiProperty({ type: MoneyDto, description: 'Unit cost; total = cost × quantity.' })
  @ValidateNested()
  @Type(() => MoneyDto)
  cost!: MoneyDto;

  @ApiProperty({ example: 2 })
  @IsInt()
  @Min(0)
  @Max(100_000)
  quantity!: number;

  @ApiPropertyOptional({ enum: TRANSPORT_MODES })
  @IsOptional()
  @IsIn(TRANSPORT_MODES)
  transportMode?: TransportMode;

  @OptionalTextField(200, 'VY 6502 · Vueling')
  subtitle?: string;

  @OptionalTextField(2000)
  notes?: string;
}

export class ReorderPlansDto {
  @ApiProperty({ type: [String], description: 'Every plan id of the scenario, in the new order.' })
  @IsArray()
  @ArrayMaxSize(5000)
  @IsString({ each: true })
  @Length(1, 64, { each: true })
  planIds!: string[];
}
