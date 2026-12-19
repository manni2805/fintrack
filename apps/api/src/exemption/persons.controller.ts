import { Body, Controller, Delete, HttpCode, Patch } from '@nestjs/common';
import {
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import {
  CurrentRecord,
  RecordAction,
  type RecordContext,
} from '../households/access/record-access.js';
import { csrfInvalid, unauthenticated } from '../households/responses.js';
import { problemResponse } from '../openapi/problem-response.js';
import { PersonDto, PersonUpdateRequestDto } from './dto/person.dto.js';
import { PersonsService } from './persons.service.js';

const notFound = problemResponse(
  'NOT_FOUND: no such person, or one of another household (never 403).',
);
const accountOwner = 'PERSON_IS_ACCOUNT_OWNER: the user’s own person, named like the account.';

/** One person (B32). The short path finds the household from the person (ADR 0011). */
@ApiTags('exemption')
@ApiParam({ name: 'id', format: 'uuid' })
@Controller('persons/:id')
export class PersonsController {
  constructor(private readonly persons: PersonsService) {}

  @Patch()
  @RecordAction('person', 'exemption.write')
  @ApiOperation({ summary: 'Rename a person without an account' })
  @ApiOkResponse({ type: PersonDto })
  @ApiResponse({ status: 400, ...problemResponse('VALIDATION_FAILED') })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 403, ...csrfInvalid })
  @ApiResponse({ status: 404, ...notFound })
  @ApiResponse({ status: 409, ...problemResponse(accountOwner) })
  renamePerson(
    @CurrentRecord() person: RecordContext,
    @Body() dto: PersonUpdateRequestDto,
  ): Promise<PersonDto> {
    return this.persons.rename(person, dto.name);
  }

  @Delete()
  @HttpCode(204)
  @RecordAction('person', 'exemption.write')
  @ApiOperation({
    summary: 'Delete a person without an account and without exemption years',
    description: 'For good, without undo.',
  })
  @ApiNoContentResponse()
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 403, ...csrfInvalid })
  @ApiResponse({ status: 404, ...notFound })
  @ApiResponse({
    status: 409,
    ...problemResponse(
      `${accountOwner} PERSON_HAS_HOLDERS: a holder of the person, alone or as a couple, has an exemption year. Holders without years are deleted with the person.`,
    ),
  })
  deletePerson(@CurrentRecord() person: RecordContext): Promise<void> {
    return this.persons.delete(person);
  }
}
