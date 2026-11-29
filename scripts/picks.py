#!/usr/bin/env python3
"""17Lands pick order of one draft event, from the 17Lands Public Dataset (CC BY 4.0).

Reads the raw draft_data archive of the event (one row per pick: pack_number, pick_number from 0, the card taken in
pick and, in Pick Two Draft, a second one in pick_2) and writes, per 17Lands card name:

- picks: how many times the card was taken;
- ata: its average taken at, the mean pick number counted from 1 (1 = first pick of a pack), two decimals.
  Lower = picked earlier.

Basic lands are left out. Every card taken at least once has an entry: readers apply their own floor.

Usage: uv run --with duckdb python scripts/picks.py --event FDN --format PremierDraft --out fdn.json
       [--archive <local .csv.gz>]   (otherwise downloaded to a temporary file and deleted)
Output: {event, format, asOf, picks, cards: {<name>: {picks, ata}}}
asOf is the archive's Last-Modified date in UTC.
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import sys
import tempfile
from pathlib import Path

from winrates import BASICS, download, plain_csv, quote

DRAFT_URL = "https://data.17landscapes.com/analysis_data/draft_data/draft_data_public.{event}.{format}.csv.gz"

# Times taken and the sum of the 1-based pick numbers, per card name.
Tally = tuple[int, int]


def picks_from_draft_data(path: Path) -> dict[str, Tally]:
    """One pass over a raw archive: (times taken, sum of pick_number + 1) per card name, from pick and pick_2."""
    import duckdb

    connection = duckdb.connect()
    connection.execute(f"SET memory_limit='{os.environ.get('DUCKDB_MEMORY_LIMIT', '3GB')}'")
    connection.execute("SET threads=4")
    source = f"read_csv_auto({quote(str(path)).replace(chr(34), chr(39))}, header=true, sample_size=1000)"
    present = {row[0] for row in connection.execute(f"DESCRIBE SELECT * FROM {source}").fetchall()}
    taken = [column for column in ("pick", "pick_2") if column in present]
    union = " UNION ALL ".join(f"SELECT {quote(column)}::VARCHAR AS name, pick_number::BIGINT + 1 AS pos FROM {source}" for column in taken)
    rows = connection.execute(
        f"SELECT name, COUNT(*)::BIGINT, SUM(pos)::BIGINT FROM ({union}) WHERE name IS NOT NULL AND name <> '' GROUP BY name").fetchall()
    return {name: (int(count), int(total)) for name, count, total in rows}


def summarize(tallies: dict[str, Tally]) -> dict:
    """The output without its event, format and date: picks (every card taken, basics left out) and cards."""
    cards = {name: {"picks": count, "ata": round(total / count, 2)}
             for name, (count, total) in sorted(tallies.items()) if count and name not in BASICS}
    return {"picks": sum(card["picks"] for card in cards.values()), "cards": cards}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--event", required=True)
    parser.add_argument("--format", default="PremierDraft")
    parser.add_argument("--out", required=True)
    parser.add_argument("--archive", help="a local copy of the archive (its mtime is the asOf date)")
    args = parser.parse_args()

    with tempfile.TemporaryDirectory(prefix="cubewarden-17lands-") as tmp:
        if args.archive:
            archive = Path(args.archive)
            as_of = dt.datetime.fromtimestamp(archive.stat().st_mtime, dt.timezone.utc).date().isoformat()
        else:
            # DuckDB picks the decompression from the extension: keep .csv.gz.
            archive = Path(tmp) / f"{args.event}.{args.format}.draft.csv.gz"
            as_of = download(DRAFT_URL.format(event=args.event, format=args.format), archive)
        tallies = picks_from_draft_data(plain_csv(archive, Path(tmp)))
    payload = {"event": args.event, "format": args.format, "asOf": as_of, **summarize(tallies)}
    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"{args.event} {args.format}: {payload['picks']} picks, {len(payload['cards'])} cards, as of {as_of}", file=sys.stderr)


if __name__ == "__main__":
    main()
