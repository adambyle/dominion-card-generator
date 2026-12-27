// The Support window: what the server costs this month, how much of it has been contributed, and a way to contribute.
// Its link shows only while there are costs. Nothing in the app depends on it, and it never opens by itself.

import type { Support } from "../../server/support";
import type { Api } from "../cloud/api";
import { count } from "../usage/count";
import { h, showPage } from "./ui";

const dollars = (cents: number) => `$${(cents / 100).toFixed(2)}`;

/** What the server costs, how much of it is covered, and what that means. */
export function supportText({ cost, paid, carried }: Support): [cost: string, covered: string, more: string] {
  const have = Math.max(0, paid + carried);
  return [
    `The server costs ${dollars(cost)} this month.`,
    `${dollars(have)} covered this month.${have ? " Thanks so much!" : ""}`,
    have >= cost ? "No more support is needed. Contributions are still welcome, and count toward the next months." : `If you like the app, you can help${have ? " with the rest" : ""}.`,
  ];
}

/** Shows the link if there are costs. Without a server, or when it doesn't answer, it stays hidden. */
export async function offerSupport(button: HTMLElement, api: Api): Promise<void> {
  const n = await api.call<Partial<Support>>("GET", "support").catch(() => null);
  button.hidden = !n?.cost;
}

export async function showSupport(api: Api): Promise<void> {
  count("help", "support");
  const n = await api.call<Partial<Support>>("GET", "support").catch(() => null);
  if (!n?.cost || !n.link) return showPage("Support", [h("p", {}, "The current numbers aren’t available. Try again later.")], "about");
  const s = n as Support, [cost, covered, more] = supportText(s), bar = h("meter", { max: s.cost, value: Math.max(0, Math.min(s.cost, s.paid + s.carried)) });
  bar.setAttribute("aria-label", "Contributed this month");
  showPage("Support", [
    h("p", {}, cost), bar, h("p", {}, h("strong", {}, covered)), h("p", {}, more),
    h("p", {}, "Contributions go only toward running the server, which other small projects of mine use too. They don’t pay for cards, and everything in the app stays free."),
    h("p", {}, h("a", { className: "button", href: s.link, target: "_blank", rel: "noopener", onclick: () => count("help", "contribute") }, "Contribute")),
    h("p", { className: "muted" }, "This opens Buy Me a Coffee. The amounts here are about what is left after its fees."),
  ], "about support");
}
