// Everything the app may count about its use, in one list for the app and the server. What isn't in it can't be sent, and the
// server throws it away. So no text a person wrote can get in: there is no place for one. Values are fixed words, never names,
// texts or numbers from a card. See docs/telemetry.md.

const COMMANDS = [
  // cards
  "new-card", "start-from-real", "open-card", "duplicate-card", "move-card", "delete-card", "copy-image", "save-version", "linked-cards",
  "make-heirloom", "make-study", "make-ally", "make-artifact", "make-prophecy", "make-state", "make-traveller", "make-split-pile", "make-randomizer", "write-randomizer", "make-collage", "top-art", "make-other-side", "link-card", "unlink-card",
  "restore-version", "version-to-card", "rename-version", "delete-version",
  // sets and files
  "new-set", "open-set", "fetch-set", "manage-sets", "rename-set", "duplicate-set", "file-set", "keep-set", "release-set", "sort-set", "check-set", "delete-set", "leave-set",
  "rename-folder", "remove-folder", "open-file", "import-old", "save-set", "save-set-as", "share-set", "export", "print", "recently-deleted",
  // editing
  "undo", "redo", "cut", "copy", "paste", "select-text", "select-all", "bold", "italic", "list", "move-up", "move-down", "delete-text",
  "edit-text", "edit-part", "large-symbols", "line-size", "reset-line", "text-size", "auto-text-size", "reset-text-box", "adjust-text-box",
  "part-size", "reset-part", "move-or-resize", "move-symbols", "reset-symbol", "select-row", "multiplier", "level-symbols",
  "dividing-line", "paragraph", "symbol-coin", "symbol-debt", "symbol-potion", "symbol-vp", "symbol-sun", "symbol-book", "symbol-own", "pick-symbol", "new-symbol",
  "choose-art", "paste-art", "reset-art", "remove-art", "remove-icon", "heirloom-scroll", "study-banner", "traveller-arrow",
  "take-wording", "take-all-wording", "ignore-suggestion", "go-to-issue",
  // backs, colors and defaults
  "back-shadow", "back-dominion", "back-set", "back-own", "back-self", "back-card", "back-none", "back-randomizer", "show-sides", "choose-set-back", "remove-set-back",
  "type-color", "unique-color", "dominion-color", "adjust-color", "keep-color", "cancel-color", "delete-color", "use-defaults",
  // the window
  "zoom-fit", "zoom-to", "zoom-in", "zoom-out", "panes", "cards-pane", "properties-pane", "switch-view", "view-rules", "view-style", "view-print", "view-cloud", "search", "all-preferences-on", "preferences",
  "getting-started", "how-to", "export-guide", "print-guide", "report-problem", "disclosure", "support",
] as const;

/** The menus, by where they open. */
const MENUS = ["file", "edit", "view", "insert", "card", "set", "preferences", "help", "part", "beside-cards", "sets", "folder", "links", "back", "version", "zoom", "color"] as const;

const SETTINGS = [
  "shape", "frame", "corners", "icon", "scroll", "arrow", "copies", "body-size", "bonus-size", "line-spacing", "line-size", "line-align", "large", "space-above", "space-below",
  "part-size", "part-width", "part-place", "corner-kind", "corner-sides", "symbol-heights", "symbol-place", "box-size", "box-place", "art-zoom", "art-place",
  "shadow-text", "shadow-art", "color-mode", "color", "color2", "two-colors", "text-box", "title-ink", "text-ink", "text-shadow", "text-place", "outline",
  "set-icon", "set-heights", "set-credit", "set-copyright", "count-kingdom", "count-victory", "count-landscape", "count-own-type",
  "tune-name", "tune-color", "tune-swatch", "tune-compare", "tune-texture", "tune-grain", "tune-spread", "tune-ink", "tune-edge", "tune-center", "tune-metal", "tune-wide",
] as const;

