// Card text as a person would write it, for card files: the markup of text/markup.ts, read and written
// exactly, so that nothing changes on the way out and back in.
//
//   **bold**  *italic*      "+1 Card" and the like are bold without the marks, as in the editor;
//                           {plain}+1 Card{/plain} is one the user made plain
//   {coin:5} {coin:8*}      also {cost:5}; {debt:4} {potion} {vp} {sun} {book}
//   +{coin:2}  3{vp}        signs, and the number of a VP, stand in front; {coin:+2} and {vp:3} are read too
//   {vp:in 3}               a number inside a symbol that is printed without one; also {potion:in 2} {sun:in 1} {book:in 1}
//   {coin:5 dx=4 dy=-2}     a symbol moved by hand
//   {symbol:leaf} {symbol:leaf 3}   a symbol of the user's own, by a name the file explains, and its number
//   {br}                    line break inside a paragraph
//   \                       the next character is just that; straight quotes otherwise become curly

import { autoBold, type Node } from "../editor/model";
import { isOwnSym, smartQuotes, type OwnSym, type Sym } from "../text/markup";

const SYMS: Record<string, Sym> = { coin: "coin", cost: "coin", debt: "debt", potion: "potion", vp: "vp", sun: "sun", book: "book" };
const hasNumber = (s: Sym) => s === "coin" || s === "debt";

const escapeValue = (v: string) => v.replace(/[\\}]/g, "\\$&").replace(/^[+-]/, "\\$&").replace(/ (?=d[xy]=)/g, "\\ ");

/** The names a file gives to own symbols; without one, it is the id. */
export type SymbolNames = ReadonlyMap<OwnSym, string>;

function token(n: Node & { t: "s" }, names?: SymbolNames): string {
  const moves = (["dx", "dy"] as const).filter((k) => n[k]).map((k) => ` ${k}=${n[k]}`).join("");
  if (isOwnSym(n.s)) return `{symbol:${names?.get(n.s) ?? n.s.slice(4)}${n.v ? ` ${escapeValue(n.v)}` : ""}${moves}}`;
  return `{${n.s}${n.v ? `:${hasNumber(n.s) ? "" : "in "}${escapeValue(n.v)}` : ""}${moves}}`;
}

/** `styled`: the text box, which has bold and italic; the other parts have one style each. Own symbols are read as
 *  "own:" and their name. */
