import {
  BadRequestException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  InvalidInputError,
  LocationNotFoundError,
  UPSTREAM_UNAVAILABLE_MESSAGE,
  UpstreamUnavailableError,
} from '../services/errors';

/**
 * Maps the services' known failures to HTTP exceptions with the same fixed wording as GraphQL.
 * `@nestjs/mcp` turns them into tool errors (`isError: true`) for tools, and into JSON-RPC
 * errors for resources and prompts. Anything else is rethrown and reaches the client only as
 * "Internal server error".
 */
export async function withClientErrors<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof InvalidInputError) throw new BadRequestException(error.message);
    if (error instanceof LocationNotFoundError) throw new NotFoundException(error.message);
    if (error instanceof UpstreamUnavailableError) {
      throw new ServiceUnavailableException(UPSTREAM_UNAVAILABLE_MESSAGE);
    }
    throw error;
  }
}
