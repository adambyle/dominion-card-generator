// The disclosure: who owns Dominion, how the app was made, and where to report problems.

import { h } from "./ui";

const link = (text: string, href: string) => h("a", { href, target: "_blank", rel: "noopener" }, text);

export function showDisclosure(): void {
  const d = h("dialog", { className: "about", data: { keepFocus: "" } }, h("form", { method: "dialog" },
    h("h2", { id: "about-title" }, "Disclosure"),
    h("p", {}, "Dominion, by Donald X. Vaccarino, is a property of Rio Grande Games. This is an unofficial fan project, not affiliated with or endorsed by either of them."),
    h("p", {}, "AI assistance was used in the development of this app, including both code and assets (like card backgrounds). Use of this app does not use AI. If you are looking for a Dominion card generator with no AI contribution, consider ",
      link("https://shardofhonor.github.io/dominion-card-generator/", "https://shardofhonor.github.io/dominion-card-generator/"), "."),
    h("p", {}, "This site is maintained by a human (", link("u/adambyle", "https://www.reddit.com/user/adambyle"), " on Reddit). Bug reports and feature requests are highly appreciated; please ",
      link("create an issue on GitHub", "https://github.com/adambyle/dominion-card-generator/issues/new"), "."),
    h("div", { className: "buttons" }, h("button", { type: "submit", className: "primary", autofocus: true }, "Close"))));
  d.setAttribute("aria-labelledby", "about-title");
  d.addEventListener("pointerdown", (e) => {
    const r = d.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) d.close(); // the backdrop
  });
  d.addEventListener("close", () => d.remove());
  document.body.append(d);
  d.showModal();
}
