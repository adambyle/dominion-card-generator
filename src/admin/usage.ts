// The usage part of the admin page: the report that Claude reads too (docs/telemetry.md), as numbers, one chart and tables.

import { h } from "../app/ui";
import type { Api } from "../cloud/api";
import { RANGES } from "../usage/catalog";

type Pair = [string, number];
interface Change {
  now: number;
  before: number;
}
export interface Report {
  from: string;
  to: string;
  visits: Change;
  edited: Change;
  finished: Change;
  returning: Record<string, number>;
  days: { day: string; visits: number; edited: number; finished: number }[];
  features: { event: string; value: string; more?: string; visits: number; uses: number; before: number }[];
  unused: string[];
  about: Record<string, Pair[]>;
  sets: Record<string, Pair[]>;
  library: Record<string, Pair[]>;
  versions: { version: string; first: string; visits: number }[];
  errors: { where: string; visits: number; before: number }[];
  notes: string[];
}

/** Below this many, a share says less than the count. */
const ENOUGH = 30;
export const share = (n: number, of: number): string => (of < ENOUGH ? "" : `${Math.round((n / of) * 100)} %`);
export function change({ now, before }: Change): string {
  if (before < ENOUGH) return `${before} before`;
  const by = Math.round((now / before - 1) * 100);
  return `${before} before, ${by > 0 ? "+" : by < 0 ? "−" : "±"}${Math.abs(by)} %`;
}
const words = (s: string) => s.replace(/-/g, " ");
const dayName = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString([], { month: "short", day: "numeric", timeZone: "UTC" });
/** The names of countries and languages for their two letters. */
const nameOf = (type: "region" | "language") => (code: string): string => {
  if (code === "other") return "Others";
  try {
    return new Intl.DisplayNames([], { type }).of(type === "region" ? code.toUpperCase() : code) ?? code;
  } catch {
    return code;
  }
};

const table = (head: string[], rows: (Node | string)[][], numbers: number[]) => {
  const cell = (tag: "td" | "th", x: Node | string, i: number) => h(tag, { className: numbers.includes(i) ? "number" : "" }, x);
  return h("div", { className: "scroll" }, h("table", {}, h("thead", {}, h("tr", {}, ...head.map((x, i) => cell("th", x, i)))), h("tbody", {}, ...rows.map((r) => h("tr", {}, ...r.map((x, i) => cell("td", x, i)))))));
};
const fold = (title: string, ...kids: Node[]) => h("details", {}, h("summary", {}, title), ...kids);

const LINES = [["visits", "Visits"], ["edited", "With an edit"], ["finished", "With a finished card"]] as const;
const svg = (tag: string, props: Record<string, string | number>, text = ""): SVGElement => {
  const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [k, v] of Object.entries(props)) el.setAttribute(k, String(v));
  el.textContent = text;
  return el;
};

/** The top of the scale: a round number, so that its half is one too. */
export function scaleTop(most: number): number {
  if (most <= 4) return 4;
  const ten = 10 ** Math.floor(Math.log10(most));
  return [1, 2, 4, 6, 8, 10].map((k) => k * ten).find((t) => t >= most)!;
}

