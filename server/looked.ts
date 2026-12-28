import type { EditorDoc } from "../src/editor/model";
import { wordingHints } from "../src/editor/wording";
import { checkCard } from "../src/library/check";

export interface Says {
  says: string;
  /** What stops a question, in the card's `ignoreHints`; what is only missing has none. */
  key?: string;
}
/** What the Check section of the app says about a card, apart from how it comes out. */
export function looked(doc: EditorDoc): Says[] {
  const hints = new Map(wordingHints(doc).map((h) => [h.key, h]));
  return [...checkCard(doc).map(({ text, key }) => ({ says: text, ...(key ? { key } : {}) })), ...[...hints.values()].map((h) => ({ says: `Wording: "${h.was}" is "${h.now}" on real cards.`, key: h.key }))];
}
