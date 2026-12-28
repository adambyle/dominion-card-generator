// Finds the text of the app in its source files, and puts reworded text back. Used by the text editor (docs/dev-tools.md),
// in Node: the dev server reads the files. Nothing here changes how the app runs.

import { parseSync } from "vite";

import { asSource, codes, type Compared, type Edit, type Entry, type Found, type Part } from "./shared.ts";

interface Node {
  type: string;
  start: number;
  end: number;
  [key: string]: unknown;
}
const isNode = (v: unknown): v is Node => !!v && typeof v === "object" && typeof (v as Node).type === "string" && typeof (v as Node).start === "number";
const isText = (n: Node): boolean => (n.type === "Literal" && typeof n.value === "string") || n.type === "TemplateLiteral";

// --- what is code ----------------------------------------------------------------------------------

/** Functions whose texts are never shown. A number: only the arguments before it. */
const CODE_CALLS: Record<string, number> = {
  count: 9, command: 9, querySelector: 9, querySelectorAll: 9, closest: 9, matches: 9, getElementById: 9, $: 9, createElement: 9, createElementNS: 9, addEventListener: 1, removeEventListener: 1,
  getAttribute: 9, removeAttribute: 9, hasAttribute: 9, prepare: 9, exec: 9, icon: 9, iconButton: 1, h: 1, getItem: 9, setItem: 9, removeItem: 9, getContext: 9, postMessage: 9, log: 9, error: 9, warn: 9, RegExp: 9, URL: 9,
  fetch: 9, call: 2, failing: 1, click: 2, setProperty: 9, getPropertyValue: 9, add: 9, remove: 9, toggle: 9, contains: 9, startsWith: 9, endsWith: 9, includes: 9, indexOf: 9, split: 9, join: 9, encode: 9, importKey: 9, digest: 9,
  importScripts: 9, defineProperty: 9, localeCompare: 9, toLocaleDateString: 9, toLocaleString: 9, toLocaleTimeString: 9, toBlob: 9, get: 9, has: 9, delete: 9, bind: 9, sign: 9, matchMedia: 9, openMenu: 2, supports: 9, write: 9, all: 9,
  measureText: 9, NumberFormat: 9, DateTimeFormat: 9, Worker: 9, BroadcastChannel: 9, CustomEvent: 9, Event: 9, KeyboardEvent: 9, searchParams: 9, charAt: 9, normalize: 9, removeProperty: 9,
};
/** Attributes and settings that people read or hear. */
const SHOWN_NAMES: Record<string, string> = {
  title: "Tooltip", "aria-label": "Name for screen readers", placeholder: "Placeholder", alt: "Picture description", "aria-description": "Description for screen readers", "data-hint": "Placeholder", hint: "Hint", label: "Label", heading: "Heading",
  text: "Text", textContent: "Text", button: "Button", group: "Heading", detail: "Detail", description: "Description",
};
const CODE_NAMES = new Set(["className", "id", "type", "kind", "role", "d", "autocomplete", "rel", "target", "href", "src", "method", "headers", "body", "font", "fillStyle", "strokeStyle", "display", "width", "height", "color", "credentials", "accept",
  "cursor", "position", "name_key", "mode", "sym", "format", "texture", "banner", "also", "htmlFor", "transform", "code", "action", "tool", "view", "part", "cache", "referrerPolicy", "colorSpace", "filter", "inputMode", "tag"]);

const nameOf = (n: unknown): string => {
  if (!isNode(n)) return "";
  if (n.type === "Identifier" || n.type === "PrivateIdentifier") return String(n.name);
  if (n.type === "Literal") return String(n.value);
  if (n.type === "MemberExpression") return nameOf(n.property);
  if (n.type === "ChainExpression" || n.type === "TSNonNullExpression" || n.type === "ParenthesizedExpression") return nameOf(n.expression);
  return "";
};

/** Steps that keep the value a text: from a text up through these, it is still the same thing on the screen. */
const PASSES = new Set(["ConditionalExpression", "LogicalExpression", "ParenthesizedExpression", "TSAsExpression", "TSSatisfiesExpression", "TSNonNullExpression", "TemplateLiteral", "AwaitExpression"]);
const BLOCKS = /^(p|li|h[1-6]|dt|dd|label|td|th|button|a|legend|summary|figcaption|option|div|section|header|footer|form)$/;

