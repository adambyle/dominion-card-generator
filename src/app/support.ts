// The Support window: what the server costs this month, how much of it has been contributed, and a way to contribute.
// Its link shows only while there are costs. Nothing in the app depends on it, and it never opens by itself.

import type { Support } from "../../server/support";
import type { Api } from "../cloud/api";
import { count } from "../usage/count";
import { h, showPage } from "./ui";

const dollars = (cents: number) => `$${(cents / 100).toFixed(2)}`;

/** What the server costs, and how much of it is covered. */
export function supportText({ cost, paid, carried }: Support): [cost: string, covered: string] {
  return [`Server expenses this month: ${dollars(cost)}`, `${dollars(Math.max(0, paid + carried))} covered`];
}

/** Shows the link if there are costs. Without a server, or when it doesn't answer, it stays hidden. */
export async function offerSupport(button: HTMLElement, api: Api): Promise<void> {
  const n = await api.call<Partial<Support>>("GET", "support").catch(() => null);
  button.hidden = !n?.cost;
}

export async function showSupport(api: Api): Promise<void> {
  count("help", "support");
  const n = await api.call<Partial<Support>>("GET", "support").catch(() => null);
  if (!n?.cost || !n.link) return showPage("Support", [h("p", {}, "The current numbers are unavailable. Try again later.")], "about");
  const s = n as Support, [cost, covered] = supportText(s), bar = h("meter", { max: s.cost, value: Math.max(0, Math.min(s.cost, s.paid + s.carried)) });
  bar.setAttribute("aria-label", "Covered this month");
  showPage("Support", [
    h("p", {}, cost), bar, h("p", {}, h("strong", {}, covered)),
    h("p", {}, "If you like using this app, consider making a donation. All donations go entirely toward server expenses. This app and its features will always be free."),
    h("p", {}, h("a", { className: "button", href: s.link, target: "_blank", rel: "noopener", onclick: () => count("help", "contribute") }, "Contribute")),
    h("p", { className: "muted" }, "Opens Buy Me a Coffee. Amounts listed in this dialog exclude service fees."),
  ], "about support");
}
