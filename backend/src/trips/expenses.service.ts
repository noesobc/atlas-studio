import { HttpStatus, Injectable } from '@nestjs/common';
import { apiError } from '../common/api-error';
import { PrismaService } from '../prisma/prisma.service';
import { assertIdsFree, inTransaction, missingReference, ownedTrip } from './access';
import { ExpenseDto } from './dto/expense.dto';
import { expenseColumns, toExpenseDto } from './mappers';

/** Expenses: the payments of a trip's bookings. */
@Injectable()
export class ExpensesService {
  constructor(private readonly prisma: PrismaService) {}

  /** Payments by due date (those without one first), then id. */
  async list(userId: string, tripId: string): Promise<ExpenseDto[]> {
    await ownedTrip(this.prisma, userId, tripId);
    const rows = await this.prisma.payment.findMany({ where: { tripId }, orderBy: [{ dueDate: 'asc' }, { id: 'asc' }] });
    return rows.map(toExpenseDto);
  }

  /** Creates or replaces an expense; it must belong to a booking of the same trip. */
  async save(userId: string, tripId: string, expenseId: string, dto: ExpenseDto): Promise<ExpenseDto> {
    if (dto.id !== expenseId) throw apiError(HttpStatus.BAD_REQUEST, 'validation', 'The expense id in the body must match the URL.');
    const saved = await inTransaction(this.prisma, async (tx) => {
      await ownedTrip(tx, userId, tripId);
      const existing = await tx.payment.findUnique({ where: { id: expenseId }, select: { tripId: true } });
      if (existing && existing.tripId !== tripId) assertIdsFree([{ id: expenseId }], 'expense');
      const booking = await tx.reservation.findFirst({ where: { id: dto.reservationId, tripId }, select: { id: true } });
      if (!booking) throw missingReference(`Expense ${expenseId}: booking ${dto.reservationId} is not in this trip.`);
      const data = expenseColumns(dto);
      return tx.payment.upsert({ where: { id: expenseId }, create: { id: expenseId, tripId, ...data }, update: data });
    });
    return toExpenseDto(saved);
  }

  async delete(userId: string, tripId: string, expenseId: string): Promise<void> {
    await ownedTrip(this.prisma, userId, tripId);
    await this.prisma.payment.deleteMany({ where: { id: expenseId, tripId } });
  }
}
