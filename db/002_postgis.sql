CREATE EXTENSION IF NOT EXISTS postgis;
ALTER TABLE gps_locations ADD COLUMN IF NOT EXISTS geom geometry(Point,4326) GENERATED ALWAYS AS (ST_SetSRID(ST_MakePoint(lon,lat),4326)) STORED;
CREATE INDEX IF NOT EXISTS gps_geom ON gps_locations USING gist(geom);