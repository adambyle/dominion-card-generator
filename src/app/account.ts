// The windows about the user's account: logging in, signing up, and the account itself.

import { CloudError, type About, type Api, type CloudUser } from "../cloud/api";
import { passwordKey, passwordProblem } from "../cloud/password";
import { count } from "../usage/count";
import { sizeText } from "./cloudpage";
import { askChoice, h, toast, type Child } from "./ui";

type On = Exclude<About, { off: true }>;
export interface AccountActions {
  api: Api;
  about(): On;
  /** After logging in or signing up. */
  entered(): Promise<void>;
  /** What is shown about the account may have changed. */
  updated(): Promise<void>;
  /** What is lost by logging out here, besides what is always said; may be empty. */
  leaving(): Promise<string>;
  /** Saves everything and logs out. */
  leave(): Promise<void>;
  /** The account is gone. */
  deleted(): Promise<void>;
  downloadAll(): Promise<void>;
}

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const used = (t: number) => new Date(t).toLocaleDateString([], { month: "short", day: "numeric" });

// --- the check for bots ----------------------------------------------------------------------------

interface Turnstile {
  render(at: HTMLElement, options: Record<string, unknown>): string;
  reset(id: string): void;
  remove(id: string): void;
}
let turnstile: Promise<Turnstile> | undefined;
/** Loaded from Cloudflare only when it is needed. */
function loadTurnstile(): Promise<Turnstile> {
  turnstile ??= new Promise((ok, fail) => {
    const s = h("script", { src: "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit" });
    s.onload = () => ok((window as unknown as { turnstile: Turnstile }).turnstile);
    s.onerror = () => {
      turnstile = undefined;
      s.remove();
      fail(new Error("The check for bots couldn't be loaded."));
    };
    document.head.append(s);
  });
  return turnstile;
}

// --- a window with a form ----------------------------------------------------------------------------

interface Field {
  /** The key of the value. Not the name in the page, by which Firefox offers what was typed on any other site. */
  name: string;
  label: string;
  type?: "text" | "password" | "email";
  autocomplete?: string;
  value?: string;
  /** May stay empty. */
  optional?: boolean;
  /** A line below it. */
  hint?: string;
  /** Not shown: tells a password manager whose password it is. */
  hidden?: boolean;
}

interface FormStep {
  title: string;
  before?: Child[];
  fields: Field[];
  human?: boolean;
  after?: Child[];
  button: string;
  danger?: boolean;
  /** Throws with what is wrong; else the window closes, or goes on to another step. */
  send(values: Record<string, string>, human: () => Promise<string>): Promise<FormStep | void>;
}

