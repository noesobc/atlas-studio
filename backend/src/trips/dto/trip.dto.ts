import { RESERVATION_TARGET_TYPES, TRIP_STATUSES, type CurrencyCode, type ReservationTargetType, type TripStatus } from '@atlas/domain';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsNumber, IsOptional, IsString, Matches, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import {
  AmountField,
  CURRENCY_CODES,
  DateField,
  IdField,
  MoneyDto,
  OptionalDateField,
  OptionalIdField,
  OptionalTextField,
  TextField,
  TimestampField,
} from './common.dto';

const Limit = () => (target: object, key: string) => {
  ApiPropertyOptional({ example: 300 })(target, key);
  IsOptional()(target, key);
  IsNumber({ maxDecimalPlaces: 2 })(target, key);
  Min(0)(target, key);
};

/** Budget.categoryLimits, in the trip currency (missing = no limit). */
export class CategoryLimitsDto {
  @Limit() stay?: number;
  @Limit() transport?: number;
  @Limit() activity?: number;
  @Limit() food?: number;
  @Limit() other?: number;
}

export class BudgetDto {
  @AmountField('Target total, in the trip currency.')
  target!: number;

  @ApiProperty({ type: CategoryLimitsDto })
  @ValidateNested()
  @Type(() => CategoryLimitsDto)
  categoryLimits!: CategoryLimitsDto;
}

/** A booking of one plan or stay of a scenario. */
export class ReservationDto {
  @IdField()
  id!: string;

  @IdField('Scenario of this trip the booking belongs to.')
  scenarioId!: string;

  @ApiProperty({ enum: RESERVATION_TARGET_TYPES })
  @IsIn(RESERVATION_TARGET_TYPES)
  targetType!: ReservationTargetType;

  @IdField('Plan or stay of that scenario.')
  targetId!: string;

  @OptionalIdField('Option chosen when booking (of a comparison for the same plan or stay).')
  alternativeId?: string;

  @TextField(200, 'Vueling')
  provider!: string;

  @OptionalTextField(100, 'VY6502-XK3')
  confirmationCode?: string;

  @ApiProperty({ type: MoneyDto })
  @ValidateNested()
  @Type(() => MoneyDto)
  amount!: MoneyDto;

  @TimestampField()
  createdAt!: string;
}

export class TaskDto {
  @IdField()
  id!: string;

  @TextField(200, 'Renew passport')
  title!: string;

  @ApiProperty()
  @IsBoolean()
  done!: boolean;

  @OptionalDateField()
  due?: string;
}

/** TripRecord: a trip without its scenarios and expenses (separate resources). */
export class TripDto {
  @IdField()
  id!: string;

  @TextField(200, 'Lisbon in autumn')
  name!: string;

  @TextField(100, 'Portugal')
  country!: string;

  @DateField()
  startDate!: string;

  @DateField()
  endDate!: string;

  @ApiProperty({ example: 2 })
  @IsInt()
  @Min(1)
  @Max(1000)
  travelers!: number;

  @ApiProperty({ enum: CURRENCY_CODES, example: 'EUR', description: 'Base currency of the totals.' })
  @IsIn(CURRENCY_CODES)
  currency!: CurrencyCode;

  @ApiProperty({ type: BudgetDto })
  @ValidateNested()
  @Type(() => BudgetDto)
  budget!: BudgetDto;

  @ApiProperty({ enum: TRIP_STATUSES })
  @IsIn(TRIP_STATUSES)
  status!: TripStatus;

  @ApiPropertyOptional({ description: 'Cover photo: an image data URL or an https URL.' })
  @IsOptional()
  @IsString()
  @MaxLength(5_000_000)
  @Matches(/^(data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+|https:\/\/\S+)$/, { message: 'coverImage must be an image data URL or an https URL' })
  coverImage?: string;

  @ApiPropertyOptional({ readOnly: true, description: 'Set by the server to the signed-in user; ignored if sent.' })
  @IsOptional()
  @IsString()
  ownerId?: string;

  @IdField('Scenario shown (may be one saved right after the trip).')
  activeScenarioId!: string;

  @IdField('Scenario marked as main.')
  primaryScenarioId!: string;

  @ApiProperty({ type: [ReservationDto], description: 'Every booking of the trip. Removing one deletes it with its payments.' })
  @IsArray()
  @ArrayMaxSize(1000)
  @ValidateNested({ each: true })
  @Type(() => ReservationDto)
  reservations!: ReservationDto[];

  @ApiProperty({ type: [TaskDto] })
  @IsArray()
  @ArrayMaxSize(1000)
  @ValidateNested({ each: true })
  @Type(() => TaskDto)
  tasks!: TaskDto[];

  @TimestampField()
  createdAt!: string;

  @TimestampField()
  updatedAt!: string;
}