/** What a setting can become. A number is only `changed`, something of the user's own only `own`. */
const CHOICES = [
  "auto", "own", "changed", "none", "on", "off", "portrait", "landscape", "full-art", "pile-marker", "mat", "top", "middle", "bottom", "center", "left", "text", "large", "value", "times", "same", "apart", "print", "level",
  "single", "split", "dark", "light", "custom", "pale", "black", "white", "half", "edges", "now", "before", "heirloom", "study",
  "action", "treasure", "victory", "reaction", "duration", "reserve", "night", "ruins", "shelter", "curse",
  "event", "landmark", "project", "way", "ally", "trait", "prophecy", "boon", "hex", "state", "artifact",
  "dominion", "intrigue", "seaside", "alchemy", "prosperity", "cornucopia-guilds", "cornucopia", "guilds", "hinterlands", "dark-ages", "adventures", "empires", "nocturne",
  "renaissance", "menagerie", "allies", "plunder", "rising-sun", "arcana", "promo",
] as const;

export const RANGES = ["0", "1", "2-10", "11-25", "26-50", "more"] as const;
export type Range = (typeof RANGES)[number];
export const rangeOf = (n: number): Range => (n <= 0 ? "0" : n === 1 ? "1" : n <= 10 ? "2-10" : n <= 25 ? "11-25" : n <= 50 ? "26-50" : "more");

/** Galleries of up to 6 × 6 (src/app/gallery.ts). */
const TILINGS = ["1x1", "1x2", "1x3", "1x4", "1x5", "1x6", "2x1", "2x2", "2x3", "2x4", "2x5", "2x6", "3x1", "3x2", "3x3", "3x4", "3x5", "3x6",
  "4x1", "4x2", "4x3", "4x4", "4x5", "4x6", "5x1", "5x2", "5x3", "5x4", "5x5", "5x6", "6x1", "6x2", "6x3", "6x4", "6x5", "6x6"] as const;

/** Each event with its values, and for some what more there is to a value. */
export const CATALOG = {
  visit: { value: ["app", "about", "privacy", "share"] },
  view: { value: ["card", "rules", "cards", "style", "print", "cloud"] },
  edit: { value: ["title", "types", "cost", "text", "corner", "credits", "scroll", "icon", "art", "rules"] },
  /** `more`: the menu it was in, or how else it was started. */
  command: { value: COMMANDS, more: [...MENUS, "pane", "key", "button", "search"] },
  by: { value: ["menu", "right-click", "key", "button", "search"] },
  menu: { value: MENUS },
  share: { value: ["open", "copy-gallery", "copy-card", "make-link", "copy-link", "end-link", "copy-set", "add-person", "add-editor", "remove-person", "give-agents", "take-back", "copy-address", "to-export"], more: TILINGS },
  export: { value: ["png", "svg", "pdf", "single", "editable"], more: ["card", "cards", "set"] },
  print: { value: ["sheets", "service", "paper", "copies", "backs", "randomizers"], more: ["letter", "a4", "game", "one", "both", "after", "none", "yes", "no"] },
  setting: { value: SETTINGS, more: CHOICES },
  format: {
    value: ["bold", "italic", "list", "large-symbols", "level-symbols", "size", "move-line", "resize-line", "move-symbol", "move-text-box", "resize-text-box", "text-size", "spacing", "crop-art", "reset"],
    more: ["art", "text", "text-box", "spacing", "corners", "color", "line", "symbol", "back", "shape", "other"],
  },
  own: { value: ["color", "symbol", "icon", "back", "type-color"] },
  art: { value: ["drop", "paste", "file", "link"] },
  file: { value: ["open-set", "open-card", "import-old", "save-set"] },
  help: { value: ["start", "guide", "export-guide", "print-guide", "disclosure", "support", "contribute"] },
  /** The first line is from before the Preferences window; `shortcuts`: the characters for symbols; `defaults`: everything as it was. */
  preference: {
    value: [
      "symbols", "rules", "missing", "types", "wording",
      "shortcuts", "defaults", "coin-cost", "numerals", "quotes", "copyright", "large", "type-colors", "overpay", "asterisk", "treasure", "shadow",
      "type-liaison", "type-omen", "type-looter", "type-fate", "type-doom", "type-reserve", "type-traveller", "type-duration", "type-learning",
      "missing-title", "missing-types", "missing-cost", "missing-text", "missing-art", "missing-credit",
      "check-types", "check-type-order", "check-overpay", "check-asterisk", "check-corners", "check-bonuses", "check-lists", "check-lines", "check-fit", "check-art", "check-twins",
      "wording-symbols", "wording-terms", "wording-capitals", "wording-grammar",
    ],
    more: ["on", "off"],
  },
  /** The open set at the first edit. */
  set: { value: ["cards", "landscapes", "with-art", "own-colors", "type-colors", "own-symbols", "own-icons", "own-backs", "linked", "with-rules", "moved-by-hand", "own-sizes"], more: RANGES },
  library: { value: ["sets", "folders", "cards"], more: RANGES },
  cloud: { value: ["signup", "login", "keep-set", "release-set", "open-shared", "leave-set", "conflict", "quota-full", "pictures-on", "pictures-off"] },
  error: { value: ["draw", "export", "copy", "save", "open-file", "cloud", "other"] },
  /** Once in a visit: how long until then. `finish`: an export, a copied image, a print or a saved file. */
  first: { value: ["edit", "finish"], more: ["under-1m", "1-5m", "5-20m", "longer"] },
} as const satisfies Record<string, { value: readonly string[]; more?: readonly string[] }>;

