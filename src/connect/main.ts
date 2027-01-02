// The page where a user lets an agent, such as Claude, reach their sets (connect.html). The agent sends them here with its request
// in the address; server/agents.ts reads it, and says where to go back to with the answer.

import { h } from "../app/ui";
import { CloudError, makeApi } from "../cloud/api";
import { loginForm } from "../share/login";

interface Asked {
  user: string | null;
  google: boolean;
  name: string;
  /** The site that the agent proved to belong to. */
  site: string | null;
  to: string;
  /** It goes to a program on this computer. */
  local: boolean;
  wrong: string | null;
  /** Where to go if the user doesn't want it. */
  no: string;
}

const main = document.getElementById("main")!, api = makeApi();
const KEPT = "dcg.connect"; // while the user is at Google
const asking = location.search.length > 1 ? location.search : sessionStorage.getItem(KEPT) ?? "";
sessionStorage.removeItem(KEPT);

function message(text: string, ...more: Node[]): void {
  const p = h("p", {}, text);
  p.setAttribute("role", "status");
  main.replaceChildren(h("div", { className: "message" }, p, ...more));
}
const go = (to: string) => {
  location.href = to;
  message("Returning to the agent… You can close this page.");
};

async function start(): Promise<void> {
  if (asking.length < 2) return message("This page opens when you connect an agent. Start from the agent.");
  try {
    const a = await api.call<Asked>("GET", `agents/ask${asking}`);
    if (a.wrong) return message(`${a.name} made an unsupported request (${a.wrong}).`, h("button", { onclick: () => go(a.no) }, `Back to ${a.to}`));
    if (!a.user) {
      const google = () => {
        sessionStorage.setItem(KEPT, asking);
        location.href = "/api/google/start?connect";
      };
      return main.replaceChildren(loginForm(api, `${a.name} is requesting access to your card sets. Log in to continue.`, a.google ? google : null, "connect again from the agent", start));
    }
    ask(a);
  } catch (e) {
    console.error(e);
    message(e instanceof Error ? e.message : String(e), ...(e instanceof CloudError && e.code === "offline" ? [h("button", { onclick: () => void start() }, "Try again")] : []));
  }
}

function ask(a: Asked): void {
  const error = h("p", { className: "wrong" });
  error.setAttribute("role", "alert");
  const yes = h("button", { type: "submit" }, "Allow"), no = h("button", { type: "button", onclick: () => go(a.no) }, "Don’t allow");
  const from = a.local
    ? "The request comes from a program on this computer. Only allow it if you just started connecting from there."
    : `The response goes to ${a.to}. Only allow it if you just started connecting from there.`;
  const form = h("form", { className: "login" },
    h("h1", {}, `Allow ${a.name} to edit your card sets?`),
    h("p", {}, "It can view, edit, and create links to sets that you select for your agents (in the app, under Share). It can also draft single cards and create new sets in your cloud storage. A version of each card is saved before it is changed. You can disconnect it at any time in your account."),
    h("p", {}, a.site || a.local ? from : `${from} The name is provided by the agent and isn’t verified.`),
    error, h("div", { className: "answers" }, yes, no),
    h("p", { className: "muted" }, `Logged in as ${a.user}.`));
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    yes.disabled = no.disabled = true;
    error.textContent = "";
    api.call<{ to: string }>("POST", "agents/allow", Object.fromEntries(new URLSearchParams(asking))).then((r) => go(r.to), (e: unknown) => {
      if (e instanceof CloudError && e.code === "login") return start();
      error.textContent = e instanceof Error ? e.message : String(e);
      yes.disabled = no.disabled = false;
    });
  });
  main.replaceChildren(form);
}
void start();
