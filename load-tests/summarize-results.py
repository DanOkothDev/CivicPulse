#!/usr/bin/env python3
"""Summarize endpoint-tagged k6 JSON output (newline-delimited JSON points)."""

import argparse
import json
import math
import sys
from collections import defaultdict
from pathlib import Path


def percentile(values, percent):
    """Return the nearest-rank percentile (rank = ceil(p * n))."""
    if not values:
        return None
    ordered = sorted(values)
    rank = max(1, math.ceil((percent / 100) * len(ordered)))
    return ordered[rank - 1]


def numeric(value):
    if isinstance(value, bool):
        return float(value)
    if isinstance(value, (int, float)) and math.isfinite(value):
        return float(value)
    return None


def collect(path):
    endpoints = defaultdict(lambda: {
        "requests": 0, "durations": [], "failures": [], "invalid_requests": 0,
        "invalid_durations": 0, "invalid_failures": 0,
    })
    malformed = 0
    ignored = 0
    duplicates = 0
    seen_samples = set()

    with path.open("r", encoding="utf-8") as source:
        for line in source:
            if not line.strip():
                continue
            try:
                point = json.loads(line)
            except json.JSONDecodeError:
                malformed += 1
                continue
            if not isinstance(point, dict) or point.get("type") != "Point":
                ignored += 1
                continue

            data = point.get("data")
            if not isinstance(data, dict):
                ignored += 1
                continue
            tags = data.get("tags")
            if not isinstance(tags, dict):
                ignored += 1
                continue
            endpoint = tags.get("name")
            metric = point.get("metric")
            value = numeric(data.get("value"))
            if not isinstance(endpoint, str) or not endpoint.strip() or value is None:
                ignored += 1
                continue

            if metric not in {"http_reqs", "http_req_duration", "http_req_failed"}:
                ignored += 1
                continue

            # k6 emits one point per sample. Ignore an identical repeated point
            # (for example, when an output stream has been duplicated) while
            # keeping distinct requests with different timestamps or values.
            signature = json.dumps(point, sort_keys=True, separators=(",", ":"))
            if signature in seen_samples:
                duplicates += 1
                continue
            seen_samples.add(signature)
            if metric == "http_reqs":
                if isinstance(data.get("value"), bool) or value <= 0 or not value.is_integer():
                    endpoints[endpoint]["invalid_requests"] += 1
                    continue
                endpoints[endpoint]["requests"] += int(value)
            elif metric == "http_req_duration":
                if isinstance(data.get("value"), bool) or value < 0:
                    endpoints[endpoint]["invalid_durations"] += 1
                    continue
                endpoints[endpoint]["durations"].append(value)
            else:
                if value not in (0.0, 1.0):
                    endpoints[endpoint]["invalid_failures"] += 1
                    continue
                endpoints[endpoint]["failures"].append(value)

    return endpoints, malformed, ignored, duplicates


def format_ms(value):
    return "n/a" if value is None else f"{value:.2f} ms"


def render(endpoints):
    headers = ("Endpoint", "Requests", "Average", "p90", "p95", "Failure rate")
    rows = []
    incomplete = []

    for endpoint in sorted(endpoints):
        samples = endpoints[endpoint]
        durations = samples["durations"]
        failure_values = samples["failures"]
        count = samples["requests"]
        invalid_requests = samples["invalid_requests"]
        invalid_durations = samples["invalid_durations"]
        invalid_failures = samples["invalid_failures"]
        failed_count = sum(failure_values)
        duration_complete = count > 0 and len(durations) == count and invalid_durations == 0
        failure_complete = count > 0 and len(failure_values) == count and invalid_failures == 0
        if failure_complete:
            failure_rate = f"{failed_count / len(failure_values) * 100:.2f}%"
        else:
            failure_rate = "n/a"
        if not duration_complete or not failure_complete or invalid_requests:
            incomplete.append(
                f"{endpoint}: {count} counted requests, {len(durations)} valid duration samples, "
                f"{len(failure_values)} valid failure samples, {invalid_requests} invalid request samples, "
                f"{invalid_durations} invalid duration samples, {invalid_failures} invalid failure samples; "
                "incomplete statistics are shown as n/a"
            )

        rows.append((
            endpoint,
            str(count),
            format_ms(sum(durations) / len(durations) if duration_complete else None),
            format_ms(percentile(durations, 90) if duration_complete else None),
            format_ms(percentile(durations, 95) if duration_complete else None),
            failure_rate,
        ))

    widths = [max(len(headers[index]), *(len(row[index]) for row in rows)) for index in range(len(headers))]
    lines = ["| " + " | ".join(headers[i].ljust(widths[i]) for i in range(len(headers))) + " |"]
    lines.append("| " + " | ".join("-" * width for width in widths) + " |")
    for row in rows:
        lines.append("| " + " | ".join(row[i].ljust(widths[i]) for i in range(len(headers))) + " |")
    if not rows:
        lines.append("No endpoint-tagged HTTP metric samples found.")
    return "\n".join(lines), incomplete


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path, help="k6 newline-delimited JSON output file")
    args = parser.parse_args()

    if not args.input.is_file():
        parser.error(f"input file does not exist: {args.input}")

    endpoints, malformed, ignored, duplicates = collect(args.input)
    report, incomplete = render(endpoints)
    print(report)
    if malformed:
        print(f"Warning: skipped {malformed} malformed JSON line(s).", file=sys.stderr)
    if ignored:
        print(f"Note: ignored {ignored} non-endpoint or non-HTTP metric point(s).", file=sys.stderr)
    if duplicates:
        print(f"Warning: skipped {duplicates} duplicate endpoint metric sample(s).", file=sys.stderr)
    for warning in incomplete:
        print(f"Warning: incomplete metric samples: {warning}.", file=sys.stderr)


if __name__ == "__main__":
    main()