/** A window that asks for something and stays open until it worked. */
function showForm(first: FormStep, closed?: () => void): { go(step: FormStep): void; close(): void } {
  const d = h("dialog", { className: "account-form", data: { keepFocus: "" } });
  let widget: { t: Turnstile; id: string } | null = null;
  const go = (step: FormStep) => {
    if (widget) widget.t.remove(widget.id);
    widget = null;
    let human = "", busy = false;
    const error = h("p", { className: "note warn" }), box = h("div", { className: "human" });
    error.setAttribute("role", "alert");
    const start = step.fields.findIndex((f) => !f.hidden), boxes: Record<string, HTMLInputElement> = {};
    const inputs = step.fields.map((f, i) => {
      const input = boxes[f.name] = h("input", { type: f.type ?? "text", name: `dominion-generator-${f.name}`, value: f.value ?? "", required: !f.optional, maxLength: 254, autofocus: i === start, spellcheck: false });
      input.setAttribute("autocomplete", f.autocomplete ?? "off");
      input.setAttribute("autocapitalize", "off");
      if (f.hidden) [input.readOnly, input.tabIndex] = [true, -1];
      const label = h("label", { className: f.hidden ? "unseen" : "" }, h("span", {}, f.label), input, f.hint ? h("span", { className: "note" }, f.hint) : null);
      if (f.hidden) label.setAttribute("aria-hidden", "true");
      return label;
    });
    const button = h("button", { type: "submit", className: step.danger ? "danger" : "primary" }, step.button);
    const check = () => void loadTurnstile().then((t) => {
      const sitekey = act!.about().turnstile;
      if (!sitekey || !box.isConnected || widget) return;
      widget = { t, id: t.render(box, { sitekey, callback: (x: string) => (human = x), "expired-callback": () => (human = "") }) };
    }).catch((e: unknown) => (error.textContent = errorText(e)));
    const form = h("form", {}, h("h2", { id: "form-title" }, step.title), ...(step.before ?? []), h("div", { className: "stack" }, ...inputs), box, error,
      h("div", { className: "buttons" }, button, h("button", { onclick: () => d.close() }, "Cancel")), ...(step.after ?? []));
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      if (busy) return;
      busy = button.disabled = true;
      error.textContent = "";
      const values = Object.fromEntries(Object.entries(boxes).map(([k, box]) => [k, box.value]));
      const checked = async () => {
        for (let i = 0; widget && !human && i < 200; i++) await new Promise((ok) => setTimeout(ok, 100)); // it is still looking
        return human;
      };
      step.send(values, checked).then((next) => (next ? go(next) : d.close()), (e: unknown) => {
        error.textContent = errorText(e);
        if (!(e instanceof CloudError)) return; // it never got to the server
        human = "";
        if (widget) widget.t.reset(widget.id); // an answer counts once
        else if (e.code === "human") check();
      }).finally(() => (busy = button.disabled = false));
    });
    d.replaceChildren(form);
    if (step.human) check();
    if (d.open) Object.values(boxes)[start]?.focus();
  };
  d.setAttribute("aria-labelledby", "form-title");
  d.addEventListener("close", () => {
    if (widget) widget.t.remove(widget.id);
    d.remove();
    closed?.();
  });
  go(first);
  document.body.append(d);
  d.showModal();
  return { go, close: () => d.close() };
}

let act: AccountActions | null = null;
export const setAccountActions = (a: AccountActions): void => void (act = a);

const link = (text: string, on: () => void) => h("button", { className: "link", onclick: on }, text);
const NAME: Field = { name: "name", label: "Username", autocomplete: "username" };
const NEW: Field[] = [{ name: "password", label: "New password", type: "password", autocomplete: "new-password" }, { name: "again", label: "New password again", type: "password", autocomplete: "new-password" }];

const EMAIL: Field = { name: "email", label: "Email (optional)", type: "email", autocomplete: "email", optional: true, hint: "For a new password if you forget yours, and to tell you when someone shares a set with you." };
interface Joined {
  recovery: string;
  mail?: boolean;
}

function checkNew(password: string, again: string, name: string): void {
  const problem = passwordProblem(password, name) ?? (password !== again ? "The two passwords aren't the same." : null);
  if (problem) throw new Error(problem);
}

/** The recovery code is shown this once. `email`: what became of the address of a new account. */
function recoveryStep(code: string, done: string, email = ""): FormStep {
  return {
    title: "Your recovery code",
    before: [
      h("p", {}, "Write this down or keep it with your passwords. With it you can set a new password if you forget yours. It isn’t shown again."),
      email ? h("p", {}, email) : null,
      h("output", { className: "code" }, code),
      h("button", { onclick: () => void navigator.clipboard.writeText(code).then(() => toast("Copied the code"), () => toast("Select the code and copy it")) }, "Copy the code"),
    ],
    fields: [], button: "I’ve kept it", send: async () => toast(done),
  };
}

const mailed = (r: Joined, email: string): string =>
  r.mail === undefined ? "" : r.mail ? `We sent a link to ${email}. Open it to confirm the address.` : `The email to ${email} couldn’t be sent. You can try again in your account.`;

const benefits = (): Child[] => [
  h("p", {}, "An account is free and optional. Everything else works without one. With it you can keep sets in the cloud:"),
  h("ul", { className: "benefits" }, h("li", {}, "Work on them from any computer."), h("li", {}, "Get them back if this browser loses its data."), h("li", {}, "You choose which sets. The others stay only in this browser.")),
];

