#!/usr/bin/env python3
"""Sync theatre data from the community Google Sheet into data/theatres.csv.

Downloads the "Open Theaters" tab as CSV, sanity-checks it, writes a
normalised, stably sorted copy into the repo, and writes a Markdown summary
of what changed (for the sync pull request body).

Only the standard library is used so CI needs no installs.

Usage:
    python scripts/sync_sheet.py                  # download and update
    python scripts/sync_sheet.py --input file.csv # use a local file instead
    python scripts/sync_sheet.py --summary out.md # also write a change summary
    python scripts/sync_sheet.py --check          # only check data/theatres.csv

Exit codes: 0 = no changes, 1 = error (nothing written), 2 = data updated.
"""

import argparse
import csv
import io
import json
import sys
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

SHEET_ID = "1asNKZ3g5h0r8I99adtetgWralttHixkfRPPWcxc1EyE"
SHEET_GID = "2013149540"  # "Open Theaters" tab
EXPORT_URL = f"https://docs.google.com/spreadsheets/d/{SHEET_ID}/export?format=csv&gid={SHEET_GID}"
SOURCE_URL = f"https://docs.google.com/spreadsheets/d/{SHEET_ID}/htmlview"

REPO_ROOT = Path(__file__).resolve().parent.parent
DATA_FILE = REPO_ROOT / "data" / "theatres.csv"
META_FILE = REPO_ROOT / "data" / "meta.json"

KEY_COLUMN = "Name"
REQUIRED_COLUMNS = ["Name", "Country", "City"]
MIN_ROWS = 500           # the sheet has ~1850; far fewer means something broke
MAX_SHRINK_RATIO = 0.10  # refuse to drop more than 10% of theatres in one sync
MAX_LISTED_CHANGES = 100  # keep the PR body readable

EXIT_NO_CHANGE, EXIT_ERROR, EXIT_CHANGED = 0, 1, 2


class SyncError(Exception):
    pass


def download(url):
    req = urllib.request.Request(url, headers={"User-Agent": "imaxguide-sheet-sync"})
    with urllib.request.urlopen(req, timeout=60) as resp:
        content_type = resp.headers.get("Content-Type", "")
        body = resp.read().decode("utf-8-sig")
    if "text/csv" not in content_type and body.lstrip().startswith("<"):
        raise SyncError(f"Expected CSV but got {content_type or 'HTML'} - is the sheet still public?")
    return body


def parse(text):
    reader = csv.reader(io.StringIO(text))
    try:
        header = [h.strip() for h in next(reader)]
    except StopIteration:
        raise SyncError("Sheet is empty")

    missing = [c for c in REQUIRED_COLUMNS if c not in header]
    if missing:
        raise SyncError(f"Sheet is missing required columns: {', '.join(missing)}")
    if len(set(header)) != len(header) or "" in header:
        raise SyncError(f"Sheet has blank or duplicate column headers: {header}")

    rows = []
    for line_no, values in enumerate(reader, start=2):
        values = [v.strip() for v in values]
        if not any(values):
            continue
        if len(values) != len(header):
            raise SyncError(f"Row {line_no} has {len(values)} fields, expected {len(header)}")
        rows.append(dict(zip(header, values)))
    return header, rows


def check(header, rows, previous):
    if len(rows) < MIN_ROWS:
        raise SyncError(f"Only {len(rows)} rows downloaded (minimum {MIN_ROWS})")

    seen = {}
    for row in rows:
        key = row[KEY_COLUMN]
        if not key:
            raise SyncError(f"A row has a blank {KEY_COLUMN!r}: {row}")
        if key in seen:
            raise SyncError(f"Duplicate {KEY_COLUMN!r}: {key!r}")
        seen[key] = row

    if previous:
        _, old_rows = previous
        if len(rows) < len(old_rows) * (1 - MAX_SHRINK_RATIO):
            raise SyncError(
                f"Row count dropped from {len(old_rows)} to {len(rows)} "
                f"(more than {MAX_SHRINK_RATIO:.0%}); refusing to sync"
            )


def sort_key(row):
    return (row["Country"].casefold(), row["City"].casefold(), row["Name"].casefold())


def to_csv(header, rows):
    out = io.StringIO()
    writer = csv.DictWriter(out, fieldnames=header, lineterminator="\n")
    writer.writeheader()
    writer.writerows(sorted(rows, key=sort_key))
    return out.getvalue()


def load_previous():
    if not DATA_FILE.exists():
        return None
    return parse(DATA_FILE.read_text(encoding="utf-8"))


