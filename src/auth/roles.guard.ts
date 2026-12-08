import {
  ForbiddenException,
  Inject,
  Injectable,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { McpExecutionContext } from '@nestjs/mcp';
import { AUTH } from '../tokens';
import { callerRole, ROLES_KEY, type AuthConfig, type Role } from './roles';

/**
 * Authorization for MCP primitives marked `@Roles(...)`. It runs on every call, whatever the
 * client was shown in `tools/list`: hiding a tool is convenience, this is the enforcement.
 * A refused tool call reaches the client as a tool error (403 Forbidden).
 */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(AUTH) private readonly auth: AuthConfig,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const allowed = this.reflector.getAllAndOverride<Role[] | undefined>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!allowed) return true;

    const role = callerRole(McpExecutionContext.create(context).getContext(), this.auth);
    if (role && allowed.includes(role)) return true;
    throw new ForbiddenException(`This requires the ${allowed.join(' or ')} role.`);
  }
}
