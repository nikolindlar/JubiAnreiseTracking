import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';
// Adds reply.view() to the FastifyReply type
import type {} from '@fastify/view';

import { I18nService } from '../../i18n/i18n.service.js';
import { viewHelpers } from '../../i18n/view-helpers.js';
import { type TranslatedIssue, translateIssues } from '../validation/translate-issues.js';
import { AppError, errorCodeForStatus, ValidationFailedError } from './app-errors.js';

interface ErrorBody {
  statusCode: number;
  code: string;
  message: string;
  issues?: TranslatedIssue[];
}

function wantsJson(request: FastifyRequest): boolean {
  if (request.url.startsWith('/api/')) {
    return true;
  }
  const accept = request.headers.accept ?? '';
  return accept.includes('application/json') && !accept.includes('text/html');
}

/**
 * Turns every error into a translated response: JSON for /api and fetch
 * calls, an error page otherwise. Internal error details never reach the client.
 */
@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpExceptionFilter.name);

  constructor(private readonly i18n: I18nService) {}

  async catch(exception: unknown, host: ArgumentsHost): Promise<void> {
    const http = host.switchToHttp();
    const request = http.getRequest<FastifyRequest>();
    const reply = http.getResponse<FastifyReply>();
    const translator = request.translator ?? this.i18n.translator();

    const status =
      exception instanceof HttpException ? exception.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;
    if (status >= 500) {
      this.logger.error(
        exception instanceof Error ? (exception.stack ?? exception.message) : String(exception),
      );
    }
    const code = exception instanceof AppError ? exception.code : errorCodeForStatus(status);
    const params = exception instanceof AppError ? exception.params : {};
    const body: ErrorBody = {
      statusCode: status,
      code,
      message: translator.t([`errors.${code}.message`, 'errors.internal.message'], params),
    };
    if (exception instanceof ValidationFailedError) {
      body.issues = translateIssues(exception.issues, translator);
    }

    if (reply.sent) {
      return;
    }
    if (wantsJson(request)) {
      await reply.status(status).send(body);
      return;
    }
    await reply.status(status).view('pages/error', {
      ...viewHelpers(translator),
      error: { ...body, title: translator.t([`errors.${code}.title`, 'errors.internal.title']) },
    });
  }
}
