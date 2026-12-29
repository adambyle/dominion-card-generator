// Card text markup → blocks. Compatible with the dominion-randomizer's card data:
//
//   **bold**  *italic*          newline = new paragraph     --- on its own line = divider
//   {coin:+2} {coin:+} {cost:5} {cost:}   coin (with an optional sign and number)
//   {vp:1} {vp:+2} {vp:-1} {vp:}          VP shield (number set in bold before it)
//   {debt:4} {debt:+2} {debt:}            debt hexagon
//   {potion}  {sun} {sun:+}  {book}       potion flask, Rising Sun symbol, Arcana's Book
//   {card:Name}                           a card name (plain text)
//   {br}                                  forced line break inside a paragraph (no paragraph gap)
//   > text                                a line of a list: consecutive ones form one block, set
//                                         flush left and centered as a whole (Ironworks)
//
// A line that is only {cost:N} or {vp:N} is a big symbol (Treasure / Victory value).
// A line whose text is all bold, or a lone "+coin", is a "vanilla" line (+1 Card, +$2), set larger.

/** A symbol of the user's own: "own:" and the id of its picture in the library. */
export type OwnSym = `own:${string}`;
export type Sym = "coin" | "vp" | "debt" | "potion" | "sun" | "book" | OwnSym;
export const isOwnSym = (s: string): s is OwnSym => s.startsWith("own:");
/** The symbols with a number inside. The app adds the open set's own ones; it only decides where the caret can
 *  go: a number that is there is always drawn. */
export const numbered = new Set<Sym>(["coin", "debt"]);

export interface TextRun {
  kind: "text";
  text: string;
  bold: boolean;
  italic: boolean;
  /** Editor: index of the first character in the element's content (one index per character). */
  src?: number;
}

export interface SymRun {
  kind: "sym";
  sym: Sym;
  /** "+", "-" or "" */
  sign: string;
  /** The number inside / before the symbol, may be "" */
  value: string;
  /** A number inside a VP, Potion, Sun or Book, which no real card has. */
  inside?: string;
  bold: boolean;
  italic: boolean;
  /** Editor: index of the symbol, of its folded sign ("+"), and of its folded number (VP). */
  src?: number;
  signSrc?: number;
  valueSrc?: number;
}

export interface BreakRun {
  kind: "break";
  src?: number;
}

export type Run = TextRun | SymRun | BreakRun;

/** One symbol of a big value line (Treasure / Victory values): number inside or (VP) before it. "num" is a
 *  number by itself, such as the one in front of a Potion. */
export interface BigPart {
  sym: Sym | "num";
  value: string;
  /** As in SymRun. */
  inside?: string;
  src?: number;
  valueSrc?: number;
}

/** Extra space above / below a block (proof px), set in the editor. */
export interface Margins {
  mt?: number;
  mb?: number;
  /** The block's size compared to the automatic one (a divider's length). */
  k?: number;
  /** Its lettering, by hand; absent = as the card has it. */
  ink?: "black" | "white";
}

export type Block = Margins & (
  | { kind: "divider" }
  | { kind: "big"; parts: BigPart[] }
  | { kind: "para"; runs: Run[]; vanilla: boolean; /** Lines share a left edge; the block is centered. */ align?: "left" }
);

const TOKEN = /^\{(\w+)(?::([^}]*))?\}/;

function parseToken(name: string, arg: string | undefined, bold: boolean, italic: boolean): Run {
  const a = arg ?? "";
  const m = /^([+-]?)(.*)$/.exec(a)!;
  const sign = m[1] ?? "";
  const value = m[2] ?? "";
  switch (name) {
    case "coin":
    case "cost":
      return { kind: "sym", sym: "coin", sign, value, bold, italic };
    case "vp":
      return { kind: "sym", sym: "vp", sign, value, bold, italic };
    case "debt":
      return { kind: "sym", sym: "debt", sign, value, bold, italic };
    case "potion":
      return { kind: "sym", sym: "potion", sign, value, bold, italic };
    case "sun":
      return { kind: "sym", sym: "sun", sign, value, bold, italic };
    case "book":
      return { kind: "sym", sym: "book", sign, value, bold, italic };
    case "card":
      return { kind: "text", text: a, bold, italic };
    case "br":
      return { kind: "break" };
    default:
      return { kind: "text", text: `{${name}${arg !== undefined ? `:${arg}` : ""}}`, bold, italic };
  }
}

