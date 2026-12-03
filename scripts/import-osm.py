#!/usr/bin/env python3
"""Build the GTA Earth SQLite index from a local OpenStreetMap snapshot."""

import argparse
from contextlib import closing
import json
import math
import os
from pathlib import Path
import sqlite3
import sys
import tempfile
import time


DISK_INDEXES = {"dense_file_array", "sparse_file_array"}
WAY_TAGS = {"natural": "water", "waterway": "riverbank", "leisure": "park", "landuse": "grass"}
AMENITIES = {"bank", "atm", "police", "hospital", "clinic", "fuel"}
AEROWAYS = {"aerodrome", "helipad", "runway"}
STREET_NODES = {
    "highway": {"crossing", "traffic_signals", "street_lamp"},
    "natural": {"tree"},
    "amenity": {"bench", "waste_basket"},
    "barrier": {"bollard"},
}
PLACE_TYPES = {"city", "town", "village", "hamlet", "suburb", "neighbourhood", "quarter"}
PLACE_NAMES = ("name", "name:en", "name:zh", "name:ja")
RUNTIME_TAGS = {
    "highway", "building", *WAY_TAGS, "amenity", "shop", "aeroway", "name",
    "oneway", "junction", "width", "layer", "bridge", "tunnel", "building:levels", "height",
    "surface", "lanes", "lane_markings", "lit", "sidewalk", "sidewalk:left", "sidewalk:right", "sidewalk:both",
    "building:material", "building:colour", "roof:shape", "roof:material", "roof:colour",
    "barrier", "crossing", "crossing:markings", "footway", "foot", "access",
}
SCHEMA = """
CREATE TABLE features(id INTEGER PRIMARY KEY, element TEXT NOT NULL);
CREATE VIRTUAL TABLE feature_bounds USING rtree(
    entry_id, min_lon, max_lon, min_lat, max_lat, +feature_id
);
CREATE TABLE places(
    name TEXT COLLATE NOCASE NOT NULL, lat REAL NOT NULL, lon REAL NOT NULL,
    UNIQUE(name COLLATE BINARY, lat, lon)
);
CREATE INDEX place_names ON places(name COLLATE NOCASE);
"""


def status(message):
    print(message, file=sys.stderr, flush=True)


def longitude_ranges(points):
    # Unwrap each segment along the shortest longitude arc. A way may span
    # most of the world even if all its vertices fit in a smaller circular arc.
    previous = minimum = maximum = points[0][1]
    offset = 0
    for _, lon in points:
        delta = lon - previous
        if delta > 180:
            offset -= 360
        elif delta < -180:
            offset += 360
        unwrapped = lon + offset
        minimum = min(minimum, unwrapped)
        maximum = max(maximum, unwrapped)
        previous = lon

    if maximum - minimum >= 360:
        return [(-180, 180)]
    shift = 360 * math.floor((minimum + 180) / 360)
    minimum -= shift
    maximum -= shift
    if maximum > 180:
        return [(minimum, 180), (-180, maximum - 360)]
    if minimum == -180:
        return [(minimum, maximum), (180, 180)]
    if maximum == 180:
        return [(minimum, maximum), (-180, -180)]
    return [(minimum, maximum)]


