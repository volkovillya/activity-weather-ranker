import { createHash, timingSafeEqual } from 'node:crypto';
import { SetMetadata } from '@nestjs/common';
import type { McpContext } from '@nestjs/mcp';

export type Role = 'user' | 'admin';

/** The two API keys (from the environment) and the role the stdio server runs as. */
export interface AuthConfig {
  userApiKey?: string;
  adminApiKey?: string;
  stdioRole: Role;
}

/** What ApiKeyGuard puts on the HTTP request: the identity of this request, and only this one. */
export interface Caller {
  role: Role;
}
export type RequestWithCaller = { caller?: Caller };

/**
 * Compares SHA-256 digests in constant time: equal-length inputs, so neither the key's length
 * nor how many leading characters match shows in the response time.
 */
function sameKey(given: string, expected: string): boolean {
  const digest = (value: string) => createHash('sha256').update(value).digest();
  return timingSafeEqual(digest(given), digest(expected));
}

/** The role a key grants, or null. A key that is not configured matches nothing. */
export function roleForKey(key: string | undefined, auth: AuthConfig): Role | null {
  if (!key) return null;
  if (auth.adminApiKey && sameKey(key, auth.adminApiKey)) return 'admin';
  if (auth.userApiKey && sameKey(key, auth.userApiKey)) return 'user';
  return null;
}

/**
 * Who is calling an MCP primitive: over stdio, the role the process was started with (the host
 * that launched it is trusted); over HTTP, what ApiKeyGuard verified for this request. Without
 * either (e.g. an in-memory client, which skips HTTP guards) there is no role.
 */
export function callerRole(
  call: Pick<McpContext, 'transport' | 'request'>,
  auth: AuthConfig,
): Role | undefined {
  if (call.transport === 'stdio') return auth.stdioRole;
  return (call.request as RequestWithCaller | undefined)?.caller?.role;
}

export const ROLES_KEY = 'roles';
/** The roles allowed to call a primitive; enforced by RolesGuard. */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);
