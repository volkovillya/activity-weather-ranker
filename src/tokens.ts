/**
 * DI tokens for the shared providers. The services are plain objects built by factories, not
 * classes, so Nest injects them by these tokens (`@Inject(RANKING_SERVICE)`). Kept in their own
 * file so feature modules can import them without importing `app.module.ts` (an import cycle).
 */
export const LOGGER = Symbol('LOGGER');
export const RANKING_SERVICE = Symbol('RANKING_SERVICE');
export const LOCATION_SERVICE = Symbol('LOCATION_SERVICE');
export const AUTH = Symbol('AUTH');
export const CACHE_STATS = Symbol('CACHE_STATS');
export const AI_CONFIG = Symbol('AI_CONFIG');
export const CHAT_MODEL = Symbol('CHAT_MODEL');
export const FAVORITES = Symbol('FAVORITES');
export const REQUEST_STATE_KEY = Symbol('REQUEST_STATE_KEY');
