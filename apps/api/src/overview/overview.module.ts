import { Module } from '@nestjs/common';
import { OverviewController } from './overview.controller.js';
import { OverviewService } from './overview.service.js';

/** The start page of a household. It owns no data: it reads accounts, savings goals and bookings. */
@Module({ controllers: [OverviewController], providers: [OverviewService] })
export class OverviewModule {}
