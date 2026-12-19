import { Body, Controller, Get, Post, Res } from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import {
  CurrentHousehold,
  HouseholdAction,
  type HouseholdContext,
} from '../households/access/household-access.js';
import { csrfInvalid, unauthenticated } from '../households/responses.js';
import { problemResponse } from '../openapi/problem-response.js';
import { PersonCreateRequestDto, PersonDto } from './dto/person.dto.js';
import { PersonsService } from './persons.service.js';

export const notOwning = problemResponse(
  'NOT_FOUND: no such household, the user is not a member, or it is not their private household (exemption data lives there; reading it through a shared household comes later).',
);

/** The persons of the tax exemption in the managing user's private household (S09, B15, B32). */
@ApiTags('exemption')
@ApiParam({ name: 'hid', format: 'uuid' })
@Controller('households/:hid/persons')
export class HouseholdPersonsController {
  constructor(private readonly persons: PersonsService) {}

  @Get()
  @HouseholdAction('exemption.read')
  @ApiOperation({
    summary: 'The persons of the private household, in the order they were created',
    description:
      'The user’s own person (with `hasAccount`, named like the account) and the persons without an account. Not paged: at most 20.',
  })
  @ApiOkResponse({ type: [PersonDto] })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 404, ...notOwning })
  listPersons(@CurrentHousehold() household: HouseholdContext): Promise<PersonDto[]> {
    return this.persons.list(household);
  }

  @Post()
  @HouseholdAction('exemption.write')
  @ApiOperation({
    summary: 'Add a person without an account (B32)',
    description:
      'Never linked to an app user (ADR 0027). The device creates the id, so the same request can be sent again: it answers 200 with the stored person.',
  })
  @ApiCreatedResponse({ type: PersonDto })
  @ApiOkResponse({ type: PersonDto, description: 'The same request was received before.' })
  @ApiResponse({
    status: 400,
    ...problemResponse('VALIDATION_FAILED; field error `id: CLIENT_ID_OUT_OF_WINDOW`.'),
  })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 403, ...csrfInvalid })
  @ApiResponse({ status: 404, ...notOwning })
  @ApiResponse({ status: 409, ...problemResponse('ID_CONFLICT: the id is taken.') })
  @ApiResponse({
    status: 422,
    ...problemResponse('PERSONS_LIMIT with `limit`: the household has 20 persons.'),
  })
  async createPerson(
    @CurrentHousehold() household: HouseholdContext,
    @Body() dto: PersonCreateRequestDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<PersonDto> {
    const { person, created } = await this.persons.create(household, dto);
    response.status(created ? 201 : 200);
    return person;
  }
}
