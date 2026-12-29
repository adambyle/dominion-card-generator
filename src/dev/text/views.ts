// The tour of the text editor: every view, menu and window of the app, and how to get there. They open through the app's own functions
// (`__dcg.views`, main.ts), never by their words, which may be different by now. A new window or menu gets a line here.

import { setColorMode, setTextBackground } from "../../editor/cardcolors";
import type { Library } from "../../library/library";
import type { DevViews } from "../../main";

interface App {
  lib: Library;
  editor: import("../../editor/editor").Editor;
  views: DevViews;
}
export interface Stage {
  win: Window;
  doc: Document;
  app: App;
  /** Clicks what a selector finds; waits until it is there. */
  click(selector: string, n?: number): Promise<void>;
  wait(selector: string): Promise<HTMLElement>;
  /** Fills in a field as if it had been typed. */
  type(selector: string, text: string, n?: number): Promise<void>;
  /** Opens a card of the example library. */
  card(title: string): Promise<string>;
  set(name: string): Promise<string>;
  /** Opens the menu that a right-click there gives. */
  right(selector: string, n?: number): Promise<void>;
  pause(ms: number): Promise<void>;
  api<T = Record<string, unknown>>(method: string, path: string, body?: unknown): Promise<T>;
}
export interface TextView {
  name: string;
  group: string;
  /** "in": logged in, with sets in the cloud. */
  as: "out" | "in";
  /** The page; the editor without it. */
  page?: string | ((s: Pick<Stage, "api">) => Promise<string>);
  go?(s: Stage): unknown;
}

const list: TextView[] = [];
const add = (group: string, as: TextView["as"], views: Record<string, TextView["go"]>) => {
  for (const [name, go] of Object.entries(views)) list.push({ group, name, as, go });
};
const page = (group: string, as: TextView["as"], name: string, page: TextView["page"], go?: TextView["go"]) => list.push({ group, name, as, page, go });

const SET = "Moonlit Court", CARD = "Lantern Keeper", FULL = "Festival of Lights", MARKER = "Bane", MAT = "Lanterns";
/** Opens the example Randomizer, and gives its id. */
const randomizer = async (s: Stage) => {
  const { id } = s.app.lib.cardsOf(await s.set(SET)).find((c) => c.doc.randomizer)!;
  await s.app.views.openCard(id);
  return id;
};
const menu = (id: string) => async (s: Stage) => {
  await s.card(CARD);
  await s.click(`#menu-${id}`);
};
const view = (v: Parameters<DevViews["showView"]>[0]) => async (s: Stage) => {
  await s.card(CARD);
  s.app.views.showView(v);
};
const part = (id: Parameters<App["editor"]["selectPart"]>[0], title = CARD) => async (s: Stage) => {
  await s.card(title);
  s.app.editor.selectPart(id);
};
const element = (kind: string, title = CARD) => async (s: Stage) => {
  await s.card(title);
  const el = s.app.editor.doc.elements.find((e) => e.kind === kind)!;
  if (kind === "para") s.app.editor.setFocus({ kind: "el", id: el.id });
  else s.app.editor.select(el.id);
};

/** A card with colors by hand. `menu`: the button of its first color is pressed, and then these entries of its menu. */
const colors = (title: string, ...menu: number[]) => async (s: Stage) => {
  await s.card(title);
  const looks = { looks: {} };
  s.app.editor.change("Card color", (d) => {
    setColorMode(d, title === CARD ? "split" : "single", looks);
    setTextBackground(d, "custom", looks);
  });
  if (menu.length) await s.click("#inspector button.pick");
  for (const n of menu.slice(1)) await s.click(".menu button", n);
};

