#!/usr/bin/env python3
"""Convert Natural Earth Admin 0 GeoJSON into Atlas paths and land borders."""

import argparse
import json
from collections import defaultdict
from itertools import combinations
from pathlib import Path


ROOT = Path(__file__).resolve().parent.parent
OUTPUT = ROOT / "data/atlas/country-boundaries.json"
VIEW_WIDTH = 960
VIEW_HEIGHT = 548
SIMPLIFY_TOLERANCE = 0.18


def project(lon, lat):
    lam = lon * 3.141592653589793 / 180
    phi = lat * 3.141592653589793 / 180
    phi2 = phi * phi
    phi4 = phi2 * phi2
    phi6 = phi4 * phi2
    x = lam * (0.8707 - 0.131979 * phi2 + phi6 * (-0.013791 + phi2 * (0.003971 * phi2 - 0.001529 * phi4)))
    y = phi * (1.007226 + phi2 * (0.015085 + phi4 * (-0.044475 + 0.028874 * phi2 - 0.005916 * phi4)))
    return 480 + x * 172, 274 - y * 172


def point_segment_distance(point, start, end):
    dx, dy = end[0] - start[0], end[1] - start[1]
    if dx == 0 and dy == 0:
        return ((point[0] - start[0]) ** 2 + (point[1] - start[1]) ** 2) ** 0.5
    ratio = max(0, min(1, ((point[0] - start[0]) * dx + (point[1] - start[1]) * dy) / (dx * dx + dy * dy)))
    nearest = (start[0] + ratio * dx, start[1] + ratio * dy)
    return ((point[0] - nearest[0]) ** 2 + (point[1] - nearest[1]) ** 2) ** 0.5


def simplify_line(points):
    if len(points) <= 2:
        return points
    keep = {0, len(points) - 1}
    stack = [(0, len(points) - 1)]
    while stack:
        first, last = stack.pop()
        farthest = max(
            range(first + 1, last),
            key=lambda index: point_segment_distance(points[index], points[first], points[last]),
            default=None,
        )
        if farthest is not None and point_segment_distance(points[farthest], points[first], points[last]) > SIMPLIFY_TOLERANCE:
            keep.add(farthest)
            stack.extend(((first, farthest), (farthest, last)))
    return [points[index] for index in sorted(keep)]


def simplify_ring(coordinates):
    points = [project(lon, lat) for lon, lat, *_ in coordinates]
    if len(points) > 1 and points[0] == points[-1]:
        points.pop()
    if len(points) < 4:
        return points
    farthest = max(range(1, len(points)), key=lambda index: point_segment_distance(points[index], points[0], points[0]))
    first = simplify_line(points[:farthest + 1])
    second = simplify_line(points[farthest:] + [points[0]])
    result = first + second[1:-1]
    return result if len(result) >= 3 else points[:3]


def geometry_path(geometry):
    if not geometry:
        return ""
    kind = geometry.get("type")
    polygons = [geometry.get("coordinates", [])] if kind == "Polygon" else geometry.get("coordinates", []) if kind == "MultiPolygon" else []
    commands = []
    for polygon in polygons:
        for ring in polygon:
            points = simplify_ring(ring)
            if len(points) < 3:
                continue
            commands.append("M" + " L".join(f"{x:.1f},{y:.1f}" for x, y in points) + " Z")
    return " ".join(commands)


def country_code(properties):
    code = str(properties.get("ISO_A3") or "").strip()
    name = str(properties.get("NAME_EN") or properties.get("ADMIN") or properties.get("NAME") or "").strip()
    if code == "-99":
        code = {"france": "FRA", "norway": "NOR", "kosovo": "XKX"}.get(name.casefold(), "")
    return code, name


def land_borders(features, included_codes):
    edges = defaultdict(set)
    for feature in features:
        code, _ = country_code(feature.get("properties") or {})
        if code not in included_codes:
            continue
        geometry = feature.get("geometry") or {}
        kind = geometry.get("type")
        polygons = [geometry.get("coordinates", [])] if kind == "Polygon" else geometry.get("coordinates", []) if kind == "MultiPolygon" else []
        for polygon in polygons:
            for ring in polygon:
                for start, end in zip(ring, ring[1:]):
                    a = tuple(round(value, 6) for value in start[:2])
                    b = tuple(round(value, 6) for value in end[:2])
                    if a != b:
                        edges[tuple(sorted((a, b)))].add(code)
    neighbors = {code: set() for code in included_codes}
    for owners in edges.values():
        for first, second in combinations(sorted(owners), 2):
            neighbors[first].add(second)
            neighbors[second].add(first)
    return neighbors


def convert(source):
    features = json.loads(source.read_text(encoding="utf-8"))["features"]
    countries = []
    seen_codes = set()
    for feature in features:
        properties = feature.get("properties") or {}
        code, name = country_code(properties)
        if not code or code == "-99" or code in seen_codes or not name:
            continue
        path = geometry_path(feature.get("geometry"))
        if not path:
            continue
        countries.append({"code": code, "name": name, "path": path})
        seen_codes.add(code)

    neighbors = land_borders(features, seen_codes)
    for country in countries:
        country["neighbors"] = sorted(neighbors[country["code"]])
    countries.sort(key=lambda country: country["name"].casefold())
    return {
        "projection": "Natural Earth 1",
        "source": "Natural Earth 1:10m Admin 0 Countries (public domain)",
        "viewBox": [0, 0, VIEW_WIDTH, VIEW_HEIGHT],
        "countries": countries,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help="Natural Earth ne_10m_admin_0_countries.geojson")
    args = parser.parse_args()
    data = convert(args.source)
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text(json.dumps(data, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"Wrote {len(data['countries'])} country boundaries to {OUTPUT}")


if __name__ == "__main__":
    main()