class Importer:
    def __init__(self, db, batch_size):
        self.db = db
        self.batch_size = batch_size
        self.pending = self.features = self.place_names = self.skipped = self.visited = 0
        self.last_report = time.monotonic()

    def counts(self):
        return (f"{self.features:,} features, {self.place_names:,} place names, "
                f"{self.skipped:,} skipped for invalid or incomplete geometry")

    def checkpoint(self, written=0):
        self.pending += written
        if self.pending >= self.batch_size:
            self.db.commit()
            self.pending = 0
        self.visited += 1
        if self.visited % 16_384 == 0 and time.monotonic() - self.last_report >= 20:
            status(self.counts())
            self.last_report = time.monotonic()

    def add_feature(self, element, points):
        data = json.dumps(element, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
        feature_id = self.db.execute("INSERT INTO features(element) VALUES (?)", (data,)).lastrowid
        min_lat = min(lat for lat, _ in points)
        max_lat = max(lat for lat, _ in points)
        self.db.executemany(
            "INSERT INTO feature_bounds VALUES (NULL, ?, ?, ?, ?, ?)",
            ((west, east, min_lat, max_lat, feature_id) for west, east in longitude_ranges(points)),
        )
        self.features += 1

    def node(self, node):
        tags = node.tags
        is_poi = ("shop" in tags or tags.get("amenity") in AMENITIES or tags.get("aeroway") in AEROWAYS
                  or any(tags.get(key) in values for key, values in STREET_NODES.items()))
        is_place = tags.get("place") in PLACE_TYPES
        if not (is_poi or is_place):
            return
        location = node.location
        if not location.valid():
            self.skipped += 1
            self.checkpoint()
            return
        lat, lon = location.lat, location.lon
        written = 0
        if is_place:
            names = dict.fromkeys((tags.get(key) or "").strip() for key in PLACE_NAMES)
            cursor = self.db.executemany(
                "INSERT INTO places(name, lat, lon) VALUES (?, ?, ?) ON CONFLICT DO NOTHING",
                ((name, lat, lon) for name in names if name),
            )
            self.place_names += cursor.rowcount
            written += cursor.rowcount
        if is_poi:
            kept_tags = {tag.k: tag.v for tag in tags if tag.k in RUNTIME_TAGS}
            self.add_feature({"type": "node", "id": node.id, "tags": kept_tags, "lat": lat, "lon": lon},
                             [(lat, lon)])
            written += 1
        self.checkpoint(written)

    def way(self, way):
        tags = way.tags
        is_road = "highway" in tags
        if not (is_road or "building" in tags or any(tags.get(k) == v for k, v in WAY_TAGS.items())):
            return
        minimum_points = 2 if is_road else 3
        ids, points = [], []
        for node in way.nodes:
            location = node.location
            if not location.valid():
                self.skipped += 1
                self.checkpoint()
                return
            ids.append(node.ref)
            points.append((location.lat, location.lon))
        if len(set(points)) < minimum_points:
            self.skipped += 1
            self.checkpoint()
            return
        kept_tags = {tag.k: tag.v for tag in tags if tag.k in RUNTIME_TAGS}
        self.add_feature({
            "type": "way", "id": way.id, "tags": kept_tags, "nodes": ids,
            "geometry": [{"lat": lat, "lon": lon} for lat, lon in points],
        }, points)
        self.checkpoint(1)


def require_unused_target(target):
    for suffix in ("", "-journal", "-wal", "-shm"):
        path = f"{target}{suffix}"
        if os.path.lexists(path):
            raise FileExistsError(f"Output or SQLite sidecar already exists: {path}")


def import_osm(source, target, index_type, index_dir, batch_size, osmium):
    if not source.is_file():
        raise ValueError(f"Input file does not exist: {source}")
    require_unused_target(target)
    available = set(osmium.index.map_types()) - {"dummy"}
    if index_type not in available:
        raise ValueError(f"Unavailable PyOsmium location index {index_type!r}. "
                         f"Available indexes: {', '.join(sorted(available))}")
    if index_dir is not None and index_type not in DISK_INDEXES:
        raise ValueError("--index-dir requires a file-backed --location-index")

    class Handler(Importer, osmium.SimpleHandler):
        pass

    # Stage on the output filesystem so publication is a single directory operation.
    with tempfile.TemporaryDirectory(prefix=".osm-import-", dir=target.parent) as staging:
        staged_db = Path(staging) / "index.sqlite"
        status(f"Importing {source} with {index_type} (batch size {batch_size:,}).")
        with closing(sqlite3.connect(staged_db)) as db:
            db.executescript("PRAGMA journal_mode=DELETE; PRAGMA cache_size=-32768;" + SCHEMA)
            handler = Handler(db, batch_size)
            filters = [osmium.filter.KeyFilter("place", "shop", "amenity", "aeroway", "highway",
                                               "building", "barrier", *WAY_TAGS)]
            if index_type in DISK_INDEXES:
                with tempfile.TemporaryDirectory(prefix="osm-locations-", dir=index_dir or staging) as scratch:
                    if "," in scratch:
                        raise ValueError("The location index path cannot contain a comma. Set --index-dir.")
                    index_spec = f"{index_type},{Path(scratch) / 'nodes.dat'}"
                    handler.apply_file(str(source), locations=True, idx=index_spec, filters=filters)
            else:
                handler.apply_file(str(source), locations=True, idx=index_type, filters=filters)
            db.execute("PRAGMA user_version=1")
            db.commit()

        require_unused_target(target)
        # Windows rename fails if the destination exists. POSIX rename would
        # replace it, so use an exclusive hard link and let staging cleanup unlink it.
        if os.name == "nt":
            os.rename(staged_db, target)
        else:
            os.link(staged_db, target)
    status(f"Published {target}. {handler.counts()}.")


def main():
    parser = argparse.ArgumentParser(
        description="Stream a local .osm.pbf or .osm snapshot into the GTA Earth SQLite index.",
        epilog="Use a standard snapshot with nodes before ways. Ways missing any node coordinates "
               "are skipped and counted. The source file is kept. Requires PyOsmium (pip install osmium) "
               "and SQLite with RTree enabled.",
    )
    parser.add_argument("source", type=Path, help="input .osm.pbf or .osm snapshot")
    parser.add_argument("target", type=Path, help="new SQLite path in an existing directory")
    parser.add_argument(
        "--location-index", default="dense_file_array",
        help="PyOsmium node location index (default: %(default)s). For planet imports allow about "
             "8 bytes per highest node ID in scratch disk space, plus space for the SQLite output. "
             "The index is memory-mapped. Use sparse_file_array (~16 bytes per stored node) for smaller "
             "extracts with high node IDs, or flex_mem for small extracts that fit in RAM.",
    )
    parser.add_argument("--index-dir", type=Path, help="scratch directory for the temporary disk index (default: beside output)")
    parser.add_argument("--batch-size", type=int, default=50_000,
                        help="commit after this many features or place-name rows (default: %(default)s)")
    args = parser.parse_args()
    if args.batch_size < 1:
        parser.error("--batch-size must be positive")

    try:
        import osmium
    except ModuleNotFoundError as exc:
        if exc.name == "osmium":
            status("PyOsmium is not installed. Run python -m pip install osmium.")
        else:
            status(f"Cannot load PyOsmium: {exc}")
        return 1
    except ImportError as exc:
        status(f"Cannot load PyOsmium: {exc}")
        status("Run the importer on a host where PyOsmium loads, then copy the finished SQLite index.")
        return 1
    try:
        import_osm(args.source.absolute(), args.target.absolute(), args.location_index,
                   args.index_dir.absolute() if args.index_dir is not None else None, args.batch_size, osmium)
    except KeyboardInterrupt:
        status("Import interrupted.")
        return 130
    except (OSError, ValueError, RuntimeError, sqlite3.Error) as exc:
        status(f"Import failed: {exc}")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