/** `why`: what the user wanted to do that needs an account. `then`: runs when the window has closed and they are logged in. */
export function showLogin(why = "", then?: (joined: boolean) => void): void {
  const a = act!, { google, mail } = a.about();
  let entered: "login" | "signup" | null = null;
  const google1 = google ? [h("button", { className: "wide", onclick: () => (location.href = "/api/google/start") }, "Continue with Google")] : [];
  const said = why ? [h("p", {}, why)] : [];
  const logIn = (): FormStep => ({
    title: "Log in", before: [...said, ...benefits(), ...google1], fields: [NAME, { name: "password", label: "Password", type: "password", autocomplete: "current-password" }], button: "Log in",
    after: [h("p", { className: "links" }, link("Forgot your password?", () => form.go(mail ? forgot() : recover()))), h("div", { className: "join" }, h("span", {}, "New here?"), h("button", { onclick: () => form.go(signUp()) }, "Create an account"))],
    send: async ({ name = "", password = "" }, human) => {
      await a.api.call("POST", "login", { name: name.trim(), key: await passwordKey(name.trim(), password), human: await human() });
      count("cloud", "login");
      await a.entered();
      entered = "login";
    },
  });
  const signUp = (): FormStep => ({
    title: "Create an account",
    before: [...benefits(), ...google1],
    fields: [NAME, { ...NEW[0]!, label: "Password" }, { ...NEW[1]!, label: "Password again" }, ...(mail ? [EMAIL] : [])], human: true, button: "Create account",
    after: [h("p", { className: "links" }, link("I have an account", () => form.go(logIn())), h("a", { href: "./privacy.html", target: "_blank" }, "Privacy"))],
    send: async ({ name = "", password = "", again = "", email = "" }, checked) => {
      checkNew(password, again, name.trim());
      const human = await checked();
      if (!human) throw new Error("The check for bots didn’t finish. Is something in your browser blocking it?");
      const r = await a.api.call<Joined>("POST", "signup", { name: name.trim(), key: await passwordKey(name.trim(), password), human, email });
      count("cloud", "signup");
      await a.entered();
      entered = "signup";
      return recoveryStep(r.recovery, `Welcome, ${name.trim()}`, mailed(r, email));
    },
  });
  const forgot = (): FormStep => ({
    title: "Forgot your password?", before: [h("p", {}, "If your account has a confirmed email address, we send you a link to set a new password.")],
    fields: [{ name: "who", label: "Username or email", autocomplete: "username" }], human: true, button: "Send the link",
    after: [h("p", { className: "links" }, link("Use my recovery code", () => form.go(recover())), link("Back to logging in", () => form.go(logIn())))],
    send: async ({ who = "" }, checked) => {
      await a.api.call("POST", "forgot", { who: who.trim(), human: await checked() });
      return {
        title: "Check your email", fields: [], button: "OK", send: async () => {},
        before: [h("p", {}, "If there is such an account with a confirmed address, a link is on its way. It works for 30 minutes. Look in your spam folder too.")],
        after: [h("p", { className: "links" }, link("Use my recovery code", () => form.go(recover())))],
      };
    },
  });
  const recover = (): FormStep => ({
    title: "Set a new password", before: [h("p", {}, "You need the recovery code you got when you made your account.")],
    fields: [NAME, { name: "code", label: "Recovery code" }, ...NEW], button: "Set password",
    after: [h("p", { className: "links" }, link("Back to logging in", () => form.go(logIn())))],
    send: async ({ name = "", code, password = "", again = "" }) => {
      checkNew(password, again, name.trim());
      const r = await a.api.call<{ recovery: string }>("POST", "recover", { name: name.trim(), code, key: await passwordKey(name.trim(), password) });
      await a.entered();
      entered = "login";
      return recoveryStep(r.recovery, "Your password is changed");
    },
  });
  const form = showForm(logIn(), () => entered && then?.(entered === "signup"));
}

