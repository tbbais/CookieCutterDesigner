# Contributing

Thanks for helping out. Keep changes small and focused.

## Setup

```bash
npm install
npm run dev
```

## Before you open a pull request

- `npm run test`, `npm run typecheck` and `npm run build` must pass.
- Add or update tests for logic that is not trivial (geometry, shape editing, batch and export files, project files, settings, warnings, image tracing).
- Keep `src/geometry/` free of React and three.js. It must stay pure and testable.
- UI text goes in both dictionaries in `src/i18n/dictionaries.ts` (nl and en). Keep it short and avoid em-dashes.
- Pure logic lives outside components: `src/shapes/` (presets, custom shapes, SVG import, project file), `src/export/` and helpers such as `src/ui/history.ts` and `src/ui/editorView.ts`. Components in `src/ui/` stay thin.
- New warnings go in `src/geometry/warnings.ts` (`Warning` or `ModeWarning`), with texts in both dictionaries and a sample in `tests/warningText.test.ts`.
- All units are millimetres. Code and identifiers are in English.

## Ideas

New printer profiles and shape presets are the easiest contributions, see the README for how to add them.

## License

By contributing you agree that your work is released under the MIT license.
