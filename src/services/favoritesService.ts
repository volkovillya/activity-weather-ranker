import { desc, eq } from 'drizzle-orm';
import type { Db } from '../db/client';
import { favoriteCities, locations } from '../db/schema';

export interface FavoriteCity {
  name: string;
  country: string | null;
  admin1: string | null;
  /** ISO-8601. */
  savedAt: string;
}

/** Favorite cities, per owner. A location id here always refers to a stored location. */
export function createFavoritesService(db: Db) {
  return {
    /** Idempotent: saving a city that is already a favorite changes nothing. */
    async save(ownerRole: string, locationId: number): Promise<{ alreadySaved: boolean }> {
      const inserted = await db
        .insert(favoriteCities)
        .values({ ownerRole, locationId })
        .onConflictDoNothing()
        .returning({ locationId: favoriteCities.locationId });
      return { alreadySaved: inserted.length === 0 };
    },

    async list(ownerRole: string): Promise<FavoriteCity[]> {
      const rows = await db
        .select({
          name: locations.name,
          country: locations.country,
          admin1: locations.admin1,
          savedAt: favoriteCities.createdAt,
        })
        .from(favoriteCities)
        .innerJoin(locations, eq(favoriteCities.locationId, locations.id))
        .where(eq(favoriteCities.ownerRole, ownerRole))
        .orderBy(desc(favoriteCities.createdAt));
      return rows.map((row) => ({ ...row, savedAt: row.savedAt.toISOString() }));
    },
  };
}

export type FavoritesService = ReturnType<typeof createFavoritesService>;