/** Back from Google (server/google.ts); `said` is what it added to the address. */
export function backFromGoogle(said: string): void {
  if (said === "linked") return toast("You can log in with Google now");
  if (said === "taken") return toast("That Google account belongs to another account here.");
  if (said === "suspended") return toast("This account is suspended.");
  if (said === "failed") return toast("Logging in with Google didn’t work. Try again.");
  if (said !== "new") return;
  const a = act!, { mail } = a.about();
  // the address is filled in, and the user can take it out
  void (mail ? a.api.call<{ email: string | null }>("GET", "google/new") : Promise.resolve({ email: null })).then(({ email: own }) => showForm({
    title: "Choose a username", before: [h("p", {}, "This makes a new account that you log in to with Google. If you have an account here already, cancel, log in with your password and add Google in your account.")],
    fields: [NAME, ...(mail ? [{ ...EMAIL, value: own ?? "" }] : [])], button: "Create account", after: [h("p", { className: "links" }, h("a", { href: "./privacy.html", target: "_blank" }, "Privacy"))],
    send: async ({ name = "", email = "" }) => {
      const r = await a.api.call<Joined>("POST", "google/signup", { name: name.trim(), email });
      count("cloud", "signup");
      await a.entered();
      return recoveryStep(r.recovery, `Welcome, ${name.trim()}`, mailed(r, email));
    },
  }), (e: unknown) => toast(errorText(e)));
}

// --- the account ----------------------------------------------------------------------------------------

interface Details {
  usage: { bytes: number; deleted: number };
  quota: number;
  /** An address that waits to be confirmed. */
  pending: string | null;
  agents: { id: string; name: string; seen: number }[];
  sessions: { id: string; seen: number; device: string; current: boolean }[];
}

