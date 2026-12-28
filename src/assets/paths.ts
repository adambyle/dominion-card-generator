// Where the app's files are. Relative to the page in the build, so it runs from any folder of a site
// (https://name.example/ or https://example.org/cards/).

// the server has some of this code too, and no Vite
const base = import.meta.env?.BASE_URL ?? "/";
export const ASSET_BASE = `${base}assets`;
export const FONT_BASE = `${base}fonts`;
