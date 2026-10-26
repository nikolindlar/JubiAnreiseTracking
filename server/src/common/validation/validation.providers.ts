import {
  type Provider,
  StandardSchemaSerializerInterceptor,
  StandardSchemaValidationPipe,
} from '@nestjs/common';
import { APP_FILTER, APP_INTERCEPTOR, APP_PIPE, Reflector } from '@nestjs/core';

import { ValidationFailedError } from '../errors/app-errors.js';
import { HttpExceptionFilter } from '../errors/http-exception.filter.js';

/**
 * Global request validation (schemas on @Body/@Query/@Param), response
 * serialization (@ResponseSchema) and error translation.
 */
export const validationProviders: Provider[] = [
  {
    provide: APP_PIPE,
    useFactory: () =>
      new StandardSchemaValidationPipe({
        transform: true,
        exceptionFactory: (issues) => new ValidationFailedError(issues),
      }),
  },
  {
    provide: APP_INTERCEPTOR,
    useFactory: (reflector: Reflector) => new StandardSchemaSerializerInterceptor(reflector),
    inject: [Reflector],
  },
  { provide: APP_FILTER, useClass: HttpExceptionFilter },
];