add("The card", "out", {
  "Getting started": async (s) => {
    await s.card(CARD);
    s.app.views.showStart();
  },
  "A card": async (s) => void (await s.card(CARD)),
  "Text of the card": element("para"),
  "Dividing line": element("rule"),
  "Large value": element("value", "Drowned Bell"),
  "Text box": part("text"),
  "Name of the card": part("title"),
  "Types": part("types"),
  "Cost": part("cost"),
  "Cost with several symbols": part("cost", "Pearl Diver's Debt"),
  "Corner of a Treasure": part("cornerLeft", "Silver Moon"),
  "Set icon": part("icon"),
  "Illustration credit": part("creditLeft"),
  "Copyright": part("creditRight"),
  "Heirloom banner": part("heirloom", "Old Steward"),
  "Art": async (s) => {
    await s.card(CARD);
    s.app.editor.setArtActive(true);
  },
  "A card without art": async (s) => {
    await s.card("Rough Draft");
    s.app.editor.setArtActive(true);
  },
  "Landscape": async (s) => void (await s.card("Midnight Feast")),
  "Landscape: its types": part("types", "Midnight Feast"),
  "Colors chosen by hand": colors(CARD),
  "Colors chosen by hand on a landscape": colors("Midnight Feast"),
  "Menu of a color": colors(CARD, 0),
  "Menu of a color: type colors": colors(CARD, 0, 0),
  "Menu of a color: unique colors": colors(CARD, 0, 1),
  "Menu of a color: Dominion type colors": colors(CARD, 0, 2),
  "Traveller": async (s) => void (await s.card("Stable Hand")),
  "Full art": async (s) => void (await s.card(FULL)),
  "Full art: its text": element("para", FULL),
  "Pile marker": async (s) => void (await s.card(MARKER)),
  "Mat": async (s) => void (await s.card(MAT)),
  "Mat: its text": element("para", MAT),
  "Mat with an outline in a player’s color": async (s) => {
    await s.card(MAT);
    s.app.editor.change("Outline", (d) => (d.outline = "#8a5a3c"));
  },
  "Randomizer of a split pile": async (s) => void (await randomizer(s)),
  "Randomizer whose pile has changed": async (s) => {
    await randomizer(s);
    s.app.editor.change("Card text", (d) => {
      const text = d.elements[0]!.nodes, name = "Lamplit Tent"; // its first card
      const at = text.map((x) => (x.t === "c" ? x.c : " ")).join("").indexOf(name);
      if (at < 0) throw new Error("The example Randomizer has other words now");
      text.splice(at, name.length);
    });
  },
  "Randomizer without a pile": async (s) => {
    await s.card(CARD);
    s.app.editor.change("Card", (d) => (d.randomizer = true));
  },
  "Custom type and symbols": async (s) => void (await s.card("Will-o’-the-Wisp")),
  "Double-sided card": async (s) => void (await s.card("Restless")),
  "Card with problems": async (s) => void (await s.card("Rough Draft")),
  "Another card with problems": async (s) => void (await s.card("Tide Chest")),
  "History of the card": async (s) => {
    await s.card(CARD);
    await s.click("#sidebar .tabs button", 1);
  },
  "Empty card": async (s) => {
    const set = await s.set("Odds and ends");
    await s.app.views.openCard(s.app.lib.cardsOf(set).at(-1)!.id);
  },
});

add("Menus", "out", {
  File: menu("file"), Edit: menu("edit"), View: menu("view"), Insert: menu("insert"), Card: menu("card"), Set: menu("set"), Help: menu("help"),
  Zoom: async (s) => {
    await s.card(CARD);
    await s.click("#zoom");
  },
  "Sets": async (s) => {
    await s.card(CARD);
    await s.click("#sidebar .set");
  },
  "Edit, while writing text": async (s) => {
    await element("para")(s);
    await s.click("#menu-edit");
  },
  "Edit, while writing rules": async (s) => {
    await view("rules")(s);
    (await s.wait("#rules [contenteditable]")).focus();
    await s.click("#menu-edit");
  },
  "Edit, with all cards": async (s) => {
    await view("cards")(s);
    await s.click("#menu-edit");
  },
  ...Object.fromEntries((["title", "types", "cost", "icon", "creditLeft", "text", null] as const).map((p) => [`Right-click: ${p ?? "beside the card"}`, async (s: Stage) => {
    await part(p)(s);
    s.app.views.partMenu();
  }])),
  "Right-click: art": async (s) => {
    await s.card(CARD);
    s.app.editor.setArtActive(true);
    s.app.views.partMenu();
  },
  "Right-click: art, when there is none": async (s) => {
    await s.card("Rough Draft");
    s.app.editor.setArtActive(true);
    s.app.views.partMenu();
  },
  "Right-click: corner of a Treasure": async (s) => {
    await part("cornerLeft", "Silver Moon")(s);
    s.app.views.partMenu();
  },
  "Right-click: text": async (s) => {
    await element("para")(s);
    s.app.views.partMenu();
  },
  "Right-click: dividing line": async (s) => {
    await element("rule")(s);
    s.app.views.partMenu();
  },
  "Right-click: card in the list": async (s) => {
    const id = await s.card(CARD);
    s.app.views.cardMenu([id], { x: 200, y: 200 });
  },
  "Right-click: several cards": async (s) => {
    const id = await s.card(CARD);
    s.app.views.cardMenu(s.app.lib.cardsOf(s.app.lib.card(id)!.setId).slice(0, 3).map((c) => c.id), { x: 200, y: 200 });
  },
  "Right-click: list of cards": async (s) => {
    await s.card(CARD);
    s.app.views.listMenu({ x: 200, y: 300 });
  },
  "Linked cards": async (s) => {
    await s.card(CARD);
    s.app.views.linkMenu({ x: 500, y: 200 });
  },
  "Linked cards, when there are some": async (s) => {
    await s.card("Stable Hand");
    s.app.views.linkMenu({ x: 500, y: 200 });
  },
  "Saved version": async (s) => {
    const id = await s.card(CARD), at = await s.wait("#sidebar .set");
    s.app.views.versionMenu((await s.app.lib.versions(id))[0]!, at);
  },
  "Back of a card": async (s) => {
    const id = await s.card(CARD);
    s.app.views.backMenu(id, await s.wait("#sidebar .set"));
  },
  "Linked cards of a split pile": async (s) => {
    await randomizer(s);
    s.app.views.linkMenu({ x: 500, y: 200 });
  },
  "Back of a Randomizer": async (s) => {
    const id = await randomizer(s);
    s.app.views.backMenu(id, await s.wait("#sidebar .set"));
  },
  "Back of a mat": async (s) => {
    const id = await s.card(MAT);
    s.app.views.backMenu(id, await s.wait("#sidebar .set"));
  },
  "Back of a double-sided card": async (s) => {
    const id = await s.card("Restless");
    s.app.views.backMenu(id, await s.wait("#sidebar .set"));
  },
});