export async function showAccount(user: CloudUser): Promise<void> {
  const a = act!, d = h("dialog", { className: "page account", data: { keepFocus: "" } });
  const guard = (f: () => Promise<unknown>) => () => void f().catch((e: unknown) => toast(errorText(e)));
  const draw = async (u: CloudUser): Promise<void> => {
    const { usage, quota, pending, agents, sessions } = await a.api.call<Details>("GET", "account");
    const again = async () => {
      await a.updated();
      const now = a.about().user;
      if (now) await draw(now);
      else d.close();
    };
    const meter = h("meter", { value: usage.bytes, max: quota, high: quota * 0.9 });
    meter.setAttribute("aria-label", "Storage used");
    const row = (text: Child, ...more: Child[]) => h("div", { className: "line" }, h("span", {}, text), ...more);
    const password: FormStep = {
      title: u.password ? "Change password" : "Set a password",
      fields: [{ ...NAME, value: u.name, hidden: true }, ...(u.password ? [{ name: "old", label: "Password now", type: "password", autocomplete: "current-password" } as const] : []), ...NEW], button: "Save",
      before: [h("p", {}, "You stay logged in here and are logged out everywhere else. You also get a new recovery code.", agents.length ? " Your agents have to be connected again." : "")],
      send: async ({ old = "", password: next = "", again: twice = "" }) => {
        checkNew(next, twice, u.name);
        const r = await a.api.call<{ recovery: string }>("POST", "password", { ...(u.password ? { key: await passwordKey(u.name, old) } : {}), next: await passwordKey(u.name, next) });
        void again();
        return recoveryStep(r.recovery, "Your password is changed");
      },
    };
    const { mail } = a.about();
    const email: FormStep = {
      title: u.email ? "Change email" : "Add an email", button: "Send the link",
      before: [h("p", {}, "We send a link to the address. Open it to confirm that it is yours.", u.email ? " Until then the old one stays." : "")],
      fields: [{ ...EMAIL, label: "Email", optional: false }, ...(u.password ? [{ name: "password", label: "Password", type: "password", autocomplete: "current-password" } as const] : [])],
      send: async ({ email: to = "", password: p = "" }) => {
        try {
          await a.api.call("POST", "email", { email: to, ...(u.password ? { key: await passwordKey(u.name, p) } : {}) });
        } finally {
          void again();
        }
        toast(`We sent a link to ${to}`);
      },
    };
    const removeEmail = (text: string) => h("button", { onclick: guard(async () => {
      await a.api.call("POST", "email/remove");
      await again();
    }) }, text);
    const remove: FormStep = {
      title: "Delete your account?", danger: true, button: "Delete account",
      before: [h("p", {}, "All your sets in the cloud are deleted for good. The ones in this browser stay in it. To go on, type your username", u.password ? " and password." : ".")],
      fields: [{ name: "name", label: "Username" }, ...(u.password ? [{ name: "password", label: "Password", type: "password", autocomplete: "current-password" } as const] : [])],
      send: async ({ name, password: p = "" }) => {
        await a.api.call("POST", "account/delete", { name: name?.trim(), ...(u.password ? { key: await passwordKey(u.name, p) } : {}) });
        d.close();
        await a.deleted();
        toast("Your account is deleted");
      },
    };
    const out: HTMLButtonElement = h("button", { onclick: guard(async () => {
      if (!(await askChoice("Log out?", `Everything is saved to the cloud first. Then your cloud sets are taken out of this browser, with the saved versions of their cards, which are only kept here. Other sets stay.${await a.leaving()}`, [{ label: "Log out", value: "yes", primary: true }]))) return;
      [out.disabled, out.textContent] = [true, "Saving and logging out…"]; // on a slow connection it takes a while
      try {
        await a.leave();
      } finally {
        [out.disabled, out.textContent] = [false, "Log out"];
      }
      d.close();
      toast("Logged out");
    }) }, "Log out");
    const parts: Child[] = [
      h("h2", { id: "account-title" }, u.name),
      h("h3", {}, "Storage"), meter,
      h("p", { className: "note" }, `${sizeText(usage.bytes)} of ${sizeText(quota)} used${usage.deleted ? `, including ${usage.deleted === 1 ? "a set" : `${usage.deleted} sets`} you deleted in the last 30 days` : ""}`),
      h("h3", {}, "Logging in"),
      row("Password", h("button", { onclick: () => void showForm(password) }, u.password ? "Change…" : "Set…")),
      u.email || (mail && !pending) ? row(u.email ? `Email (${u.email})` : "Email (optional)", mail && !pending ? h("button", { onclick: () => void showForm(email) }, u.email ? "Change…" : "Add…") : null, u.email && !pending ? removeEmail("Remove") : null) : null,
      mail && pending ? row(`${pending}, not confirmed yet`, h("button", { onclick: guard(async () => {
        await a.api.call("POST", "email/again");
        toast(`We sent another link to ${pending}`);
      }) }, "Send again"), removeEmail("Cancel")) : null,
      mail && u.email ? h("label", { className: "line tick" }, "Email me when someone shares a set with me", h("input", { type: "checkbox", checked: u.notify, onchange: (e) => {
        const on = (e.target as HTMLInputElement).checked;
        guard(async () => {
          await a.api.call("POST", "email/notify", { on });
          await a.updated();
        })();
      } })) : null,
      a.about().google || u.google ? row("Google", u.google
        ? h("button", { onclick: guard(async () => {
          await a.api.call("POST", "google/remove");
          await again();
        }) }, "Remove")
        : h("button", { onclick: () => (location.href = "/api/google/start?link") }, "Add…")) : null,
      h("h3", {}, "Where you are logged in"),
      ...sessions.map((s) => row(s.device + (s.current ? " (here)" : `, last used ${used(s.seen)}`), s.current ? null : h("button", { onclick: guard(async () => {
        await a.api.call("DELETE", `sessions/${s.id}`);
        await again();
      }) }, "Log out"))),
      ...(agents.length ? [h("h3", {}, "Connected agents"), ...agents.map((x) => row(`${x.name}, last used ${used(x.seen)}`, h("button", { onclick: guard(async () => {
        await a.api.call("DELETE", `agents/${x.id}`);
        await again();
      }) }, "Disconnect")))] : []),
      h("h3", {}, "Your data"),
      row("All sets in the cloud, as files", h("button", { onclick: guard(a.downloadAll) }, "Download")),
      row("Delete account", h("button", { className: "danger", onclick: () => void showForm(remove) }, "Delete…")),
      h("p", { className: "links" }, h("a", { href: "./privacy.html", target: "_blank" }, "Privacy"), u.admin ? h("a", { href: "./admin.html", target: "_blank" }, "Admin page") : null),
      h("div", { className: "buttons" }, h("button", { className: "primary", autofocus: true, onclick: () => d.close() }, "Close"), out),
    ];
    d.replaceChildren(h("div", {}, ...parts.filter((p): p is Node | string => p !== null && p !== false)));
  };
  await draw(user);
  d.setAttribute("aria-labelledby", "account-title");
  d.addEventListener("close", () => d.remove());
  document.body.append(d);
  d.showModal();
}
