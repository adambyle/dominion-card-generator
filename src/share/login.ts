// The login on pages beside the app: a shared set's, and the one where an agent is allowed.

import { h } from "../app/ui";
import { CloudError, type Api } from "../cloud/api";
import { passwordKey } from "../cloud/password";

/** `google`: goes to Google, if one can log in with it. `again`: what to do once there is an account. */
export function loginForm(api: Api, why: string, google: (() => void) | null, again: string, done: () => unknown): HTMLElement {
  const field = (label: string, own: Partial<HTMLInputElement>, autocomplete: string) => {
    const input = h("input", { required: true, maxLength: 200, ...own });
    input.setAttribute("autocomplete", autocomplete);
    input.setAttribute("autocapitalize", "off");
    return { input, label: h("label", {}, h("span", {}, label), input) };
  };
  const name = field("Username", {}, "username"), password = field("Password", { type: "password" }, "current-password");
  const error = h("p", { className: "wrong" }), button = h("button", { type: "submit" }, "Log in");
  error.setAttribute("role", "alert");
  const form = h("form", { className: "login" }, h("p", {}, why),
    google ? h("button", { type: "button", onclick: google }, "Continue with Google") : null,
    name.label, password.label, error, button, h("p", { className: "muted" }, "No account yet, or forgot your password? ", h("a", { href: "./" }, "Go to the app"), `, then ${again}.`));
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    button.disabled = true;
    error.textContent = "";
    const who = name.input.value.trim();
    void passwordKey(who, password.input.value).then((key) => api.call("POST", "login", { name: who, key })).then(() => {
      if ("BroadcastChannel" in window) new BroadcastChannel("dcg").postMessage("account"); // the editor in another tab
      return done();
    }).catch((e: unknown) => {
      error.textContent = e instanceof CloudError && e.code === "human" ? `Too many attempts. Log in in the app, then ${again}.` : e instanceof Error ? e.message : String(e);
    }).finally(() => (button.disabled = false));
  });
  return form;
}