add("Views of the set", "out", {
  Rules: view("rules"),
  Gallery: view("cards"),
  Resources: view("style"),
  Print: view("print"),
  "Print: both sides of a card": async (s) => void (await s.app.views.showSides(await s.card(CARD))),
  "Gallery, with mats and pile markers": async (s) => {
    await s.card(MAT);
    s.app.views.showView("cards");
  },
  "Print: both sides of a mat": async (s) => void (await s.app.views.showSides(await s.card(MAT))),
  "Check all cards": async (s) => {
    await s.app.views.openCard(s.app.lib.cardsOf(await s.set("Odds and ends"))[0]!.id);
    s.app.views.showView("cards");
    await s.app.views.startCheck();
  },
  "Resources of a new set": async (s) => {
    await s.card("Village Fair");
    s.app.views.showView("style");
  },
  "Custom color": async (s) => {
    await s.card("Tide Caller");
    s.app.views.tuneColor(s.app.editor.doc.color1!);
  },
  "New custom color": async (s) => {
    await s.card(CARD);
    await s.app.views.newColor("color1", "action");
  },
});

add("Search", "out", {
  "Quick search": async (s) => {
    await s.card(CARD);
    s.app.views.quickSearch();
  },
  // it lists what fits: some searches show all commands
  ...Object.fromEntries(["set", "card", "ma", "e", "o", "zoom", "show"].map((q) => [`Quick search for “${q}”`, async (s: Stage) => {
    await s.card(CARD);
    s.app.views.quickSearch();
    await s.type("dialog.palette input", q);
  }])),
  "Real cards": async (s) => {
    await s.card(CARD);
    s.app.views.chooseReal();
  },
  "Custom symbols": async (s) => {
    await element("para")(s);
    s.app.views.pickSymbol();
  },
  "Move to another set": async (s) => s.app.views.moveCardsTo([await s.card(CARD)]),
});

