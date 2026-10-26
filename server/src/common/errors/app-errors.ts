import { HttpException, HttpStatus } from '@nestjs/common';
import type { StandardSchemaV1 } from '@standard-schema/spec';

import type { TranslationParams } from '../../i18n/translator.js';

/**
 * An error whose user-facing text is the translation key errors.<code>.message.
 * Throw this instead of HttpException with an English message.
 */
export class AppError extends HttpException {
  constructor(
    status: HttpStatus,
    readonly code: string,
    readonly params: TranslationParams = {},
  ) {
    super(code, status);
  }
}

/** Thrown by the global validation pipe; issues are translated per request by the exception filter. */
export class ValidationFailedError extends AppError {
  constructor(readonly issues: readonly StandardSchemaV1.Issue[]) {
    super(HttpStatus.BAD_REQUEST, 'validationFailed');
  }
}

const CODE_BY_STATUS: Partial<Record<number, string>> = {
  400: 'badRequest',
  401: 'unauthorized',
  403: 'forbidden',
  404: 'notFound',
  405: 'methodNotAllowed',
  410: 'gone',
  413: 'payloadTooLarge',
  415: 'unsupportedMediaType',
  429: 'tooManyRequests',
};

export function errorCodeForStatus(status: number): string {
  return CODE_BY_STATUS[status] ?? (status >= 500 ? 'internal' : 'badRequest');
}