interface Place {
  /** It goes into the page as it is, so it is a text whatever it looks like. */
  shown: boolean;
  code: boolean;
  compared: boolean;
  what: string;
  block: number;
  root: number;
}

/** What a text is, from the code around it. `up`: from the outermost to the closest. */
function placeOf(node: Node, up: readonly Node[]): Place {
  let at = node, i = up.length - 1, code = false, compared = false, shown = false, what = "Text";
  const passes = (n: Node) => (PASSES.has(n.type) && !(n.type === "ConditionalExpression" && n.test === at)) || (n.type === "BinaryExpression" && n.operator === "+");
  while (i >= 0 && passes(up[i]!)) at = up[i--]!;
  const root = at.start, p = up[i];
  // the test of a condition ends the walk: what is compared there is code
  if (p) {
    const args = Array.isArray(p.arguments) ? (p.arguments as Node[]) : null, arg = args?.indexOf(at) ?? -1;
    if (/^(Import|Export(All|Named))|^TS|^SwitchCase$/.test(p.type) && p.type !== "TSParameterProperty") code = p.type !== "TSEnumMember";
    if (p.type === "SwitchCase" || (p.type === "BinaryExpression" && /^[=!]==?$|^in$/.test(String(p.operator)))) code = compared = true;
    if (p.type === "BinaryExpression" || p.type === "ConditionalExpression" || p.type === "TaggedTemplateExpression") code = true;
    if (p.type === "MemberExpression" && p.property === at) code = true;
    if (p.type === "Property" || p.type === "PropertyDefinition") {
      const name = nameOf(p.key);
      if (p.key === at) code = true;
      else if (CODE_NAMES.has(name)) code = true;
      what = SHOWN_NAMES[name] ?? what;
    }
    if (p.type === "AssignmentExpression") {
      const name = nameOf(p.left), style = isNode(p.left) && p.left.type === "MemberExpression" && nameOf(p.left.object) === "style";
      if (CODE_NAMES.has(name) || style) code = true;
      what = SHOWN_NAMES[name] ?? what;
    }
    if (arg >= 0) {
      const name = nameOf(p.callee);
      if (name === "setAttribute") {
        const attr = nameOf(args![0]);
        code = arg === 0 || !(attr in SHOWN_NAMES);
        what = SHOWN_NAMES[attr] ?? what;
      } else if ((CODE_CALLS[name] ?? 0) > arg) code = true;
      else if ((name === "h" && arg > 1) || /^(b|p|li)$/.test(name)) shown = true;
      else if (name === "cmd" && arg === 4) code = true; // other words that find a command
      else if (name === "Fail") [code, what] = [arg === 1, "Error"];
      else if (name === "CloudError") [code, what] = [arg === 0, "Error"];
      else if (/Error$/.test(name)) what = "Error";
      else if (name === "toast" || name === "progress" || name === "message") what = "Message";
      else if (name === "iconButton") what = "Tooltip";
      else if (/^ask|^showPage$/.test(name)) what = arg === 0 ? "Title" : "Text";
    }
  }
  // the paragraph around it: h("p", {}, "Use ", key("$"), " to…")
  let block = at.start;
  for (let k = i, x = at; k >= 0; x = up[k--]!) {
    const n = up[k]!;
    if (/Function|^Class|Statement$|^VariableDeclaration$/.test(n.type)) break;
    if (n.type !== "CallExpression" || nameOf(n.callee) !== "h") continue;
    const tag = nameOf((n.arguments as Node[])[0]);
    if ((n.arguments as Node[]).indexOf(x) < 2) break; // a tooltip isn't part of the paragraph
    if (BLOCKS.test(tag)) {
      block = n.start;
      if (what === "Text") what = /^h\d$/.test(tag) ? "Heading" : tag === "button" ? "Button" : tag === "a" ? "Link" : tag === "label" ? "Label" : what;
      break;
    }
  }
  return { code, compared, shown, what, block, root };
}

// --- texts in code -----------------------------------------------------------------------------------

