# Mission Control

Local Command Deck app with a mission-control backend + themed SPA frontend.

## Requirements

- Node.js 20+
- npm

## Install

```bash
npm install
```

## Validate (typecheck + regression suite)

```bash
npm run build
npm test
```

`npm run build` runs TypeScript typechecking and emits `dist/`.

## Run locally

```bash
npm run build
node dist/api.js
```

Then open:

- <http://127.0.0.1:3000/> for the Command Deck UI
- API base: <http://127.0.0.1:3000/api>

## End-to-end Command Deck journey

In the UI, verify this local flow:

1. Create a mission.
2. Edit mission status/metadata.
3. Add a captain log entry and confirm it appears in history.
4. Add a checklist item and toggle completion.
5. Run mission and confirm transition details + persisted state.

The automated suite also covers this journey in `src/test/journey.test.ts`, plus regression checks for legacy projects/tasks behavior.
