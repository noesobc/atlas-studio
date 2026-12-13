import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiNoContentResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/current-user.decorator';
import { ApiErrorResponse } from '../common/api-error';
import type { User } from '../generated/prisma/client';
import { RemoveBookingsQuery } from './dto/common.dto';
import { DuplicateScenarioDto, ScenarioDto, ScenarioWithPlansDto } from './dto/scenario.dto';
import { ScenariosService } from './scenarios.service';

@ApiTags('scenarios')
@ApiBearerAuth()
@ApiErrorResponse(HttpStatus.UNAUTHORIZED, 'notSignedIn')
@Controller('trips/:tripId/scenarios')
export class ScenariosController {
  constructor(private readonly scenarios: ScenariosService) {}

  @Get()
  @ApiOperation({ summary: 'Scenarios of a trip in display order (without plans)' })
  @ApiOkResponse({ type: [ScenarioDto] })
  @ApiErrorResponse(HttpStatus.NOT_FOUND, 'tripNotFound')
  list(@CurrentUser() user: User, @Param('tripId') tripId: string): Promise<ScenarioDto[]> {
    return this.scenarios.list(user.id, tripId);
  }

  @Put(':scenarioId')
  @ApiOperation({
    summary: 'Creates (appended) or replaces a scenario; its plans are kept',
    description:
      'Removing a booked stay or rental, or an option a booking points at, needs removeBookings=true (those booking records and their payments are deleted). The chosen option of a booked plan, stay or rental cannot change. Plans and rentals of a removed destination lose their destination.',
  })
  @ApiOkResponse({ type: ScenarioDto })
  @ApiErrorResponse(HttpStatus.BAD_REQUEST, 'validation', 'referenceNotFound')
  @ApiErrorResponse(HttpStatus.NOT_FOUND, 'tripNotFound', 'scenarioNotFound')
  @ApiErrorResponse(HttpStatus.CONFLICT, 'bookingExists', 'optionLocked', 'idConflict')
  save(
    @CurrentUser() user: User,
    @Param('tripId') tripId: string,
    @Param('scenarioId') scenarioId: string,
    @Body() dto: ScenarioDto,
    @Query() query: RemoveBookingsQuery,
  ): Promise<ScenarioDto> {
    return this.scenarios.save(user.id, tripId, scenarioId, dto, query.removeBookings);
  }

  @Delete(':scenarioId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Deletes a scenario with its route, stays, rentals, plans and comparisons (removeBookings=true if it has bookings)' })
  @ApiNoContentResponse({ description: 'Deleted (or already gone). The trip falls back to its first remaining scenario.' })
  @ApiErrorResponse(HttpStatus.NOT_FOUND, 'tripNotFound')
  @ApiErrorResponse(HttpStatus.CONFLICT, 'lastScenario', 'bookingExists')
  delete(@CurrentUser() user: User, @Param('tripId') tripId: string, @Param('scenarioId') scenarioId: string, @Query() query: RemoveBookingsQuery): Promise<void> {
    return this.scenarios.delete(user.id, tripId, scenarioId, query.removeBookings);
  }

  @Post(':scenarioId/duplicate')
  @ApiOperation({ summary: 'Copies a scenario with new ids: route, stays, rentals, plans and comparisons, never bookings or payments' })
  @ApiCreatedResponse({ type: ScenarioWithPlansDto, description: 'The copy, appended to the trip, with its plans.' })
  @ApiErrorResponse(HttpStatus.BAD_REQUEST, 'validation')
  @ApiErrorResponse(HttpStatus.NOT_FOUND, 'tripNotFound', 'scenarioNotFound')
  duplicate(@CurrentUser() user: User, @Param('tripId') tripId: string, @Param('scenarioId') scenarioId: string, @Body() dto: DuplicateScenarioDto): Promise<ScenarioWithPlansDto> {
    return this.scenarios.duplicate(user.id, tripId, scenarioId, dto.name);
  }
}
