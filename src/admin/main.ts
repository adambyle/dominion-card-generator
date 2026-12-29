// The admin page (admin.html): how the app is used (usage.ts), how full the site is, its users, and switches. The server checks every request.

import { h } from "../app/ui";
import { makeApi } from "../cloud/api";
import { usagePart } from "./usage";

const api = makeApi(), main = document.getElementById("main")!;
const mb = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(2)} GB` : `${(n / 1e6).toFixed(1)} MB`);
const day = (t: number) => new Date(t).toLocaleDateString([], { year: "numeric", month: "short", day: "numeric" });
const DAY = 86_400_000;
/** The server notes the use of an account once a day, so this can be a day behind. */
const ago = (t: number) => {
  const n = Math.floor((Date.now() - t) / DAY);
  return n < 2 ? "in the last 2 days" : `${n} days ago`;
};

interface Overview {
  settings: { bytes: number; signups: number; uploads: number; shares: number; agents: number; usage: number };
  users: { n: number; suspended: number | null; active: number | null };
  days: { day: number; n: number }[];
  sets: { n: number; cards: number };
  events: { time: number; what: string; detail: string; name: string | null }[];
  database: number;
  limits: { pictures: number; database: number };
}
interface Money {
  on: boolean;
  cost: number;
  paid: number;
  carried: number;
  payments: { time: number; amount: number; gross: number | null; note: string; refunded: number }[];
}
interface UserRow {
  id: string;
  name: string;
  email: string | null;
  role: string;
  status: string;
  created: number;
  seen: number;
  bytes: number;
  sets: number;
  quota: number;
  ownQuota: number | null;
}

const table = (head: string[], rows: (Node | string)[][], numbers: number[] = []) => {
  const cell = (tag: "td" | "th", x: Node | string, i: number) => h(tag, { className: numbers.includes(i) ? "number" : "" }, x);
  return h("div", { className: "scroll" }, h("table", {}, h("thead", {}, h("tr", {}, ...head.map((x, i) => cell("th", x, i)))), h("tbody", {}, ...rows.map((r) => h("tr", {}, ...r.map((x, i) => cell("td", x, i)))))));
};

function fail(e: unknown): void {
  alert(e instanceof Error ? e.message : String(e));
}

/** What the server costs and what was contributed (server/support.ts), in US cents. */
async function drawMoney(into: HTMLElement): Promise<void> {
  const m = await api.call<Money>("GET", "admin/support"), usd = (n: number) => `${n < 0 ? "−" : ""}$${(Math.abs(n) / 100).toFixed(2)}`;
  const change = (what: object) => void api.call("POST", "admin/support", what).catch(fail).then(() => drawMoney(into)).catch(fail);
  const ask = (text: string, value: string): number | null => {
    const v = prompt(text, value);
    if (!v?.trim()) return null;
    const n = Math.round(Number(v) * 100);
    if (!Number.isNaN(n)) return n;
    fail("That isn’t a number.");
    return null;
  };
  into.replaceChildren(
    h("p", {}, `Cost this month: ${usd(m.cost)}. Contributions: ${usd(m.paid)}, plus ${usd(m.carried)} from earlier months.`),
    h("p", { className: "muted" }, m.on ? "Amounts after fees. The Support link is visible while the cost is above $0." : "The Support link is hidden, as SUPPORT_SECRET and SUPPORT_PAGE aren’t set."),
    h("div", { className: "find" },
      h("button", { onclick: () => {
        const cost = ask("Monthly cost in dollars, starting this month (0 hides the Support link)", String(m.cost / 100));
        if (cost !== null) change({ cost });
      } }, "Monthly cost…"),
      h("button", { onclick: () => {
        const correction = ask("Contribution for this month in dollars (negative amounts are subtracted)", "");
        if (correction) change({ correction, note: prompt("What for?") ?? "" });
      } }, "Correct…")),
    m.payments.length ? table(["Time", "Paid", "After fees", ""], m.payments.map((p) => [new Date(p.time).toLocaleString(), p.gross === null ? "" : usd(p.gross), usd(p.refunded ? 0 : p.amount), p.refunded ? "Refunded" : p.gross === null ? `Correction${p.note ? `: ${p.note}` : ""}` : ""]), [1, 2]) : h("p", { className: "muted" }, "No contributions yet."));
}

let used: HTMLElement | undefined;
async function draw(): Promise<void> {
  const o = await api.call<Overview>("GET", "admin");
  const full = (name: string, now: number, max: number) => {
    const m = h("meter", { value: now, max, high: max * 0.8 });
    m.setAttribute("aria-label", name);
    return h("div", {}, h("span", { className: "muted" }, name), h("strong", {}, mb(now)), m, h("span", { className: "muted" }, `of ${mb(max)}`));
  };
  const fact = (name: string, value: string, more: string) => h("div", {}, h("span", { className: "muted" }, name), h("strong", {}, value), h("span", { className: "muted" }, more));
  const setting = (key: "signups" | "uploads" | "shares" | "agents" | "usage", label: string) => {
    const box = h("input", { type: "checkbox", checked: !!o.settings[key] });
    box.addEventListener("change", () => void api.call("POST", "admin/settings", { [key]: box.checked }).catch(fail).then(draw));
    return h("label", {}, box, label);
  };
  const today = Math.floor(Date.now() / DAY), days = Array.from({ length: 30 }, (_, i) => today - 29 + i).map((d) => ({ d, n: o.days.find((x) => x.day === d)?.n ?? 0 })), most = Math.max(1, ...days.map((x) => x.n));
  const search = h("input", { type: "search", placeholder: "Username or email" }), users = h("div", {});
  const idle = h("select", {}, ...([["0", "All accounts"], ["30", "Not used for 30 days"], ["90", "Not used for 90 days"], ["180", "Not used for 6 months"], ["365", "Not used for a year"]] as const).map(([value, label]) => h("option", { value }, label)));
  idle.setAttribute("aria-label", "By last use");
  const find = () => void drawUsers(users, search.value, idle.value).catch(fail);
  search.setAttribute("aria-label", "Find a user");
  search.addEventListener("change", find);
  idle.addEventListener("change", find);
  const money = h("div", {});
  used ??= usagePart(api); // kept when a switch draws the rest again
  main.replaceChildren(
    used, h("h2", {}, "Storage and accounts"),
    h("div", { className: "facts" }, full("Pictures", o.settings.bytes, o.limits.pictures), full("Database", o.database, o.limits.database),
      fact("Accounts", String(o.users.n), `${o.users.active ?? 0} used in 30 days, ${o.users.suspended ?? 0} suspended`), fact("Sets", String(o.sets.n), `${o.sets.cards} cards`)),
    h("p", { className: "muted" }, "At these limits, the server rejects new pictures and cards. Today’s requests and database rows are in the Cloudflare dashboard."),
    h("h2", {}, "Switches"), setting("signups", "New accounts"), setting("uploads", "New sets and pictures"), setting("shares", "Sharing by link and with people"), setting("agents", "Agent connections and access to sets"), setting("usage", "Usage statistics"),
    h("h2", {}, "Costs and contributions"), money,
    h("h2", {}, "New accounts in the last 30 days"),
    h("div", { className: "days" }, ...days.map(({ d, n }) => {
      const bar = h("i", { title: `${day(d * DAY + DAY / 2)}: ${n}` });
      bar.style.height = `${(n / most) * 100}%`;
      return bar;
    })),
    h("p", { className: "muted" }, `${days.reduce((a, x) => a + x.n, 0)} total, at most ${Math.max(...days.map((x) => x.n))} per day`),
    h("h2", {}, "Users"), h("div", { className: "find" }, search, idle), users,
    h("h2", {}, "Log"), table(["Time", "User", "What", "Detail"], o.events.map((e) => [new Date(e.time).toLocaleString(), e.name ?? "", e.what, e.detail])));
  await Promise.all([drawUsers(users, "", "0"), drawMoney(money)]);
}

async function drawUsers(into: HTMLElement, q: string, idle: string): Promise<void> {
  const { users, found } = await api.call<{ users: UserRow[]; found: number }>("GET", `admin/users?q=${encodeURIComponent(q)}&idle=${idle}`);
  const act = (u: UserRow, what: string, more: object = {}) => void api.call("POST", `admin/users/${u.id}`, { do: what, ...more }).catch(fail).then(() => drawUsers(into, q, idle)).catch(fail);
  const one = found === 1 ? "1 account" : `${found} accounts`;
  into.replaceChildren(h("p", { className: "muted" }, `${one}${found > users.length ? `, the first ${users.length} shown` : ""}, ${idle === "0" ? "the largest first" : "the longest unused first"}`), table(["User", "Email", "Joined", "Last used", "Sets", "Storage", "Limit", ""], users.map((u) => [
    h("span", { className: u.status === "active" ? "" : "bad" }, u.name + (u.role === "admin" ? " (admin)" : u.status === "active" ? "" : ` (${u.status})`)), u.email ?? "", day(u.created), h("span", { title: day(u.seen) }, ago(u.seen)), String(u.sets), mb(u.bytes), mb(u.quota) + (u.ownQuota === null ? "" : " *"),
    h("span", {},
      h("button", { onclick: () => {
        const v = prompt(`Storage for ${u.name} in MB (empty for the default limit)`, String(u.quota / 1e6));
        if (v !== null && (v.trim() === "" || Number(v) >= 0)) act(u, "quota", { quota: v.trim() === "" ? null : Number(v) * 1e6 });
      } }, "Limit…"),
      h("button", { onclick: () => act(u, "end sessions") }, "Log out"),
      h("button", { onclick: () => {
        if (u.status !== "active" || confirm(`Suspend ${u.name}? This logs them out and prevents login.`)) act(u, u.status === "active" ? "suspend" : "allow");
      } }, u.status === "active" ? "Suspend" : "Allow"),
      h("button", { className: "bad", onclick: () => {
        if (prompt(`Deletes ${u.name} and all their sets permanently. Type the username to continue.`) === u.name) act(u, "delete");
      } }, "Delete…")),
  ]), [4, 5, 6]));
  if (!users.length) into.replaceChildren(h("p", { className: "muted" }, "No users found."));
}

draw().catch((e: unknown) => (main.textContent = e instanceof Error ? e.message : String(e)));
