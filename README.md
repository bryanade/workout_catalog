# Workout Catalog

A personal, offline-first workout app: a reusable catalog of training programs plus a workout tracker.
It is a plain installable web app (PWA) with no build step.

- **Catalog**: programs → workout days → exercises, with supersets/circuits, rep ranges, tempo, RPE, drop sets, cardio, substitutes, notes and tags.
- **Tracker**: log sets as you go. Each exercise shows what you did the last time in *that same slot* of that workout, so the same lift in two programs keeps separate histories.
- **Offline**: everything is stored on the device (IndexedDB) and the app shell is cached by a service worker.
- **Private data**: programs and logs never live in this repository. They stay on the device and, once sync is set up, in the owner's own Google Sheet (see `docs/google-sheets-setup.md`).

## Run it

```
npm run serve   # http://localhost:8080
npm test        # unit tests for the workout logic
```

## Release

Bump `VERSION` in `sw.js` and `APP_VERSION` in `js/views/settings.js`, and keep the `ASSETS` list in `sw.js` in step with the files. GitHub Pages serves the `main` branch.

## Programs file format

Settings → "Add programs from a file" accepts JSON shaped like this (exercise names are matched to existing exercises, ignoring case):

```json
{ "type": "workout-catalog-programs", "programs": [ {
  "name": "Program name", "source": "Trainer", "receivedOn": "2026-01-31", "notes": "",
  "bodyParts": ["Chest"], "equipment": ["Barbell"],
  "workouts": [ { "name": "Day 1", "notes": "", "slots": [
    { "group": "A1", "exercise": "Barbell bench press", "sets": "4", "reps": "8-12", "load": "", "rest": "90s",
      "tempo": "", "rpe": "", "dropSet": false, "notes": "", "substitutes": ["Dumbbell bench press"] } ] } ]
} ] }
```
