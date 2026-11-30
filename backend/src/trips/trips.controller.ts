import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiNoContentResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/current-user.decorator';
import { ApiErrorResponse } from '../common/api-error';
import type { User } from '../generated/prisma/client';
import { RemoveBookingsQuery } from './dto/common.dto';
import { TripDto } from './dto/trip.dto';
import { TripsService } from './trips.service';

@ApiTags('trips')
@ApiBearerAuth()
@ApiErrorResponse(HttpStatus.UNAUTHORIZED, 'notSignedIn')
@Controller('trips')
export class TripsController {
  constructor(private readonly trips: TripsService) {}

  @Get()
  @ApiOperation({ summary: 'Your trips (with bookings and tasks; scenarios and expenses are separate resources)' })
  @ApiOkResponse({ type: [TripDto] })
  list(@CurrentUser() user: User): Promise<TripDto[]> {
    return this.trips.list(user.id);
  }

  @Delete()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Deletes all your trips (removeBookings=true if any has bookings)' })
  @ApiNoContentResponse()
  @ApiErrorResponse(HttpStatus.CONFLICT, 'bookingExists')
  deleteAll(@CurrentUser() user: User, @Query() query: RemoveBookingsQuery): Promise<void> {
    return this.trips.deleteAll(user.id, query.removeBookings);
  }

  @Get(':tripId')
  @ApiOperation({ summary: 'One of your trips' })
  @ApiOkResponse({ type: TripDto })
  @ApiErrorResponse(HttpStatus.NOT_FOUND, 'tripNotFound')
  get(@CurrentUser() user: User, @Param('tripId') tripId: string): Promise<TripDto> {
    return this.trips.get(user.id, tripId);
  }

  @Put(':tripId')
  @ApiOperation({
    summary: 'Creates or replaces a trip; its scenarios and expenses are kept',
    description: 'The bookings and tasks sent replace the stored ones: a booking left out is deleted with its payments. Bookings must point at a scenario, plan or stay and option already saved in the trip.',
  })
  @ApiOkResponse({ type: TripDto })
  @ApiErrorResponse(HttpStatus.BAD_REQUEST, 'validation', 'referenceNotFound')
  @ApiErrorResponse(HttpStatus.NOT_FOUND, 'tripNotFound')
  @ApiErrorResponse(HttpStatus.CONFLICT, 'idConflict')
  save(@CurrentUser() user: User, @Param('tripId') tripId: string, @Body() dto: TripDto): Promise<TripDto> {
    return this.trips.save(user.id, tripId, dto);
  }

  @Delete(':tripId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Deletes a trip with everything in it (removeBookings=true if it has bookings)' })
  @ApiNoContentResponse()
  @ApiErrorResponse(HttpStatus.NOT_FOUND, 'tripNotFound')
  @ApiErrorResponse(HttpStatus.CONFLICT, 'bookingExists')
  delete(@CurrentUser() user: User, @Param('tripId') tripId: string, @Query() query: RemoveBookingsQuery): Promise<void> {
    return this.trips.delete(user.id, tripId, query.removeBookings);
  }
}
