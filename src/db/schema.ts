import { jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";

/**
 * One row per pairing code. The web app (phone) writes the live navigation
 * payload here, the ESP32 polls it with the same pairing code.
 */
export const navState = pgTable("nav_state", {
  code: text("code").primaryKey(),
  payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  deviceSeenAt: timestamp("device_seen_at", { withTimezone: true }),
});
