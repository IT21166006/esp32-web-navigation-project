CREATE TABLE IF NOT EXISTS nav_trips (
  id serial PRIMARY KEY,
  code text NOT NULL,
  started_at timestamptz NOT NULL,
  ended_at timestamptz,
  stop_started_at timestamptz,
  distance_m integer NOT NULL DEFAULT 0,
  avg_speed_kmh real NOT NULL DEFAULT 0,
  max_speed_kmh real NOT NULL DEFAULT 0,
  point_count integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS nav_trips_code_started_idx
  ON nav_trips (code, started_at);

CREATE UNIQUE INDEX IF NOT EXISTS nav_trips_one_active_idx
  ON nav_trips (code)
  WHERE ended_at IS NULL;

CREATE TABLE IF NOT EXISTS nav_trip_points (
  id serial PRIMARY KEY,
  trip_id integer NOT NULL REFERENCES nav_trips (id) ON DELETE CASCADE,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  lat double precision NOT NULL,
  lng double precision NOT NULL,
  speed_kmh real NOT NULL DEFAULT 0,
  accuracy_m real NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS nav_trip_points_trip_recorded_idx
  ON nav_trip_points (trip_id, recorded_at);