def diff(previous, header, rows):
    """Return (added, removed, renamed, changed, column_changes)."""
    old_header, old_rows = previous if previous else ([], [])
    old = {r[KEY_COLUMN]: r for r in old_rows}
    new = {r[KEY_COLUMN]: r for r in rows}

    added = [new[k] for k in new if k not in old]
    removed = [old[k] for k in old if k not in new]

    # A theatre whose name changed but whose IMAX page stayed the same is a rename.
    renamed = []
    removed_by_site = {r.get("Website"): r for r in removed if r.get("Website", "").startswith("http")}
    for row in list(added):
        before = removed_by_site.pop(row.get("Website"), None) if row.get("Website", "").startswith("http") else None
        if before:
            added.remove(row)
            removed.remove(before)
            renamed.append((before, row))

    shared_cols = [c for c in header if c in old_header]
    changed = []
    pairs = [(old[k], new[k]) for k in new if k in old] + renamed
    for before, after in pairs:
        fields = [(c, before[c], after[c]) for c in shared_cols if c != KEY_COLUMN and before[c] != after[c]]
        if fields:
            changed.append((after, fields))

    column_changes = {
        "added": [c for c in header if c not in old_header] if previous else [],
        "removed": [c for c in old_header if c not in header],
    }
    return added, removed, renamed, changed, column_changes


def label(row):
    place = ", ".join(p for p in (row.get("City"), row.get("Country")) if p)
    return f"**{row[KEY_COLUMN]}** ({place})" if place else f"**{row[KEY_COLUMN]}**"


def show(value):
    return f"`{value}`" if value else "_blank_"


def summarise(previous, header, rows, changes):
    added, removed, renamed, changed, column_changes = changes
    old_count = len(previous[1]) if previous else 0
    lines = [
        f"Synced from the [community IMAX sheet]({SOURCE_URL}).",
        "",
        f"**{old_count} → {len(rows)} theatres** · "
        f"{len(added)} added · {len(removed)} removed · {len(renamed)} renamed · {len(changed)} updated",
    ]

    def section(title, items):
        if not items:
            return
        lines.extend(["", f"### {title}", ""])
        lines.extend(items[:MAX_LISTED_CHANGES])
        if len(items) > MAX_LISTED_CHANGES:
            lines.append(f"- …and {len(items) - MAX_LISTED_CHANGES} more (see the diff)")

    if column_changes["added"] or column_changes["removed"]:
        cols = [f"- Added column {show(c)}" for c in column_changes["added"]]
        cols += [f"- Removed column {show(c)}" for c in column_changes["removed"]]
        section("Columns", cols)
    section("Added", [f"- {label(r)}" for r in sorted(added, key=sort_key)])
    section("Removed", [f"- {label(r)}" for r in sorted(removed, key=sort_key)])
    section("Renamed", [f"- {show(b[KEY_COLUMN])} → {label(a)}" for b, a in renamed])
    section("Updated", [
        f"- {label(row)}: " + "; ".join(f"{col} {show(b)} → {show(a)}" for col, b, a in fields)
        for row, fields in sorted(changed, key=lambda c: sort_key(c[0]))
    ])
    return "\n".join(lines) + "\n"


def check_committed():
    """Check the committed snapshot the site reads (used by the deploy workflow)."""
    try:
        text = DATA_FILE.read_text(encoding="utf-8")
        header, rows = parse(text)
        check(header, rows, None)
        if text != to_csv(header, rows):
            raise SyncError(f"{DATA_FILE.name} isn't in the sorted form the sync writes")
        meta = json.loads(META_FILE.read_text(encoding="utf-8"))
        if meta.get("count") != len(rows) or meta.get("columns") != header:
            raise SyncError(f"{META_FILE.name} doesn't match {DATA_FILE.name}")
    except (SyncError, OSError, ValueError) as exc:
        print(f"❌ {exc}", file=sys.stderr)
        return EXIT_ERROR
    print(f"✅ {DATA_FILE.name}: {len(rows)} theatres, {len(header)} columns")
    return EXIT_NO_CHANGE


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--input", type=Path, help="read this CSV instead of downloading the sheet")
    parser.add_argument("--summary", type=Path, help="write a Markdown change summary here")
    parser.add_argument("--check", action="store_true",
                        help="check the committed data/theatres.csv and meta.json, change nothing")
    args = parser.parse_args()

    if args.check:
        return check_committed()

    try:
        text = args.input.read_text(encoding="utf-8-sig") if args.input else download(EXPORT_URL)
        header, rows = parse(text)
        previous = load_previous()
        check(header, rows, previous)
    except (SyncError, OSError, UnicodeDecodeError) as exc:
        print(f"❌ Sync failed, nothing written: {exc}", file=sys.stderr)
        return EXIT_ERROR

    new_csv = to_csv(header, rows)
    if DATA_FILE.exists() and DATA_FILE.read_text(encoding="utf-8") == new_csv:
        print(f"✅ No changes ({len(rows)} theatres)")
        return EXIT_NO_CHANGE

    changes = diff(previous, header, rows)
    summary = summarise(previous, header, rows, changes)

    DATA_FILE.parent.mkdir(parents=True, exist_ok=True)
    DATA_FILE.write_text(new_csv, encoding="utf-8")
    META_FILE.write_text(json.dumps({
        "source": SOURCE_URL,
        "columns": header,
        "count": len(rows),
        "countries": len({row["Country"] for row in rows if row["Country"]}),
        "synced": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
    }, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    if args.summary:
        args.summary.write_text(summary, encoding="utf-8")

    print(summary)
    return EXIT_CHANGED


if __name__ == "__main__":
    sys.exit(main())
