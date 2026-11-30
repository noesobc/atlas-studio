import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiNoContentResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/current-user.decorator';
import { ApiErrorResponse } from '../common/api-error';
import type { User } from '../generated/prisma/client';
import { ExpenseDto } from './dto/expense.dto';
import { ExpensesService } from './expenses.service';

@ApiTags('expenses')
@ApiBearerAuth()
@ApiErrorResponse(HttpStatus.UNAUTHORIZED, 'notSignedIn')
@Controller('trips/:tripId/expenses')
export class ExpensesController {
  constructor(private readonly expenses: ExpensesService) {}

  @Get()
  @ApiOperation({ summary: 'Expenses (payments of the bookings) of a trip' })
  @ApiOkResponse({ type: [ExpenseDto] })
  @ApiErrorResponse(HttpStatus.NOT_FOUND, 'tripNotFound')
  list(@CurrentUser() user: User, @Param('tripId') tripId: string): Promise<ExpenseDto[]> {
    return this.expenses.list(user.id, tripId);
  }

  @Put(':expenseId')
  @ApiOperation({ summary: 'Creates or replaces an expense of one of the trip bookings' })
  @ApiOkResponse({ type: ExpenseDto })
  @ApiErrorResponse(HttpStatus.BAD_REQUEST, 'validation', 'referenceNotFound')
  @ApiErrorResponse(HttpStatus.NOT_FOUND, 'tripNotFound')
  @ApiErrorResponse(HttpStatus.CONFLICT, 'idConflict')
  save(@CurrentUser() user: User, @Param('tripId') tripId: string, @Param('expenseId') expenseId: string, @Body() dto: ExpenseDto): Promise<ExpenseDto> {
    return this.expenses.save(user.id, tripId, expenseId, dto);
  }

  @Delete(':expenseId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Deletes an expense' })
  @ApiNoContentResponse({ description: 'Deleted (or already gone).' })
  @ApiErrorResponse(HttpStatus.NOT_FOUND, 'tripNotFound')
  delete(@CurrentUser() user: User, @Param('tripId') tripId: string, @Param('expenseId') expenseId: string): Promise<void> {
    return this.expenses.delete(user.id, tripId, expenseId);
  }
}