/** Parses one line (paragraph) of markup into runs. */
export function parseRuns(line: string): Run[] {
  const runs: Run[] = [];
  let bold = false;
  let italic = false;
  let buf = "";
  const flush = () => {
    if (buf) runs.push({ kind: "text", text: buf, bold, italic });
    buf = "";
  };
  for (let i = 0; i < line.length; ) {
    if (line.startsWith("**", i)) {
      flush();
      bold = !bold;
      i += 2;
    } else if (line[i] === "*") {
      flush();
      italic = !italic;
      i += 1;
    } else if (line[i] === "{") {
      const m = TOKEN.exec(line.slice(i));
      if (m) {
        flush();
        runs.push(parseToken(m[1]!, m[2], bold, italic));
        i += m[0].length;
      } else {
        buf += line[i++];
      }
    } else {
      buf += line[i++];
    }
  }
  flush();
  // merge adjacent text runs with the same style (e.g. after {card:X})
  const merged: Run[] = [];
  for (const r of runs) {
    const prev = merged[merged.length - 1];
    if (prev && prev.kind === "text" && r.kind === "text" && prev.bold === r.bold && prev.italic === r.italic) {
      prev.text += r.text;
    } else merged.push({ ...r });
  }
  // typographic quotes, as printed (player’s, “Name”)
  let before = "";
  for (const r of merged) {
    if (r.kind !== "text") {
      before = "x";
      continue;
    }
    r.text = smartQuotes(r.text, before);
    before = r.text.slice(-1);
  }
  return merged;
}

/** Straight quotes → curly ones; `before` is the character preceding the text. */
export function smartQuotes(text: string, before = ""): string {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    const prev = i > 0 ? text[i - 1]! : before;
    const opening = prev === "" || /[\s([{—-]/.test(prev);
    if (c === "'") out += opening ? "‘" : "’";
    else if (c === '"') out += opening ? "“" : "”";
    else out += c;
  }
  return out;
}

export function isVanilla(runs: Run[]): boolean {
  const texts = runs.filter((r): r is TextRun => r.kind === "text" && r.text.trim() !== "");
  const syms = runs.filter((r): r is SymRun => r.kind === "sym");
  if (texts.length === 0) {
    // a lone "+coin" / "+debt" line
    return syms.length === 1 && syms[0]!.sign === "+";
  }
  return texts.every((r) => r.bold) && syms.every((s) => s.sign === "+" || s.bold);
}

export function parseMarkup(text: string): Block[] {
  const blocks: Block[] = [];
  for (const raw of text.replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw.trim();
    if (line === "") continue;
    if (/^-{3,}$/.test(line)) {
      blocks.push({ kind: "divider" });
      continue;
    }
    const big = /^\{(cost|vp):(\d+|(?<=vp:)-\d+)\}$/.exec(line);
    if (big) {
      blocks.push({ kind: "big", parts: [{ sym: big[1] === "cost" ? "coin" : "vp", value: big[2]! }] });
      continue;
    }
    if (/^>\s/.test(line)) {
      const runs = parseRuns(line.slice(1).trim());
      const last = blocks[blocks.length - 1];
      if (last?.kind === "para" && last.align === "left") last.runs.push({ kind: "break" }, ...runs);
      else blocks.push({ kind: "para", runs, vanilla: false, align: "left" });
      continue;
    }
    const runs = parseRuns(line);
    blocks.push({ kind: "para", runs, vanilla: isVanilla(runs) });
  }
  return blocks;
}

/** Card text from the randomizer's record: `text`, then `text2` below a divider. */
export function cardMarkup(text: string, text2?: string | null): string {
  return text2 ? `${text}\n---\n${text2}` : text;
}
