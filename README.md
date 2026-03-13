# Stripes of Origin Prototype

This repository now contains the first runnable slice of the `Stripes of Origin` build spec:

- a browser-based particle renderer;
- the installation state machine (`IDLE`, `PRESENCE`, `IDENTITY_PENDING`, `REVEAL`, `DISPLAY`, `RESET`);
- a seeded participant roster with 10 local profiles;
- pre-generated local stripe assets;
- a local tracking layer that now attempts browser camera tracking first and falls back to pointer input if camera access is unavailable;
- a reveal mode that expands a mirrored circle field toward fullscreen, then resolves into a fullscreen warming-stripe composition made only of circles, freezes tracking during the reveal/display, and holds the finished diagram for 5 seconds.

## Run locally

1. Make sure Node.js is installed.
2. From this folder, run `node server.mjs`.
3. If you prefer the package script and your shell allows it, `npm.cmd start` works too.
4. Open `http://127.0.0.1:4173` for the artwork display.
5. Open `http://127.0.0.1:4173/enroll.html` for the phone enrollment flow.
6. To test on a phone, keep the server running and use the LAN URL printed in the terminal, as long as the phone and event machine are on the same local network.

## Current interaction model

- Open the page and allow camera access when prompted to use live motion tracking.
- If camera access is unavailable, move the pointer across the main canvas to simulate tracked presence.
- Open the phone enrollment flow and confirm a guest claim, or use the operator fallback roster.
- Wait for the state machine to reach `IDENTITY_PENDING`.
- The artwork runtime polls the local machine for pending phone claims and binds them automatically when available.
- The particle field resolves toward that participant's stripe asset and then resets automatically.

The current build still uses the manual roster as the working prototype path. The active implementation shift is toward event-only pre-consent, with QR enrollment at entry and automatic local verification at the artwork.

## Project layout

- `index.html`: shell for the renderer and control panel
- `app/renderer`: particle system and drawing logic
- `app/services`: config, data loading, stripe caching, and state machine
- `app/tracking`: stub tracking service
- `app/ui`: participant selection and runtime panel
- `config/default.json`: timing and particle tuning
- `data/participants.json`: seeded local participant profiles
- `assets/stripes`: local placeholder warming stripe assets

## Current workplan

1. Replace click-to-select as the primary flow with an event enrollment and consent model.
2. Add a QR-driven entry flow that captures consent, participant details, and an event-local verification template.
3. Add an identity service in the artwork runtime so a reveal can be triggered by a verified, pre-consented guest instead of a roster click.
4. Keep the manual roster as an operator fallback while event mode is being tuned.
5. Add event cleanup so consent records and verification templates can be deleted after the party.
