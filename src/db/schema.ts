import { sql } from "drizzle-orm";
import {
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  real,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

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

export const navDeviceCommands = pgTable(
  "nav_device_commands",
  {
    id: serial("id").primaryKey(),
    code: text("code").notNull(),
    command: text("command").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
  },
  (table) => [index("nav_device_commands_pending_idx").on(table.code, table.consumedAt, table.createdAt)],
);

export const navTrips = pgTable(
  "nav_trips",
  {
    id: serial("id").primaryKey(),
    code: text("code").notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
    endedAt: timestamp("ended_at", { withTimezone: true }),
    stopStartedAt: timestamp("stop_started_at", { withTimezone: true }),
    distanceM: integer("distance_m").notNull().default(0),
    avgSpeedKmh: real("avg_speed_kmh").notNull().default(0),
    maxSpeedKmh: real("max_speed_kmh").notNull().default(0),
    pointCount: integer("point_count").notNull().default(0),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("nav_trips_code_started_idx").on(table.code, table.startedAt),
    uniqueIndex("nav_trips_one_active_idx").on(table.code).where(sql`${table.endedAt} IS NULL`),
  ],
);

export const navTripPoints = pgTable(
  "nav_trip_points",
  {
    id: serial("id").primaryKey(),
    tripId: integer("trip_id")
      .notNull()
      .references(() => navTrips.id, { onDelete: "cascade" }),
    recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
    lat: doublePrecision("lat").notNull(),
    lng: doublePrecision("lng").notNull(),
    speedKmh: real("speed_kmh").notNull().default(0),
    accuracyM: real("accuracy_m").notNull().default(0),
  },
  (table) => [index("nav_trip_points_trip_recorded_idx").on(table.tripId, table.recordedAt)],
);
