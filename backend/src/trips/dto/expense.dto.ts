import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ValidateNested } from 'class-validator';
import { IdField, MoneyDto, OptionalDateField, OptionalTextField, OptionalTimestampField, TextField } from './common.dto';

/** An expense: a payment of one of the trip's bookings (Payment). */
export class ExpenseDto {
  @IdField()
  id!: string;

  @IdField('Booking of this trip the payment belongs to.')
  reservationId!: string;

  @TextField(200, 'Deposit')
  concept!: string;

  @ApiProperty({ type: MoneyDto })
  @ValidateNested()
  @Type(() => MoneyDto)
  amount!: MoneyDto;

  @OptionalDateField()
  dueDate?: string;

  @OptionalTextField(100, 'On arrival')
  dueLabel?: string;

  @OptionalTimestampField()
  paidAt?: string;
}