/** A set that has both, as a whole. */
const printMixed = async (s: Stage) => {
  await s.card(MAT);
  void s.app.views.printCards([]);
  const what = (await s.wait("dialog select")) as HTMLSelectElement;
  what.selectedIndex = 1; // after the selected card
  what.dispatchEvent(new (s.win as Window & typeof globalThis).Event("input", { bubbles: true }));
};
add("Windows", "out", {
  Preferences: menu("preferences"),
  "Export a card": async (s) => void s.app.views.exportAs([await s.card(CARD)]),
  "Export a set": async (s) => {
    await s.card(CARD);
    void s.app.views.exportAs([]);
  },
  ...Object.fromEntries([1, 2, 3, 4].map((n) => [`Export: choice ${n + 1}`, async (s: Stage) => {
    await s.card(CARD);
    void s.app.views.exportAs([]);
    await s.click("dialog input[type=radio]", n);
  }])),
  "Print cards": async (s) => {
    await s.card(CARD);
    void s.app.views.printCards([]);
  },
  "Print cards and mats": printMixed,
  "Print cards and mats, with a printing service": async (s) => {
    await printMixed(s);
    await s.click("dialog input[value=service]");
  },
  "Share, not logged in": async (s) => {
    await s.card(CARD);
    void s.app.views.shareSet();
  },
  "Share: gallery images": async (s) => {
    await s.card(CARD);
    void s.app.views.shareSet();
    await s.click(".share-dialog input[value=gallery]");
  },
  "Share: card images": async (s) => {
    await s.card(CARD);
    void s.app.views.shareSet();
    await s.click(".share-dialog input[value=cards]");
  },
  "Sort cards": async (s) => {
    await s.card(CARD);
    void s.app.views.chooseSort();
  },
  "Save a version": async (s) => {
    await s.card(CARD);
    void s.app.views.saveVersion();
  },
  "New set": async (s) => {
    await s.card(CARD);
    void s.app.views.newSet();
  },
  "Rename set": async (s) => void s.app.views.renameSet(await s.set(SET)),
  "Move set to a folder": async (s) => void s.app.views.fileSet(await s.set(SET)),
  "Delete set": async (s) => void s.app.views.deleteSet(await s.set(SET)),
  "Your sets": async (s) => {
    await s.card(CARD);
    s.app.views.manageSets();
  },
  "Recently deleted": async (s) => {
    await s.card(CARD);
    await s.app.views.openTrash();
  },
  "Name a linked card": async (s) => {
    await s.card(CARD);
    void s.app.views.makePartner("heirloom");
  },
  "Import from the old generator": async (s) => {
    await s.card(CARD);
    void s.app.views.importOld();
  },
});

add("Help", "out", {
  "How to use the editor": async (s) => {
    await s.card(CARD);
    s.app.views.showHelp();
  },
  "Export guide": async (s) => {
    await s.card(CARD);
    s.app.views.showExportGuide();
  },
  "Printing guide": async (s) => {
    await s.card(CARD);
    s.app.views.showPrintGuide();
  },
  Disclosure: (s) => s.click("#disclosure"),
  Support: (s) => s.click("#support:not([hidden])"),
});

const login = async (s: Stage) => {
  await s.card(CARD);
  s.app.views.showAccount();
  await s.wait(".account-form .links button");
};
add("Accounts", "out", {
  "Log in": login,
  "Log in: wrong password": async (s) => {
    await login(s);
    await s.type(".account-form input", "Ada");
    await s.type(".account-form input", "not the password", 1);
    await s.click(".account-form [type=submit]");
  },
  "Create an account": async (s) => {
    await login(s);
    await s.click(".account-form .join button");
  },
  "Forgot your password": async (s) => {
    await login(s);
    await s.click(".account-form .links button");
  },
  "Check your email": async (s) => {
    await login(s);
    await s.click(".account-form .links button");
    await s.type(".account-form input", "Ada");
    await s.pause(3000); // the check for bots
    await s.click(".account-form [type=submit]");
  },
  "Use a recovery code": async (s) => {
    await login(s);
    await s.click(".account-form .links button");
    await s.pause(200);
    await s.click(".account-form .links button");
  },
  "Choose a username, after Google": async (s) => {
    await s.card(CARD);
    const win = s.win as Window & typeof globalThis, real = win.fetch.bind(win); // only Google could give the address
    win.fetch = (url, init) => (String(url).endsWith("google/new") ? Promise.resolve(win.Response.json({ email: "ada@example.com" })) : real(url, init));
    s.app.views.backFromGoogle("new");
    await s.wait(".account-form");
  },
  "Cloud, not logged in": view("cloud"),
});