/** Three lines by day on one scale. New versions are marked at the bottom. */
function chart(days: Report["days"], versions: Report["versions"]): HTMLElement {
  const H = 200, left = 36, right = 12, top = 10, bottom = 38, high = scaleTop(Math.max(0, ...days.map((d) => d.visits)));
  const box = h("div", { className: "chart", tabIndex: 0 }), tip = h("div", { className: "tip", hidden: true });
  box.setAttribute("role", "group");
  box.setAttribute("aria-label", "Visits by day. The arrow keys go through the days; the same numbers are in the table below");
  tip.setAttribute("role", "status");
  let at = -1, wide = 0;
  const x = (i: number) => (days.length < 2 ? (left + wide - right) / 2 : left + (i / (days.length - 1)) * (wide - left - right)), y = (n: number) => top + (1 - n / high) * (H - top - bottom);
  const put = (i: number) => {
    at = i;
    draw();
    const d = days[i];
    tip.hidden = !d;
    if (!d) return;
    const fresh = versions.filter((v) => v.first === d.day).map((v) => v.version);
    tip.replaceChildren(h("span", { className: "muted" }, dayName(d.day)), ...LINES.map(([k, name]) => h("div", {}, h("i", { className: `key ${k}` }), h("strong", {}, String(d[k])), ` ${name}`)), ...(fresh.length ? [h("div", {}, `New version: ${fresh.join(", ")}`)] : []));
    tip.style.left = `${Math.max(0, Math.min(wide - tip.offsetWidth, x(i) + (x(i) > wide / 2 ? -tip.offsetWidth - 10 : 10)))}px`;
  };
  const draw = () => {
    if (!wide) return;
    const s = svg("svg", { width: wide, height: H, "aria-hidden": "true" }), every = Math.ceil(days.length / Math.max(2, Math.floor(wide / 90)));
    for (const n of [0, high / 2, high]) s.append(svg("line", { class: "grid", x1: left, x2: wide - right, y1: y(n), y2: y(n) }), svg("text", { x: left - 6, y: y(n) + 4, "text-anchor": "end" }, String(n)));
    days.forEach((d, i) => {
      if ((days.length - 1 - i) % every === 0) s.append(svg("text", { x: x(i), y: H - 4, "text-anchor": i === days.length - 1 && i ? "end" : i ? "middle" : "start" }, dayName(d.day)));
      if (versions.some((v) => v.first === d.day)) s.append(svg("path", { class: "version", d: `M${x(i)} ${H - bottom + 5}l4 7h-8z` }));
    });
    if (at >= 0) s.append(svg("line", { class: "cross", x1: x(at), x2: x(at), y1: top, y2: H - bottom }));
    for (const [k] of LINES) {
      s.append(svg("polyline", { class: `line ${k}`, points: days.map((d, i) => `${x(i)},${y(d[k])}`).join(" ") }));
      if (at >= 0 || days.length === 1) s.append(svg("circle", { class: `dot ${k}`, r: 4, cx: x(Math.max(0, at)), cy: y(days[Math.max(0, at)]![k]) }));
    }
    box.querySelector("svg")?.remove();
    box.prepend(s);
  };
  box.append(tip);
  box.addEventListener("pointermove", (e) => {
    const px = e.clientX - box.getBoundingClientRect().left;
    put(Math.max(0, Math.min(days.length - 1, Math.round(((px - left) / Math.max(1, wide - left - right)) * (days.length - 1)))));
  });
  for (const e of ["pointerleave", "blur"]) box.addEventListener(e, () => put(-1));
  box.addEventListener("focus", () => at < 0 && box.matches(":focus-visible") && put(days.length - 1));
  box.addEventListener("keydown", (e) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!step) return;
    e.preventDefault();
    put(Math.max(0, Math.min(days.length - 1, at + step)));
  });
  new ResizeObserver(() => {
    if (wide === (wide = box.clientWidth)) return;
    draw();
  }).observe(box);
  return h("div", {}, h("div", { className: "legend" }, ...LINES.map(([k, name]) => h("span", {}, h("i", { className: `key ${k}` }), name)), versions.some((v) => days.some((d) => d.day === v.first)) ? h("span", {}, "▲ New version") : null), box);
}

const ABOUT: [key: string, title: string, name?: (s: string) => string][] = [
  ["from", "Came from", (s) => (s === "none" ? "No link, or unknown" : words(s))], ["country", "Country", nameOf("region")], ["language", "Language", nameOf("language")],
  ["browser", "Browser"], ["system", "System"], ["width", "Window width", (s) => s],
];
const LAST: Record<string, string> = { first: "First visit", day: "Within a day", week: "Within a week", month: "Within a month", longer: "Longer ago" };

