import { Module } from '@nestjs/common';
import { ExpensesController } from './expenses.controller';
import { ExpensesService } from './expenses.service';
import { PlansController } from './plans.controller';
import { PlansService } from './plans.service';
import { ScenariosController } from './scenarios.controller';
import { ScenariosService } from './scenarios.service';
import { TripsController } from './trips.controller';
import { TripsService } from './trips.service';

/** Trips and their nested resources, mirroring the frontend repositories (frontend/src/app/data/repositories.ts). */
@Module({
  controllers: [TripsController, ScenariosController, PlansController, ExpensesController],
  providers: [TripsService, ScenariosService, PlansService, ExpensesService],
})
export class TripsModule {}