const share = (kind: string) => async (s: Stage) => {
  await s.card(CARD);
  void s.app.views.shareSet();
  await s.click(`.share-dialog input[value=${kind}]`);
};
const account = async (s: Stage) => {
  await s.card(CARD);
  s.app.views.showAccount();
  await s.wait("dialog.account button");
};
add("Logged in", "in", {
  Cloud: view("cloud"),
  "Cloud, for a set that isn’t there": async (s) => {
    await s.card("Pilot Boat");
    s.app.views.showView("cloud");
  },
  "Your account": account,
  "Change password": async (s) => {
    await account(s);
    await s.click("dialog.account .line button");
  },
  "Change email": async (s) => {
    await account(s);
    await s.click("dialog.account .line button", 1);
  },
  "Delete account": async (s) => {
    await account(s);
    await s.click("dialog.account .line button.danger");
  },
  "Log out": async (s) => {
    await account(s);
    await s.click("dialog.account .buttons button:not(.primary)");
  },
  "Share by link": share("link"),
  "Share with people": share("people"),
  "Share with your agents": share("agents"),
  "Share a set that isn’t in the cloud": async (s) => {
    await s.card("Pilot Boat");
    void s.app.views.shareSet();
  },
  "Sets, with some in the cloud": async (s) => {
    await s.card(CARD);
    await s.click("#sidebar .set");
  },
  "Your sets, with some in the cloud": async (s) => {
    await s.card(CARD);
    s.app.views.manageSets();
  },
  "Menu of a set in the cloud": menu("set"),
  "Take a set out of the cloud": async (s) => void s.app.views.releaseSet(await s.set(SET)),
  "Take the pictures out of the cloud": async (s) => void s.app.views.setCloudPictures(await s.set(SET), false),
  "Delete a set in the cloud": async (s) => void s.app.views.deleteSet(await s.set(SET)),
  "Somebody else’s set": async (s) => {
    await s.app.views.fetchTheirs();
    s.app.views.showView("cloud");
  },
  "Leave somebody else’s set": async (s) => void s.app.views.leaveSet(await s.app.views.fetchTheirs()),
});

page("Other pages", "out", "About", "/about.html");
page("Other pages", "out", "Privacy", "/privacy.html");
page("Other pages", "out", "Page not found", "/404.html");
const shared = async ({ api }: Pick<Stage, "api">) => {
  const { sets } = await api<{ sets: { id: string; name: string }[] }>("GET", "sets"), set = sets.find((x) => x.name === SET)!;
  const link = `sets/${set.id}/link`, has = await api<{ link: string | null }>("GET", link);
  const id = has.link ?? (await api<{ link: string }>("POST", link, {})).link;
  await api("POST", `sets/${set.id}/allow`, { copy: true, export: true });
  return `/share/${id}`;
};
page("Other pages", "in", "Shared set", shared);
page("Other pages", "in", "Shared set: a card", shared, (s) => s.click("main .cards button", 12));
page("Other pages", "in", "Shared set: export", shared, (s) => s.click("main header button", 1));
page("Other pages", "in", "Shared set: print", shared, (s) => s.click("main header button", 2));
page("Other pages", "in", "Shared set: a link that has ended", async () => `/share/${"0".repeat(32)}`);
page("Other pages", "out", "Shared with one person", async () => `/share.html#p${"0".repeat(32)}`);
const agent = async () => {
  const back = "http://localhost:9999/back";
  const r = (await (await fetch("/api/agents/register", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ client_name: "Claude", redirect_uris: [back] }) })).json()) as { client_id: string };
  return `/connect.html?${new URLSearchParams({ response_type: "code", client_id: r.client_id, redirect_uri: back, code_challenge: "a".repeat(43), code_challenge_method: "S256", state: "x", resource: `${location.origin}/mcp` })}`;
};
page("Other pages", "in", "Connect an agent", agent);
page("Other pages", "out", "Connect an agent, not logged in", agent);
page("Other pages", "out", "Connect an agent: opened by hand", "/connect.html");
const emailed = (what: string) => async () => {
  const all = (await (await fetch("/dev/text/emails", { headers: { "x-text-editor": "1" } })).json()) as { subject: string; text: string }[];
  // which email a link is in depends on what it is for, and that is asked for here
  for (const link of all.flatMap((e) => [...e.text.matchAll(/\/email\.html#(\w+)/g)].map((m) => m[1]!))) {
    const r = await fetch("/api/email/link", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token: link }) });
    if (r.ok && ((await r.json()) as { what: string }).what === what) return `/email.html#${link}`;
  }
  return "/email.html#none";
};
page("Other pages", "out", "From an email: new password", emailed("reset"));
page("Other pages", "out", "From an email: confirm the address", emailed("confirm"));
page("Other pages", "out", "From an email: no more emails", emailed("quiet"));
page("Other pages", "out", "From an email: an old link", "/email.html#none");
page("Other pages", "in", "Emails", "/dev/emails.html");
page("Other pages", "in", "Admin", "/admin.html");

export const VIEWS = list;