function shown(r: Report, days: number, api: Api): Node[] {
  const { visits } = r, all = visits.now;
  const fact = (name: string, c: Change, more = "") => h("div", {}, h("span", { className: "muted" }, name), h("strong", {}, String(c.now)), h("span", { className: "muted" }, [more, change(c)].filter(Boolean).join("; ")));
  const of = (n: number) => (share(n, all) ? `${share(n, all)} of visits` : "");

  const search = h("input", { type: "search", placeholder: "Find a feature" }), body = h("tbody");
  search.setAttribute("aria-label", "Find a feature");
  const rows = r.features.map((f) => {
    const name = [f.event, f.value, f.more].filter((x): x is string => !!x).map(words).join(" / ");
    const open = h("button", { className: "link", title: "Show its days" }, name), more = h("tr", { hidden: true }, h("td", { colSpan: 5 }));
    open.setAttribute("aria-expanded", "false");
    open.addEventListener("click", () => {
      more.hidden = !more.hidden;
      open.setAttribute("aria-expanded", String(!more.hidden));
      const cell = more.firstElementChild!;
      if (more.hidden || cell.firstChild) return;
      cell.textContent = "Loading…";
      const q = new URLSearchParams({ event: f.event, value: f.value, more: f.more ?? "", days: String(days) });
      api.call<{ days: { day: string; visits: number; uses: number }[] }>("GET", `admin/usage/days?${q}`).then(
        ({ days: list }) => (cell.textContent = list.map((d) => `${dayName(d.day)}: ${d.visits} (${d.uses}×)`).join(" · ") || "No finished day with it."),
        (e: unknown) => (cell.textContent = e instanceof Error ? e.message : String(e)));
    });
    return { name, more, row: h("tr", {}, h("td", {}, open), ...[String(f.visits), share(f.visits, all), String(f.uses), String(f.before)].map((x) => h("td", { className: "number" }, x))) };
  });
  const list = () => body.replaceChildren(...rows.filter((x) => x.name.includes(search.value.trim().toLowerCase())).flatMap((x) => [x.row, x.more]));
  search.addEventListener("input", list);
  list();

  const pairs = (title: string, data: Pair[], name: (s: string) => string = words) => {
    const sum = data.reduce((s, [, n]) => s + n, 0);
    return h("div", {}, h("h3", {}, title), data.length ? table([], data.map(([k, n]) => [name(k), String(n), share(n, sum)]), [1, 2]) : h("p", { className: "muted" }, "Nothing yet."));
  };
  const { known = 0, ...returning } = r.returning;
  const sizes = [...Object.entries(r.library).map(([k, v]): [string, Pair[]] => [`${words(k)} in the library`, v]), ...Object.entries(r.sets).map(([k, v]): [string, Pair[]] => [`${words(k)} in the set`, v])].filter(([, v]) => v.length);
  return [
    ...r.notes.map((n) => h("p", { className: "muted" }, n)),
    h("div", { className: "facts" }, fact("Visits", visits), fact("With an edit", r.edited, of(r.edited.now)), fact("With a finished card", r.finished, of(r.finished.now))),
    h("p", { className: "muted" }, `${dayName(r.from)} to ${dayName(r.to)} (UTC), beside the ${days === 1 ? "day" : `${days} days`} before. A visit is one page load, not one person. Finished: exported, shared, printed or saved to a file.`),
    chart(r.days, r.versions.filter((v) => v.first > r.from)), // the one that was there already isn't new
    fold("Days as a table", table(["Day", "Visits", "With an edit", "Finished"], [...r.days].reverse().map((d) => [dayName(d.day), String(d.visits), String(d.edited), String(d.finished)]), [1, 2, 3])),
    ...(r.errors.length ? [h("h3", {}, "Errors"), table(["Where", "Visits", "Before"], r.errors.map((e) => [words(e.where), String(e.visits), String(e.before)]), [1, 2])] : []),
    h("h3", {}, "Features"), search,
    h("div", { className: "scroll" }, h("table", {}, h("thead", {}, h("tr", {}, ...["Feature", "Visits", "Share", "Uses", "Visits before"].map((x, i) => h("th", { className: i ? "number" : "" }, x)))), body)),
    fold(`Not used at all (${r.unused.length})`, h("p", { className: "muted" }, r.unused.map((x) => words(x).replace("/", " / ")).join(" · ") || "Everything was used.")),
    h("div", { className: "facts lists" },
      pairs(`Last visit (known for ${known})`, Object.entries(returning).filter(([, n]) => n > 0), (k) => LAST[k] ?? k), ...ABOUT.map(([k, title, name]) => pairs(title, r.about[k] ?? [], name))),
    ...(sizes.length ? [fold("How large sets are, and what they use", table(["", ...RANGES.map((x) => x.replace("-", "–"))], sizes.map(([name, v]) => [name, ...RANGES.map((x) => String(v.find(([k]) => k === x)?.[1] ?? ""))]), RANGES.map((_, i) => i + 1)),
      h("p", { className: "muted" }, "Visits with an edit, by how many the open set or the library had."))] : []),
    ...(r.versions.length ? [fold("Versions", table(["Version", "First seen in these days", "Visits"], r.versions.map((v) => [v.version, dayName(v.first), String(v.visits)]), [2]))] : []),
  ];
}

export function usagePart(api: Api): HTMLElement {
  let days = 7, today = false, asked = 0;
  const into = h("div", {}, "Loading…"), box = h("input", { type: "checkbox" });
  const buttons = [7, 30, 90].map((n) => h("button", { onclick: () => { days = n; void load(); } }, `${n} days`));
  box.addEventListener("change", () => {
    today = box.checked;
    void load();
  });
  const load = async () => {
    const mine = ++asked, period = days;
    buttons.forEach((b, i) => b.setAttribute("aria-pressed", String([7, 30, 90][i] === days)));
    into.classList.add("waiting"); // the old numbers stay until the new ones are there
    let kids: Node[];
    try {
      kids = shown(await api.call<Report>("GET", `admin/usage?days=${period}${today ? "&today=1" : ""}`), period, api);
    } catch (e) {
      kids = [h("p", { className: "bad" }, e instanceof Error ? e.message : String(e))];
    }
    if (mine !== asked) return;
    into.classList.remove("waiting");
    into.replaceChildren(...kids);
  };
  void load();
  return h("section", { className: "usage" }, h("h2", {}, "Usage"), h("div", { className: "period" }, ...buttons, h("label", {}, box, "Include today")), into);
}
