import { describe, expect, it } from 'vitest';
import { createOpenApiDocument, diffOpenApi, serializeOpenApi } from './openapi.js';

describe('createOpenApiDocument', () => {
  it('describes the API without a database or a real configuration', async () => {
    const document = await createOpenApiDocument('1.2.3');
    expect(document.openapi).toMatch(/^3\./);
    expect(document.info).toMatchObject({ title: 'FinTrack API', version: '1.2.3' });
  });

  it('documents GET /api/health with its minimal body', async () => {
    const document = await createOpenApiDocument('0.0.0');
    const health = document.paths['/api/health']?.get;
    expect(health?.operationId).toBe('getHealth');
    expect(health?.tags).toEqual(['health']);
    expect(health?.responses['200']).toMatchObject({
      content: {
        'application/json': {
          schema: {
            type: 'object',
            required: ['status'],
            additionalProperties: false,
            properties: { status: { type: 'string', enum: ['ok'] } },
          },
        },
      },
    });
    expect(Object.keys(health?.responses ?? {})).toEqual(['200']);
  });

  it('defines ProblemDetails with every error code', async () => {
    const document = await createOpenApiDocument('0.0.0');
    const schema = document.components?.schemas?.['ProblemDetails'];
    expect(schema).toMatchObject({
      type: 'object',
      required: ['type', 'title', 'status', 'code', 'params'],
      properties: {
        code: {
          enum: [
            'VALIDATION_FAILED',
            'NOT_FOUND',
            'UNAUTHENTICATED',
            'CSRF_INVALID',
            'RATE_LIMITED',
            'FORBIDDEN',
            'BAD_REQUEST',
            'INTERNAL_ERROR',
            'INVALID_CREDENTIALS',
            'ACCOUNT_DEACTIVATED',
            'SETUP_ALREADY_COMPLETED',
            'REGISTRATION_CLOSED',
            'INVITATION_INVALID',
            'INVITATION_EMAIL_MISMATCH',
            'EMAIL_TAKEN',
            'RESET_TOKEN_INVALID',
            'LAST_ADMIN',
            'LAST_INSTANCE_ADMIN',
            'ALREADY_MEMBER',
            'MAIL_DELIVERY_FAILED',
            'MAIL_DISABLED',
            'MFA_SIGN_IN_EXPIRED',
            'MFA_ALREADY_ENABLED',
            'MFA_NOT_ENABLED',
            'USER_DEACTIVATED',
            'USER_HAS_NO_PASSWORD',
            'TRANSFER_TARGET_INVALID',
            'MFA_ENROLMENT_EXPIRED',
            'ID_CONFLICT',
            'ACCOUNT_LIMIT_REACHED',
            'ACCOUNT_HAS_GOALS',
            'GOAL_LIMIT_REACHED',
            'CYCLE_COMPLETED',
            'DEPOSIT_ALREADY_WITHDRAWN',
            'SAVED_TOO_HIGH',
            'RESTORE_NOT_POSSIBLE',
            'RESTORE_WINDOW_ENDED',
            'RATE_LIMIT_REACHED',
            'RATE_ENDED',
            'EXPORT_TOO_LARGE',
            'EXPORT_BUSY',
            'PERSONS_LIMIT_REACHED',
            'PERSON_IS_ACCOUNT_OWNER',
            'PERSON_HAS_HOLDERS',
            'EXEMPTION_TAX_YEAR_OUT_OF_RANGE',
            'EXEMPTION_YEAR_EXISTS',
            'EXEMPTION_PARTNER_HAS_YEAR',
            'EXEMPTION_ALLOWANCE_EXCEEDED',
            'EXEMPTION_YEAR_HAS_ORDERS',
            'EXEMPTION_BANK_TAKEN',
            'EXEMPTION_ORDER_EXCEEDED',
            'EXEMPTION_ORDER_BELOW_USAGE',
            'EXEMPTION_ORDER_HAS_USAGES',
            'IMAGE_TOO_LARGE',
            'IMAGE_TYPE_UNSUPPORTED',
            'IMAGE_DIMENSIONS_TOO_LARGE',
            'IMAGE_UNREADABLE',
            'IMAGE_BUSY',
            'PUSH_DISABLED',
          ],
        },
      },
    });
  });
});

describe('serializeOpenApi', () => {
  it('writes stable, indented JSON with a final newline', async () => {
    const document = await createOpenApiDocument('0.0.0');
    const text = serializeOpenApi(document);
    expect(text.endsWith('}\n')).toBe(true);
    expect(text).toBe(serializeOpenApi(await createOpenApiDocument('0.0.0')));
  });
});

describe('diffOpenApi', () => {
  it('is empty when the committed document is current', () => {
    expect(diffOpenApi('{\n  "a": 1\n}\n', '{\n  "a": 1\n}\n')).toBeNull();
  });

  it('names the first differing line', () => {
    expect(diffOpenApi('{\n  "a": 1\n}\n', '{\n  "a": 2\n}\n')).toBe(
      'line 2: committed \'  "a": 1\' – generated \'  "a": 2\'',
    );
  });

  it('reports a missing document', () => {
    expect(diffOpenApi(null, '{}\n')).toBe('the committed document does not exist');
  });
});
