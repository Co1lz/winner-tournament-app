# Winner — Tournament Manager PWA

A pitch-black, minimalist, mobile-first Progressive Web App (PWA) inspired by the **Winner** tournament manager app on iOS. Built with pure vanilla HTML, CSS, and JavaScript — zero external frameworks or build steps.

## Features

- **Pitch-Black iOS Design:** Pure `#000000` / `#0a0a0a` surfaces with crisp white typography and sharp blue (`#3b82f6`) and red (`#ef4444`) accents.
- **League & Knockout Tournaments:** Create and switch between multiple competitions with custom sport types, team names, 3-letter codes, and team colors.
- **Automatic Fixture Generator:** Generates balanced Round-Robin (Single or Home & Away) schedules and Single-Elimination Knockout brackets (with automatic bye handling and live winner progression).
- **Fast Score Entry Modal:** Touch-friendly `+` / `-` steppers, direct numeric input, "Mark Completed" toggle, optional match notes/scorers, and penalty shootout winner selection for drawn knockout ties.
- **Auto-Updating Standings Table:** Real-time calculation of `P, W, D, L, GF, GA, GD, Pts` (3 pts win, 1 draw, 0 loss), sorted by Points → GD → GF with subtle top and bottom zone highlights.
- **Offline & LocalStorage Persistence:** All data saves automatically to `localStorage`, with JSON backup export/import and confirmed data reset in **Settings**.
- **iOS Home Screen Ready:** Includes `manifest.json`, iOS web app meta tags, and a lightweight service worker (`sw.js`).

## Quick Start

Open `index.html` directly in any modern browser, or serve locally:

```bash
python -m http.server 8080
```

Then visit `http://localhost:8080`.

## Project Structure

- `index.html` — Semantic app shell, navigation, views, and modals
- `style.css` — Mobile-first pitch-black theme with CSS variables
- `script.js` — Tournament state, fixture generators, standings engine, and LocalStorage persistence
- `manifest.json` — PWA metadata for Add to Home Screen
- `sw.js` — Lightweight offline cache service worker
- `icons/icon.svg` — App icon
