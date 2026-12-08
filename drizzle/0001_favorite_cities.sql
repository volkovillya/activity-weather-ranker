CREATE TABLE "favorite_cities" (
	"owner_role" text NOT NULL,
	"location_id" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "favorite_cities_owner_role_location_id_pk" PRIMARY KEY("owner_role","location_id")
);
--> statement-breakpoint
ALTER TABLE "favorite_cities" ADD CONSTRAINT "favorite_cities_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE no action ON UPDATE no action;