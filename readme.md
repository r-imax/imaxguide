# IMAX Theatre Database

An open-source directory of IMAX theatres worldwide, live at [143190.xyz](https://143190.xyz/).

## Features

- **[Theatre database](database.html):** every open IMAX theatre, with the source sheet's own columns.
  - Search across names, places, projectors and 70mm films.
  - Filter by region, country, state or province, and city.
  - Tick theatre types, digital projectors and film projectors. Each option shows how many theatres it matches.
  - Quick filters for **1.43:1 Laser** and **70mm film**.
  - Sort by any column, including screen height and width in metres or feet. Theatres with unknown values sort last.
  - The address keeps the current view, so any view can be shared or bookmarked.
  - Export the current results as CSV.
- **[Projector information](projectorinformation/):** the IMAX projection systems explained.
- **Light and dark mode:** follows the device setting, with a toggle button.
- **Old links keep working:** addresses from earlier versions of the site (`/americas.html`, `/regions/asia/#japan`, `?film=yes`, …) forward to the matching database view.

## Where the data comes from

`data/theatres.csv` is a copy of the "Open Theaters" tab of a [community-maintained IMAX spreadsheet](https://docs.google.com/spreadsheets/d/1asNKZ3g5h0r8I99adtetgWralttHixkfRPPWcxc1EyE/htmlview).

A GitHub Actions workflow ([`sync-sheet.yml`](.github/workflows/sync-sheet.yml)) runs [`scripts/sync_sheet.py`](scripts/sync_sheet.py) every day:

1. It downloads the sheet and checks it. It refuses to update if the sheet stops returning CSV, loses a required column, has duplicate theatre names, or drops more than 10% of its rows at once.
2. If anything changed, it opens a pull request listing the added, removed, renamed and updated theatres, merges it, and redeploys the site.

The merged [`data-sync` pull requests](https://github.com/r-imax/imaxguide/pulls?q=is%3Apr+label%3Adata-sync) are the public change log. See [data/readme.md](data/readme.md) for the file format.

## Local development

There's no build step. Serve the folder with any static web server and open it in a browser:

```bash
python3 -m http.server 8000
# then visit http://localhost:8000
```

Useful commands:

```bash
python3 scripts/sync_sheet.py            # pull the latest sheet into data/
python3 scripts/sync_sheet.py --check    # check the committed snapshot (what CI runs)
```

## Project structure

```
imaxguide/
├── index.html                 # Home page
├── database.html              # Theatre database
├── 404.html                   # "Not found" page; forwards old links
├── about/                     # About page
├── projectorinformation/      # Projector information
├── css/                       # shared.css (colours, dark mode), database.css, index.css
├── js/
│   ├── theatre-database.js    # Loads, filters and shows the theatre data
│   └── theme.js               # Light/dark mode and the toggle button
├── data/
│   ├── theatres.csv           # Snapshot of the community sheet
│   └── meta.json              # Source, columns, count and sync time
├── scripts/sync_sheet.py      # Sheet sync and data check
└── .github/workflows/         # deploy.yml (GitHub Pages), sync-sheet.yml (daily sync)
```

## Contributing

- **Theatre data:** corrections and missing theatres belong in the source sheet, not in `data/theatres.csv`, which the sync overwrites. [Open an issue](https://github.com/r-imax/imaxguide/issues) with the details and a source, and we'll pass it on.
- **The website:** bug reports, ideas and pull requests are welcome.

## License

The code and the theatre data are released under the [MIT License](LICENSE).

---

This is an unofficial database maintained by volunteers and isn't affiliated with IMAX Corporation. Theatre details change often, so please check with the theatre before you visit.