export type Event = keyof typeof CATALOG;
export type Value<E extends Event> = (typeof CATALOG)[E]["value"][number];
export type More<E extends Event> = (typeof CATALOG)[E] extends { more: readonly (infer M)[] } ? M : never;
export type Command = Value<"command">;
export type Menu = Value<"menu">;
export type Setting = Value<"setting">;
export type Choice = More<"setting">;

const has = (list: readonly string[] | undefined, v: unknown): boolean => typeof v === "string" && !!list?.includes(v);
/** Whether something that arrived is in the catalog. `more` is "" when there is none. */
export function known(event: unknown, value: unknown, more: unknown): boolean {
  if (typeof event !== "string" || !Object.hasOwn(CATALOG, event)) return false;
  const e: { value: readonly string[]; more?: readonly string[] } = CATALOG[event as Event];
  return has(e.value, value) && (more === "" || has(e.more, more));
}

/** What is known about a visit. The country is added by the server. */
export const ABOUT = {
  page: ["app", "about", "privacy", "share"],
  from: ["none", "google", "bing", "duckduckgo", "reddit", "discord", "bgg", "github", "youtube", "other"],
  browser: ["chrome", "edge", "firefox", "safari", "other"],
  system: ["windows", "mac", "linux", "android", "ios", "other"],
  width: ["under-600", "600-899", "900-1399", "1400-up"],
  /** Two letters, or "other". */
  language: null,
  /** The first 7 characters of the commit. */
  version: null,
  account: ["yes", "no"],
  last: ["first", "day", "week", "month", "longer", "unknown"],
  since: ["first", "week", "month", "quarter", "longer", "unknown"],
} as const;
export type AboutField = keyof typeof ABOUT;
export type AboutVisit = { [K in AboutField]: (typeof ABOUT)[K] extends readonly (infer V)[] ? V : string };
export const ABOUT_FIELDS = Object.keys(ABOUT) as AboutField[];

export function knownAbout(field: AboutField, v: unknown): boolean {
  if (field === "language") return typeof v === "string" && /^([a-z]{2}|other)$/.test(v);
  if (field === "version") return typeof v === "string" && /^[0-9a-f]{7}$/.test(v);
  return has(ABOUT[field] as readonly string[], v);
}

/** One counter in a message. `first`: this visit's first message with this event (3), this value of it (2), this `more` (1), or
 *  none of these (0), so that the server can count visits without looking for the others of a visit. */
export type Counted = [event: string, value: string, more: string, times: number, seconds: number, first: 0 | 1 | 2 | 3];
export interface Message {
  v: 1;
  about: AboutVisit;
  counts: Counted[];
}
export const MOST = { counters: 100, messages: 20, bytes: 8000 };