export function writeText(nodes: readonly Node[], styled = false, names?: SymbolNames): string {
  const auto = styled ? autoBold(nodes) : [];
  let out = "", bold = false, italic = false, plain = false;
  const style = (b: boolean, i: boolean, p: boolean) => {
    if (plain && !p) out += "{/plain}";
    if (b !== bold) out += "**";
    if (i !== italic) out += "*";
    if (p && !plain) out += "{plain}";
    [bold, italic, plain] = [b, i, p];
  };
  const styleAt = (k: number): [boolean, boolean, boolean] => {
    const n = nodes[k];
    return n ? [n.b ?? auto[k]!, !!n.i, n.b === false && auto[k]!] : [false, false, false];
  };
  nodes.forEach((n, k) => {
    if (n.t === "c" && n.c === "\n") {
      // has no style of its own: what ends here ends before it
      const [b, i, p] = styleAt(k + 1);
      if (styled) style(bold && b, italic && i, plain && p);
      out += "{br}";
      return;
    }
    if (styled) style(...styleAt(k));
    if (n.t === "s") out += token(n, names);
    else out += (styled ? /[*{\\'"]/ : /[{\\'"]/).test(n.c) ? `\\${n.c}` : n.c;
  });
  if (styled) style(false, false, false);
  return out;
}

const TOKEN = /^\{(\/?[a-z]+)(?::((?:\\[^]|[^\\}])*?))?((?: d[xy]=-?[\d.]+)*)\}/;

const isTag = (name: string, value: string | undefined, styled: boolean) =>
  Object.hasOwn(SYMS, name) || name === "br" || name === "card" || (name === "symbol" && /^[\w-]{1,64}(?: |$)/.test(value ?? "")) || (styled && /^\/?plain$/.test(name));
/** Puts something else for each tag that doesn't exist, which readText would take as plain letters. One with a \ in front is meant so. */
export function mendTags(text: string, styled: boolean, mend: (tag: string) => string): string {
  return text.replace(/\\[^]|\{(?:\\[^]|[^\\{}])*\}?/g, (tag) => {
    const m = TOKEN.exec(tag);
    return tag[0] === "\\" || (m && isTag(m[1]!, m[2], styled)) ? tag : mend(tag);
  });
}

export function readText(text: string, styled = false): Node[] {
  const out: Node[] = [], marks: ("bold" | "plain" | null)[] = [];
  let bold = false, italic = false, plain = false;
  const put = (n: Node) => {
    out.push(styled && italic ? { ...n, i: true } : n);
    marks.push(plain ? "plain" : bold ? "bold" : null);
  };
  const type = (s: string) => {
    for (const c of s) put({ t: "c", c });
  };
  for (let i = 0; i < text.length; ) {
    const rest = text.slice(i);
    if (styled && rest.startsWith("**")) {
      bold = !bold;
      i += 2;
      continue;
    }
    if (styled && rest[0] === "*") {
      italic = !italic;
      i++;
      continue;
    }
    const m = TOKEN.exec(rest), name = m?.[1] ?? "";
    const sym = Object.hasOwn(SYMS, name) ? SYMS[name]! : undefined;
    if (m && (name === "plain" || name === "/plain") && styled) plain = name === "plain";
    else if (m && name === "br") out.push({ t: "c", c: "\n" }), marks.push(null);
    else if (m && name === "symbol") {
      const [, key, v = ""] = /^([\w-]{1,64})(?: ([^]*))?$/.exec((m[2] ?? "").replace(/\\([^])/g, "$1")) ?? [];
      const move = (k: string) => Number(new RegExp(` ${k}=(\\S+)`).exec(m[3]!)?.[1] ?? 0) || 0, [dx, dy] = [move("dx"), move("dy")];
      if (key) put({ t: "s", s: `own:${key}`, v, ...(dx ? { dx } : {}), ...(dy ? { dy } : {}) });
    } else if (m && name === "card") type(m[2] ?? "");
    else if (m && sym) {
      const inside = hasNumber(sym) ? undefined : /^in ([^]+)$/.exec(m[2] ?? "")?.[1]?.replace(/\\([^])/g, "$1");
      const [, sign, raw] = /^([+-]?)([^]*)$/.exec(inside === undefined ? m[2] ?? "" : "")!;
      const v = raw!.replace(/\\([^])/g, "$1"), before = sign === "-" ? "−" : sign!;
      const move = (k: string) => Number(new RegExp(` ${k}=(\\S+)`).exec(m[3]!)?.[1] ?? 0) || 0;
      if (sym === "vp") type(before + v);
      else if (sym === "sun" && before) type(`${before}${v || "1"} `);
      else type(before);
      const [dx, dy] = [move("dx"), move("dy")];
      put({ t: "s", s: sym, v: hasNumber(sym) ? v : inside ?? "", ...(dx ? { dx } : {}), ...(dy ? { dy } : {}) });
    } else {
      const escaped = rest[0] === "\\" && rest.length > 1;
      const c = String.fromCodePoint(rest.codePointAt(escaped ? 1 : 0)!);
      const last = out.at(-1);
      if (c === "\n") out.push({ t: "c", c }), marks.push(null);
      else type(escaped ? c : smartQuotes(c, !last ? "" : last.t === "c" ? last.c : "x"));
      i += c.length + Number(escaped);
      continue;
    }
    i += m![0].length;
  }
  if (!styled) return out;
  const auto = autoBold(out);
  return out.map((n, k) => (marks[k] === "bold" && !auto[k] ? { ...n, b: true } : marks[k] === "plain" && auto[k] ? { ...n, b: false } : n));
}
