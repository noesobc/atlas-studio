import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiNoContentResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/current-user.decorator';
import { ApiErrorResponse } from '../common/api-error';
import type { User } from '../generated/prisma/client';
import { RemoveBookingsQuery } from './dto/common.dto';
import { PlanDto, ReorderPlansDto } from './dto/plan.dto';
import { PlansService } from './plans.service';

@ApiTags('plans')
@ApiBearerAuth()
@ApiErrorResponse(HttpStatus.UNAUTHORIZED, 'notSignedIn')
@Controller('trips/:tripId/scenarios/:scenarioId/plans')
export class PlansController {
  constructor(private readonly plans: PlansService) {}

  @Get()
  @ApiOperation({ summary: 'Plans of a scenario, in order' })
  @ApiOkResponse({ type: [PlanDto] })
  @ApiErrorResponse(HttpStatus.NOT_FOUND, 'tripNotFound', 'scenarioNotFound')
  list(@CurrentUser() user: User, @Param('tripId') tripId: string, @Param('scenarioId') scenarioId: string): Promise<PlanDto[]> {
    return this.plans.list(user.id, tripId, scenarioId);
  }

  // Declared before ':planId' so "order" is not taken for a plan id.
  @Put('order')
  @ApiOperation({ summary: 'Sets the order of the plans (every plan id, once)' })
  @ApiOkResponse({ type: [PlanDto] })
  @ApiErrorResponse(HttpStatus.BAD_REQUEST, 'validation')
  @ApiErrorResponse(HttpStatus.NOT_FOUND, 'tripNotFound', 'scenarioNotFound')
  reorder(@CurrentUser() user: User, @Param('tripId') tripId: string, @Param('scenarioId') scenarioId: string, @Body() dto: ReorderPlansDto): Promise<PlanDto[]> {
    return this.plans.reorder(user.id, tripId, scenarioId, dto.planIds);
  }

  @Put(':planId')
  @ApiOperation({ summary: 'Creates (appended) or replaces a plan' })
  @ApiOkResponse({ type: PlanDto })
  @ApiErrorResponse(HttpStatus.BAD_REQUEST, 'validation', 'referenceNotFound')
  @ApiErrorResponse(HttpStatus.NOT_FOUND, 'tripNotFound', 'scenarioNotFound')
  @ApiErrorResponse(HttpStatus.CONFLICT, 'idConflict')
  save(@CurrentUser() user: User, @Param('tripId') tripId: string, @Param('scenarioId') scenarioId: string, @Param('planId') planId: string, @Body() dto: PlanDto): Promise<PlanDto> {
    return this.plans.save(user.id, tripId, scenarioId, planId, dto);
  }

  @Delete(':planId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Deletes a plan and its comparison (removeBookings=true if it is booked)' })
  @ApiNoContentResponse({ description: 'Deleted (or already gone).' })
  @ApiErrorResponse(HttpStatus.NOT_FOUND, 'tripNotFound', 'scenarioNotFound')
  @ApiErrorResponse(HttpStatus.CONFLICT, 'bookingExists')
  delete(
    @CurrentUser() user: User,
    @Param('tripId') tripId: string,
    @Param('scenarioId') scenarioId: string,
    @Param('planId') planId: string,
    @Query() query: RemoveBookingsQuery,
  ): Promise<void> {
    return this.plans.delete(user.id, tripId, scenarioId, planId, query.removeBookings);
  }
}
