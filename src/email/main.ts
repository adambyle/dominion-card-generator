// The page that links in emails open (email.html, server/mail.ts): confirming an address, setting a new password, or no more emails about sharing. It works
// on phones and doesn't load the editor. The link's secret is behind the # of the address, which browsers don't send along.
// Nothing happens before a button is pressed: programs that check emails open links too.

import { h, type Child } from "../app/ui";
import { makeApi } from "../cloud/api";
import { passwordKey, passwordProblem } from "../cloud/password";

const main = document.getElementById("main")!, api = makeApi(), token = location.hash.slice(1);

function show(title: string, ...parts: Child[]): void {
  const heading = h("h1", { tabIndex: -1 }, title);
  main.replaceChildren(heading, ...parts.filter((p): p is Node | string => !!p));
  heading.focus();
}

/** A form that stays, with what is wrong, until it worked. */
function form(button: string, fields: HTMLElement[], send: () => Promise<void>): HTMLFormElement {
  const error = h("p", { className: "warn" }), b = h("button", { type: "submit", className: "primary" }, button);
  error.setAttribute("role", "alert");
  const f = h("form", {}, ...fields, error, b);
  f.addEventListener("submit", (e) => {
    e.preventDefault();
    if (b.disabled) return;
    b.disabled = true;
    error.textContent = "";
    send().catch((e: unknown) => (error.textContent = e instanceof Error ? e.message : String(e))).finally(() => (b.disabled = false));
  });
  return f;
}

function confirmPage(name: string, email: string): void {
  show("Confirm your email address", h("p", {}, `Use ${email} for the account ${name}? It is for a new password if you forget yours, and to tell you when someone shares a set with you.`), form("Confirm", [], async () => {
    await api.call("POST", "email/confirm", { token });
    show("Your address is confirmed", h("p", {}, "If you forget your password, we can now send you a link to set a new one. You can close this page."));
  }));
}

function quietPage(email: string): void {
  show("Stop emails about sharing", h("p", {}, `Send ${email} no more emails when someone shares a set?`), form("Stop these emails", [], async () => {
    await api.call("POST", "email/quiet", { token });
    show("No more emails about sharing", h("p", {}, "In the app, sets shared with you are still in the menu of sets under Manage sets and folders. You can turn the emails on again in your account."));
  }));
}

function resetPage(name: string): void {
  const input = (label: string, own: Partial<HTMLInputElement>, autocomplete: string) => {
    const i = h("input", { required: true, maxLength: 200, ...own });
    i.setAttribute("autocomplete", autocomplete);
    return { i, label: h("label", {}, h("span", {}, label), i) };
  };
  // password managers need to see whose password it is
  const user = input("Username", { value: name, readOnly: true }, "username");
  const one = input("New password", { type: "password" }, "new-password"), two = input("New password again", { type: "password" }, "new-password");
  show("Set a new password", form("Set password", [user.label, one.label, two.label], async () => {
    const problem = passwordProblem(one.i.value, name) ?? (one.i.value !== two.i.value ? "The two passwords aren’t the same." : null);
    if (problem) throw new Error(problem);
    const { recovery } = await api.call<{ recovery: string }>("POST", "reset", { token, key: await passwordKey(name, one.i.value) });
    show("Your password is changed", h("p", {}, "You are logged out everywhere. You also have a new recovery code: keep it with your passwords, as it isn’t shown again."),
      h("output", { className: "code" }, recovery), h("p", {}, h("a", { href: "./" }, "Open the app"), " and log in with the new password."));
  }));
}

async function start(): Promise<void> {
  try {
    const { what, name, email } = await api.call<{ what: "confirm" | "reset" | "quiet"; name: string; email: string }>("POST", "email/link", { token });
    if (what === "confirm") confirmPage(name, email);
    else if (what === "quiet") quietPage(email);
    else resetPage(name);
  } catch (e) {
    show("This didn’t work", h("p", {}, e instanceof Error ? e.message : String(e)), h("button", { onclick: () => location.reload() }, "Try again"));
  }
}
window.addEventListener("hashchange", () => location.reload());
void start();
