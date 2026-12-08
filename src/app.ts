import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import express, { type NextFunction, type Request, type Response } from 'express';
import { AppModule, type AppDeps } from './app.module';
import type { Logger } from './services/logger';

/**
 * Express's own default. A query for this schema is a few kilobytes; a larger limit only lets
 * a client make the server buffer and synchronously parse a huge body.
 */
const BODY_LIMIT = '100kb';

/**
 * The Nest application, configured but not listening: `main.ts` listens, tests listen on port 0.
 * GraphQL is served at `/graphql` by `GraphQLModule` (see `app.module.ts`).
 *
 * The middleware below runs before every route, in this order: CORS for every origin, a JSON
 * body parser with a 100 KB limit, and the handler for body-parser errors. They are registered
 * now, before `listen()` initialises the modules, so they come before Apollo's route.
 */
export async function createApp(deps: AppDeps): Promise<NestExpressApplication> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule.register(deps), {
    // Nest's default parsers (JSON and urlencoded) are replaced by the one parser below.
    bodyParser: false,
    // Nest's own startup log lines would be noise next to the pino events.
    logger: ['error', 'warn'],
  });
  app.disable('x-powered-by');
  app.enableCors();
  app.use(express.json({ limit: BODY_LIMIT }), requestErrorHandler(deps.logger));
  return app;
}

/**
 * Answers errors raised before GraphQL runs (body parsing) in the same JSON shape as GraphQL
 * errors, with fixed wording. Express's default handler would send an HTML page that, outside
 * production, contains the stack trace and absolute file paths.
 */
function requestErrorHandler(logger: Logger) {
  // Express recognises an error handler by its four parameters.
  return (error: unknown, _req: Request, res: Response, next: NextFunction): void => {
    if (res.headersSent) {
      next(error); // too late to answer: Express closes the connection
      return;
    }

    const { status, type } = describe(error);
    const clientError = status >= 400 && status < 500;
    const message = !clientError
      ? 'Internal server error'
      : type === 'entity.parse.failed'
        ? 'The request body is not valid JSON.'
        : status === 413
          ? 'The request body is too large.'
          : status === 415
            ? 'The request body encoding is not supported.'
            : 'Bad request.';

    if (clientError) logger.warn({ status, type }, 'http.bad_request');
    else logger.error({ err: error }, 'http.internal_error');

    res.status(clientError ? status : 500).json({
      errors: [
        { message, extensions: { code: clientError ? 'BAD_REQUEST' : 'INTERNAL_SERVER_ERROR' } },
      ],
    });
  };
}

/** body-parser errors carry an HTTP `status` and a machine-readable `type`. */
function describe(error: unknown): { status: number; type?: string } {
  if (typeof error !== 'object' || error === null) return { status: 500 };
  const { status, type } = error as { status?: unknown; type?: unknown };
  return {
    status: typeof status === 'number' && status >= 400 && status < 600 ? status : 500,
    type: typeof type === 'string' ? type : undefined,
  };
}
