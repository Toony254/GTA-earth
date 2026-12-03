# Working on GTA: EARTH

- Run commands from the repository root with Node.js 22.13 or later. Use `npm ci`, `npm run dev`, and `npm run build`. See the [hosting guide](docs/hosting.md) for local preview and GitHub Pages.
- Keep the English and Simplified Chinese READMEs in sync when changing setup, game controls, or map flows. English is the default UI language. The user's language selection is saved in the browser.
- Keep online map and elevation problems explicit in the UI. `?district=offline` starts the bundled fictional demo, and `?map=local` starts with the optional SQLite index. The Monaco import is a separate, browser-readable JSON file. [District asset guide](world-assets/README.md)
- Keep raw PBFs, SQLite indexes, terrain caches, working notes, and machine-specific paths out of published files. Keep data attribution when updating the release asset. [District asset guide](world-assets/README.md#monaco--portier)
- Use `npm test` for regression tests. The Portier driving cases need a local OSM index containing the fixture roads, and the terrain case also needs the Monaco elevation cache.
