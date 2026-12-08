import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Tool, type McpContext } from '@nestjs/mcp';
import {
  acceptedContent,
  createRequestStateCodec,
  inputRequired,
  inputResponse,
  type RequestStateCodec,
} from '@modelcontextprotocol/server';
import { z } from 'zod';
import { callerRole, type AuthConfig, type Role } from '../auth/roles';
import type { FavoritesService } from '../services/favoritesService';
import { normalizeQuery, type LocationService } from '../services/locationService';
import { validateCity } from '../services/rankingService';
import { AUTH, FAVORITES, LOCATION_SERVICE, REQUEST_STATE_KEY } from '../tokens';
import { withClientErrors } from './errors';
import { nullableString } from './weather.tools';

const TOOL = 'save_favorite_city';

/**
 * What the first round hands the client to echo back: signed (HMAC), so the client can read it
 * but not change it, and valid for 2 minutes. It binds the confirmation to this tool, this
 * caller's role and this city, and carries the location already resolved in the first round.
 */
interface ConfirmationState {
  tool: typeof TOOL;
  role: Role;
  city: string;
  locationId: number;
  place: string;
}

/** The form the client shows the person: a single yes/no. */
const ConfirmForm = z.object({
  confirm: z.boolean().describe('Save this city as a favorite?'),
});

const saveOutput = z.object({
  saved: z.boolean().describe('True when the city is (now, or already) a favorite.'),
  alreadySaved: z.boolean().describe('True when it was a favorite before this call.'),
  place: z.string(),
  reason: z
    .enum(['declined', 'cancelled'])
    .optional()
    .describe('Why nothing was saved, when saved is false.'),
});

/**
 * A small write with human confirmation, through MCP elicitation (protocol 2026-07-28 "input
 * required" results). Nothing is written, and nothing is held open, until the person accepts.
 */
@Injectable()
export class FavoritesTools {
  private readonly codec: RequestStateCodec<ConfirmationState> | null;

  constructor(
    @Inject(AUTH) private readonly auth: AuthConfig,
    @Inject(FAVORITES) private readonly favorites: FavoritesService,
    @Inject(LOCATION_SERVICE) private readonly locations: Pick<LocationService, 'resolveLocation'>,
    @Inject(REQUEST_STATE_KEY) requestStateKey: string | null,
  ) {
    this.codec = requestStateKey
      ? createRequestStateCodec<ConfirmationState>({ key: requestStateKey, ttlSeconds: 120 })
      : null;
  }

  @Tool({
    name: TOOL,
    title: 'Save a favorite city',
    description:
      'Saves a city as one of your favorites, after you confirm it. Saving a city that is ' +
      'already a favorite changes nothing.',
    // Strict: a `confirmed: true` argument from the model is rejected, so it cannot skip the
    // question. The answer only ever comes from the client's elicitation response.
    inputSchema: z
      .object({ city: z.string().describe('City or town name, e.g. "Biarritz".') })
      .strict(),
    outputSchema: saveOutput,
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true,
    },
  })
  async saveFavoriteCity({ city }: { city: string }, ctx: McpContext) {
    const role = this.requireRole(ctx);
    if (!this.codec) {
      throw new ServiceUnavailableException('Saving favorites is not configured on this server.');
    }
    const cityKey = await withClientErrors(() =>
      Promise.resolve(normalizeQuery(validateCity(city))),
    );
    const answer = inputResponse(ctx.server.mcpReq.inputResponses, 'confirm');

    // Round 1: resolve the place, then ask. Nothing is written.
    if (answer.kind === 'missing') {
      const location = await withClientErrors(() => this.locations.resolveLocation(city));
      const place = [location.name, location.admin1, location.country].filter(Boolean).join(', ');
      const state = { tool: TOOL, role, city: cityKey, locationId: location.id, place } as const;
      return inputRequired({
        inputRequests: {
          confirm: inputRequired.elicit({
            message: `Save ${place} as a favorite city?`,
            requestedSchema: ConfirmForm,
          }),
        },
        requestState: await this.codec.mint(state),
      });
    }

    // Round 2: the client retried with the person's answer and our signed state.
    const state = await this.verifiedState(ctx);
    if (state.tool !== TOOL || state.role !== role || state.city !== cityKey) {
      throw new BadRequestException('This confirmation belongs to a different request.');
    }
    const accepted = acceptedContent(ctx.server.mcpReq.inputResponses, 'confirm', ConfirmForm);
    if (answer.kind !== 'elicit' || answer.action !== 'accept' || accepted?.confirm !== true) {
      const reason =
        answer.kind === 'elicit' && answer.action === 'cancel' ? 'cancelled' : 'declined';
      return { saved: false, alreadySaved: false, place: state.place, reason } as const;
    }

    // The location validated in round 1, from the signed state: no second geocoding.
    const { alreadySaved } = await this.favorites.save(role, state.locationId);
    return { saved: true, alreadySaved, place: state.place };
  }

  @Tool({
    name: 'list_favorite_cities',
    title: 'Your favorite cities',
    description: 'The cities you saved as favorites, newest first.',
    outputSchema: z.object({
      favorites: z.array(
        z.object({
          name: z.string(),
          country: nullableString(),
          admin1: nullableString(),
          savedAt: z.string(),
        }),
      ),
    }),
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  })
  async listFavoriteCities(_input: unknown, ctx: McpContext) {
    return { favorites: await this.favorites.list(this.requireRole(ctx)) };
  }

  /** Favorites belong to a role, so the caller must have one (an API key, or stdio). */
  private requireRole(ctx: McpContext): Role {
    const role = callerRole(ctx, this.auth);
    if (!role) throw new ForbiddenException('Favorites need an API key.');
    return role;
  }

  /** The state echoed by the client, checked: signature, expiry, shape. */
  private async verifiedState(ctx: McpContext): Promise<ConfirmationState> {
    const raw = ctx.server.mcpReq.requestState<string>();
    try {
      if (typeof raw !== 'string') throw new Error('missing');
      return await this.codec!.verify(raw, ctx.server);
    } catch {
      throw new BadRequestException('The confirmation is missing, expired or invalid. Try again.');
    }
  }
}
