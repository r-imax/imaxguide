# Theatre data

Don't edit these files by hand. They're overwritten by the daily sync (`scripts/sync_sheet.py`) from the "Open Theaters" tab of the [community IMAX spreadsheet](https://docs.google.com/spreadsheets/d/1asNKZ3g5h0r8I99adtetgWralttHixkfRPPWcxc1EyE/htmlview). Corrections belong in the sheet: [open an issue](https://github.com/r-imax/imaxguide/issues) with the details and a source.

## `theatres.csv`

One row per open theatre. The columns are the sheet's own, in its order:

| Column | Example |
|---|---|
| Name | `Cineplex Cinemas Yonge Dundas & IMAX` |
| Country | `Canada` |
| City | `Toronto` |
| State/Province/Region | `ON` (blank where the sheet has none) |
| Theater Type | `Laser (1.90:1)`, `15/70 + Laser (1.43:1)`, `Dome (OMNIMAX)` |
| Digital Projector | `Xenon`, `Commercial Laser`, `XT Laser`, `GT Laser`, `Unknown Laser`, `N/A` |
| Film Projector | `N/A`, `GT`, `GT3D`, `SR`, `SR (Single Unit)`, `Unknown` |
| Screen Height in ft / Screen Width in ft | `29.5`, `55.4` (blank if unknown) |
| Screen Height in m / Screen Width in m | `9.0`, `16.9` (blank if unknown) |
| Screen Type | `1.90:1`, `1.43:1`, `Dome` (blank if unknown) |
| Last known 70mm Film | `The Odyssey (2026)` (blank if none) |
| Website | an imax.com theatre page, or `Not on IMAX's Website` |

The sync sorts rows by country, then city, then name (ignoring case), so the diffs in sync pull requests stay small.

## `meta.json`

```json
{
  "source": "https://docs.google.com/spreadsheets/d/…/htmlview",
  "columns": ["Name", "Country", "…"],
  "count": 1867,
  "countries": 86,
  "synced": "2026-12-04T00:17:42Z"
}
```

`synced` is when the data last changed, not when the sync last ran. The homepage, the About page and the database page read the count and the date from this file.

## Checks

`python3 scripts/sync_sheet.py --check` checks the committed files, and the deploy workflow runs it on every push. The sync itself won't write new data if the sheet:
- stops returning CSV,
- loses a required column (`Name`, `Country`, `City`),
- has fewer than 500 rows,
- has a blank or duplicate theatre name,
- drops more than 10% of its theatres in one go.