/** Whether words are written for people, judged by how they look. */
export function looksLikeProse(words: string): boolean {
  const s = words.trim();
  if (!/\p{L}{2}/u.test(s) || /^[<#[]|^\.\S|^https?:|^[\w-]+\/[\w-]+|^\S+\.(png|svg|json|html|ts|txt|jpg)$/.test(s)) return false;
  if (/^(SELECT|INSERT|UPDATE|DELETE|CREATE|DROP|ALTER|WITH|BEGIN|PRAGMA|CASE WHEN|AND blob)\b/.test(s) || /[{};]\s*$|^\w[\w-]*:\s*\S+;/.test(s) || /^(M|m)[\d.\s-]+[a-zA-Z]/.test(s)) return false;
  if (/^[A-Z]\p{Ll}/u.test(s)) return true;
  return /\p{L}{2,},?\s+\p{L}|\p{L},?\s+\p{L}{2,}/u.test(s) && !/^[\w-]+(\s+[\w-]*-[\w-]*)+$/.test(s);
}

export function findInCode(file: string, src: string): Found {
  const { program, errors } = parseSync(file, src);
  if (errors.length) throw new Error(`${file} can't be read: ${errors[0]!.message}`);
  const entries: Entry[] = [], compared: Compared[] = [], lineAt = lines(src);
  const hole = (a: number, b: number): Part => ({ code: src.slice(a, b), at: [a, b] });

  const partsOf = (n: Node): Part[] => {
    if (n.type === "Literal") return [String(n.value)];
    const quasis = n.quasis as { value: { cooked: string } }[], xs = n.expressions as Node[];
    return quasis.flatMap((q, i) => [q.value.cooked, ...(xs[i] ? [hole(xs[i]!.start, xs[i]!.end)] : [])]);
  };
  /** The parts of strings that are added up; null when no string is among them. */
  const summands = (n: Node): Node[] => (n.type === "BinaryExpression" && n.operator === "+" ? [...summands(n.left as Node), n.right as Node] : [n]);

  const put = (n: Node, how: Entry["how"], raw: Part[], up: readonly Node[]) => {
    const parts: Part[] = [];
    for (const p of raw) {
      if (p === "") continue;
      if (typeof p === "string" && typeof parts.at(-1) === "string") parts[parts.length - 1] += p;
      else parts.push(p);
    }
    const words = parts.filter((p) => typeof p === "string").join(" ");
    const { code, compared: is, shown, ...place } = placeOf(n, up);
    if (is && looksLikeProse(words)) compared.push({ file, line: lineAt(n.start), text: words });
    if (code || !/\p{L}/u.test(words)) return;
    entries.push({ id: "", file, line: lineAt(n.start), start: n.start, end: n.end, parts, how, ...place, prose: looksLikeProse(words) || (shown && /\p{L}{2}/u.test(words)) });
  };

  const walk = (n: Node, up: readonly Node[]): void => {
    if (/^TS(Type|Interface|Literal|Union)/.test(n.type) || n.type === "ImportDeclaration") return;
    const inside = [...up, n];
    if (n.type === "BinaryExpression" && n.operator === "+") {
      const xs = summands(n), first = xs.findIndex(isText);
      if (first >= 0) {
        const before = first ? [hole(xs[0]!.start, xs[first - 1]!.end)] : [];
        put(n, "+", [...before, ...xs.slice(first).flatMap((x) => (isText(x) ? partsOf(x) : [hole(x.start, x.end)]))], up);
        for (const x of xs) if (x.type === "TemplateLiteral") (x.expressions as Node[]).forEach((e) => walk(e, [...inside, x]));
          else if (!isText(x)) walk(x, inside);
        return;
      }
    }
    if (isText(n)) {
      put(n, n.type === "Literal" ? (src[n.start] as '"' | "'") : "`", partsOf(n), up);
      if (n.type === "Literal") return;
    }
    for (const [k, v] of Object.entries(n)) {
      if (k === "typeAnnotation" || k === "typeArguments" || k === "returnType" || k === "directive") continue;
      if (n.type === "TemplateLiteral" && k === "quasis") continue;
      for (const x of Array.isArray(v) ? v : [v]) if (isNode(x)) walk(x, inside);
    }
  };
  walk(program as unknown as Node, []);
  return { entries: numbered(file, entries), compared };
}

const numbered = (file: string, entries: Entry[]): Entry[] =>
  entries.sort((a, b) => a.start - b.start || b.end - a.end).map((e, i) => ({ ...e, id: `${file}#${i}` }));

function lines(src: string): (at: number) => number {
  const starts = [0];
  for (let i = src.indexOf("\n"); i >= 0; i = src.indexOf("\n", i + 1)) starts.push(i + 1);
  return (at) => {
    let a = 0, b = starts.length;
    while (b - a > 1) {
      const m = (a + b) >> 1;
      if (starts[m]! <= at) a = m;
      else b = m;
    }
    return a + 1;
  };
}

// --- texts in HTML -------------------------------------------------------------------------------------

const MARKS: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', nbsp: "\u00a0", "#39": "'" };
const plain = (s: string): string => s.replace(/&(amp|lt|gt|quot|nbsp|#39);/g, (_, m: string) => MARKS[m]!);
const marked = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\u00a0/g, "&nbsp;");
const INLINE = /^(a|b|strong|em|i|kbd|code|span|br|small)$/;
const VOID = /^(meta|link|br|img|input|hr|base)$/;

/** `from`: where the HTML starts in the file, when it is a string in code. */
export function findInHtml(file: string, src: string, from = 0, to = src.length): Found {
  const entries: Entry[] = [], lineAt = lines(src), open: { tag: string; start: number }[] = [];
  const put = (start: number, end: number, how: "html" | "attr", what: string, block: number) => {
    const text = plain(src.slice(start, end)).replace(/[ \t\r\n]+/g, " ");
    if (/\p{L}/u.test(text)) entries.push({ id: "", file, line: lineAt(start + (/^\s*/.exec(src.slice(start, end))![0].length)), start, end, parts: [text], how, what, block, root: start, prose: true });
  };
  const token = /<!--[\s\S]*?-->|<(script|style)\b[^>]*>[\s\S]*?<\/\1>|<\/?([a-z][\w-]*)([^>]*)>|<![^>]*>/gi;
  token.lastIndex = from;
  let at = from;
  const text = (end: number) => {
    const around = [...open].reverse().find((o) => !INLINE.test(o.tag)) ?? { tag: "", start: at };
    if (end > at) put(at, end, "html", around.tag === "title" ? "Name of the page" : /^h\d$/.test(around.tag) ? "Heading" : around.tag === "button" ? "Button" : "Text", around.start);
  };
  for (let m = token.exec(src); m && m.index < to; m = token.exec(src)) {
    text(m.index);
    at = token.lastIndex;
    const tag = m[2]?.toLowerCase();
    if (!tag) continue;
    if (m[0]![1] === "/") {
      const i = open.map((o) => o.tag).lastIndexOf(tag);
      if (i >= 0) open.length = i;
      continue;
    }
    const attrs = m[3]!, base = m.index + m[0]!.indexOf(attrs, 1 + tag.length);
    for (const a of attrs.matchAll(/([\w:-]+)="([^"]*)"/g)) {
      const name = a[1]!, meta = tag === "meta" && name === "content" && /(name="description"|property="og:(title|description|site_name)")/.test(attrs);
      if (!meta && !(tag !== "meta" && ["title", "aria-label", "placeholder", "alt"].includes(name))) continue;
      const start = base + a.index + name.length + 2;
      put(start, start + a[2]!.length, "attr", meta ? "For search engines and previews of links" : SHOWN_NAMES[name]!, start);
    }
    if (!VOID.test(tag) && !attrs.endsWith("/")) open.push({ tag, start: m.index });
  }
  if (at < to) text(to);
  return { entries: numbered(file, entries), compared: [] };
}

// --- plain text and Markdown ---------------------------------------------------------------------------

/** Headings, paragraphs, items of lists and cells of tables. Lines that only wrap are one text. */
export function findInText(file: string, src: string): Found {
  const entries: Entry[] = [], lineAt = lines(src);
  const put = (start: number, end: number, what: string) => {
    const text = src.slice(start, end).replace(/\s*\r?\n\s*/g, " ");
    if (/\p{L}{2}/u.test(text)) entries.push({ id: "", file, line: lineAt(start), start, end, parts: [text], how: "text", what, block: start, root: start, prose: true });
  };
  let open: { start: number; end: number; what: string } | null = null, fence = false, head = false;
  const close = () => {
    if (open) put(open.start, open.end, open.what);
    open = null;
  };
  for (const m of src.matchAll(/[^\r\n]*(\r?\n|$)/g)) {
    const line = m[0].replace(/\r?\n$/, ""), at = m.index, end = at + line.trimEnd().length;
    if (line === "---" && (at === 0 || head)) {
      head = at === 0; // what a skill says about itself: only its description is prose
      continue;
    }
    if (head) {
      const said = /^description: /.exec(line);
      if (said) put(at + said[0].length, end, "Text");
      continue;
    }
    if (/^\s*```/.test(line)) {
      close();
      fence = !fence;
      continue;
    }
    if (fence) continue;
    const start = at + /^\s*((#+|[-*]|\d+\.|>)\s+)?/.exec(line)![0].length;
    if (file.endsWith("roles.txt")) put(start, end, /^#/.test(line) ? "Heading" : "Text"); // a line for each card
    else if (/^\s*\|/.test(line)) {
      close();
      if (/^[\s|:-]+$/.test(line)) continue;
      for (const c of line.matchAll(/(?<=(?<!\\)\|\s*)[^\s|](\\\||[^|])*?(?=\s*(?<!\\)\|)/g)) put(at + c.index, at + c.index + c[0].length, "Text");
    } else if (start >= end) close();
    else if (/^#/.test(line)) {
      close();
      put(start, end, "Heading");
    } else if (open && /^\s*([-*]|\d+\.|>)\s/.test(line) === false) (open as { end: number }).end = end;
    else {
      close();
      open = { start, end, what: "Text" };
    }
  }
  close();
  return { entries: numbered(file, entries), compared: [] };
}

// --- putting text back --------------------------------------------------------------------------------------

const escape = (s: string, how: Entry["how"], newline: string): string => {
  if (how === "text") return s;
  if (how === "html") return marked(s);
  if (how === "attr") return marked(s).replace(/"/g, "&quot;");
  const t = s.replace(/\\/g, "\\\\").replace(/\r/g, "\\r");
  if (how === "`" || how === "+") return t.replace(/`/g, "\\`").replace(/\$\{/g, "\\${").replace(/\n/g, newline);
  return t.replace(/\n/g, "\\n").replaceAll(how, `\\${how}`);
};

/** The file with the new words. Throws, and changes nothing, when a text is no longer what it was. */
export function applyEdits(src: string, entries: readonly Entry[], edits: readonly Edit[]): string {
  const list = edits.map((edit) => {
    const e = entries.find((x) => x.id === edit.id);
    if (!e || asSource(e.parts) !== edit.was) throw new Error("This text has changed in the file since. Reload the page.");
    const holes = codes(e.parts), used = edit.parts.filter((p) => typeof p === "number");
    if (used.some((n) => !holes[n]) || new Set(used).size !== used.length) throw new Error("A value is in the text twice, or isn't one of its own.");
    if (!edit.parts.some((p) => typeof p === "number" || p.trim())) throw new Error("The text can't be empty.");
    return { e, parts: edit.parts, holes };
  }).sort((a, b) => a.e.start - b.e.start || b.e.end - a.e.end);

  const newline = src.includes("\r\n") ? "\r\n" : "\n";
  // texts can be inside the values of others, so each part is written with the edits within it
  const write = (start: number, end: number, from: number): string => {
    let out = "", at = start;
    for (let i = from; i < list.length; i++) {
      const { e, parts, holes } = list[i]!;
      if (e.start < at || e.end > end) continue;
      out += src.slice(at, e.start);
      const how = e.how === "+" && !holes.length ? '"' : e.how;
      const words = parts.map((p) => (typeof p === "string" ? escape(p, how, newline) : `\${${write(...holes[p]!.at, i + 1)}}`)).join("");
      if (how === "html") {
        // line breaks around the text stay
        const old = src.slice(e.start, e.end), before = /^\s*/.exec(old)![0], after = /\s*$/.exec(old)![0];
        out += (/^\s/.test(words) && before ? before : /^\s*/.exec(words)![0]) + words.trim() + (/\s$/.test(words) && after ? after : /\s*$/.exec(words)![0]);
      } else out += how === "attr" || how === "text" ? words : how === "+" ? `\`${words}\`` : how + words + how;
      at = e.end;
    }
    return out + src.slice(at, end);
  };
  return write(0, src.length, 0);
}
