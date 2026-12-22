// The disclosure: who owns Dominion, how the app was made, and where to report problems.

import { h, showPage } from "./ui";

const link = (text: string, href: string) => h("a", { href, target: "_blank", rel: "noopener" }, text);
export const ISSUES = "https://github.com/adambyle/dominion-card-generator/issues/new";

export function showDisclosure(): void {
  showPage("Disclosure", [
    h("p", {}, "Dominion, by Donald X. Vaccarino, is a property of Rio Grande Games. This is an unofficial fan project, not affiliated with or endorsed by either of them."),
    h("p", {}, "AI assistance was used in the development of this app, including both code and assets (like card backgrounds). Use of this app does not use AI. If you are looking for a Dominion card generator with no AI contribution, consider ",
      link("https://shardofhonor.github.io/dominion-card-generator/", "https://shardofhonor.github.io/dominion-card-generator/"), "."),
    h("p", {}, "This site is maintained by a human (", link("u/adambyle", "https://www.reddit.com/user/adambyle"), " on Reddit). Bug reports and feature requests are highly appreciated; please ",
      link("create an issue on GitHub", ISSUES), "."),
  ], "about");
}
