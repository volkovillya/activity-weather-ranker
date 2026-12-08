import {
  Inject,
  Injectable,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { AUTH } from '../tokens';
import { roleForKey, type AuthConfig, type RequestWithCaller } from './roles';

/**
 * Authentication for the /mcp HTTP endpoint (applied to its controller): a request must carry
 * `Authorization: Bearer <user or admin key>`, or it is answered 401 before any MCP code runs.
 * The verified role is stored on the request object, never on this (singleton) guard.
 */
@Injectable()
export class ApiKeyGuard implements CanActivate {
  constructor(@Inject(AUTH) private readonly auth: AuthConfig) {}

  canActivate(context: ExecutionContext): boolean {
    const http = context.switchToHttp();
    const request = http.getRequest<Request & RequestWithCaller>();
    const [scheme, key] = (request.headers.authorization ?? '').split(' ');
    const role = scheme === 'Bearer' ? roleForKey(key, this.auth) : null;

    if (!role) {
      http.getResponse<Response>().setHeader('WWW-Authenticate', 'Bearer');
      throw new UnauthorizedException('A valid API key is required: Authorization: Bearer <key>');
    }
    request.caller = { role };
    return true;
  }
}
