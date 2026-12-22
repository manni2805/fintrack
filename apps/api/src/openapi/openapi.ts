import { ErrorCode } from '@fintrack/shared';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, type OpenAPIObject, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from '../app.module.js';
import { configureApp } from '../app.setup.js';
import type { AppConfig } from '../config/app-config.js';
import { PROBLEM_DETAILS_SCHEMA_NAME } from './problem-response.js';

/**
 * Placeholder configuration: the document is built in Nest's preview mode, which resolves the
 * module graph without creating providers, so nothing connects to a database or reads a secret.
 */
const PREVIEW_CONFIG: AppConfig = {
  production: true,
  port: 0,
  appOrigin: 'https://fintrack.invalid',
  database: { host: 'unused', port: 5432, name: 'unused', user: 'unused', password: 'unused' },
  pepper: { id: 1, value: 'unused-in-preview-mode-unused-in-preview-mode', previous: null },
  registrationMode: 'invite',
  householdInviteSignup: false,
  localMfa: 'optional',
  smtp: null,
  webPush: null,
  logLevel: 'error',
};

/** RFC 9457 body of every error response (see @fintrack/shared ProblemDetails). */
const PROBLEM_DETAILS_SCHEMA = {
  type: 'object',
  required: ['type', 'title', 'status', 'code', 'params'],
  properties: {
    type: { type: 'string', example: 'about:blank' },
    title: { type: 'string', description: 'HTTP status text', example: 'Not Found' },
    status: { type: 'integer', example: 404 },
    code: { type: 'string', enum: Object.values(ErrorCode) },
    params: {
      type: 'object',
      additionalProperties: true,
      description: 'Values for the translated text; `{}` when the code needs none.',
    },
    errors: {
      type: 'object',
      description:
        'VALIDATION_FAILED only: one error per invalid property, keyed by its dotted path.',
      additionalProperties: {
        type: 'object',
        required: ['code', 'params'],
        properties: {
          code: { type: 'string', example: 'MAX_LENGTH' },
          params: { type: 'object', additionalProperties: true },
        },
      },
    },
  },
};

/** The OpenAPI document of the API, generated from the Nest controllers and their decorators. */
export async function createOpenApiDocument(version: string): Promise<OpenAPIObject> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule.register(PREVIEW_CONFIG), {
    preview: true,
    logger: false,
  });
  try {
    configureApp(app);
    const config = new DocumentBuilder()
      .setTitle('FinTrack API')
      .setDescription(
        'API of FinTrack. Every route lives below /api. Errors are application/problem+json ' +
          'with a machine-readable code (ProblemDetails).',
      )
      .setVersion(version)
      .setLicense('AGPL-3.0-or-later', 'https://www.gnu.org/licenses/agpl-3.0.html')
      .build();
    const document = SwaggerModule.createDocument(app, config, {
      operationIdFactory: (_controllerKey, methodKey) => methodKey,
    });
    document.components = {
      ...document.components,
      schemas: {
        ...document.components?.schemas,
        [PROBLEM_DETAILS_SCHEMA_NAME]: { ...PROBLEM_DETAILS_SCHEMA },
      },
    };
    return document;
  } finally {
    await app.close();
  }
}

/** Stable text form of the document: indented JSON with a final newline. */
export function serializeOpenApi(document: OpenAPIObject): string {
  return `${JSON.stringify(document, null, 2)}\n`;
}

/** `null` if both texts are equal, otherwise where they first differ. */
export function diffOpenApi(committed: string | null, generated: string): string | null {
  if (committed === null) return 'the committed document does not exist';
  if (committed === generated) return null;
  const left = committed.split('\n');
  const right = generated.split('\n');
  const index = left.findIndex((line, i) => line !== right[i]);
  const line = index === -1 ? left.length : index;
  return `line ${line + 1}: committed '${left[line] ?? ''}' – generated '${right[line] ?? ''}'`;
}
