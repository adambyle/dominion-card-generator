// Dev-only: fills the library with examples of everything a set can have. From the browser console:
//
//   await __dcg.seed()      replaces the whole library of this browser and reloads
//
// A feature of sets or cards that is stored gets an example here in the same change.

import { makeIcon } from "../app/icons";
import { chars, costNodes, newElement, elementsFromMarkup, ownIconKey, settleKind, type EditorDoc, type Node, type TextElement } from "../editor/model";
import { mention, partnerOf } from "../library/partners";
import { symbolKey, type Library, type CardRecord } from "../library/library";
import { autoRandomizer } from "../library/randomizer";
import { ownColorKey } from "../render/recolor";

interface Card {
  title: string;
  types: string;
  coin?: number;
  debt?: number;
  potion?: boolean;
  text: string;
  /** Two colors for the made-up picture; without them there is none. */
  art?: [string, string];
  more?: Partial<EditorDoc>;
  /** The color of its text. */
  ink?: "white";
}

/** Text as if it had been typed: bonuses turn bold by themselves. */
function written(text: string): TextElement[] {
  const out = elementsFromMarkup(text);
  for (const e of out) {
    for (const x of e.nodes) delete x.b;
    settleKind(e); // a value alone is large
  }
  return out;
}

/** A made-up picture: a sky, a sun and hills. */
async function picture([sky, land]: [string, string], n: number): Promise<Blob> {
  const c = new OffscreenCanvas(1400, 1000), g = c.getContext("2d")!;
  const fade = g.createLinearGradient(0, 0, 0, 1000);
  fade.addColorStop(0, sky);
  fade.addColorStop(1, "#f4e3c1");
  g.fillStyle = fade;
  g.fillRect(0, 0, 1400, 1000);
  g.fillStyle = "#fff6d8";
  g.beginPath();
  g.arc(300 + ((n * 230) % 800), 260, 90, 0, 7);
  g.fill();
  g.fillStyle = land;
  for (let hill = 0; hill < 3; hill++) {
    g.globalAlpha = 0.45 + hill * 0.27;
    g.beginPath();
    g.moveTo(0, 1000);
    for (let x = 0; x <= 1400; x += 20) g.lineTo(x, 600 + hill * 120 + 80 * Math.sin(x / (170 + hill * 60) + n + hill * 2));
    g.lineTo(1400, 1000);
    g.fill();
  }
  return c.convertToBlob({ type: "image/jpeg", quality: 0.9 });
}

const svg = (body: string) => new Blob([`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${body}</svg>`], { type: "image/svg+xml" });
/** A pearl for costs, with a number; and a small feather. */
const PEARL = '<circle cx="50" cy="50" r="46" fill="#5d86a8" stroke="#24394a" stroke-width="6"/><circle cx="50" cy="50" r="34" fill="#dcecf5"/>';
const FEATHER = '<path d="M84 8C40 10 18 40 20 74l-8 18 7 3 8-17c34 2 58-24 57-70z" fill="#7a4a8c"/><path d="M26 72 72 24" stroke="#e8d8f0" stroke-width="4"/>';

/** The back of the cards of a set: a frame and a moon. */
async function backPicture(w: number, h: number, paper = "#1d2742"): Promise<Blob> {
  const c = new OffscreenCanvas(w, h), g = c.getContext("2d")!;
  g.fillStyle = paper;
  g.fillRect(0, 0, w, h);
  g.strokeStyle = "#c9a95a";
  g.lineWidth = w / 60;
  g.strokeRect(w * 0.08, h * 0.08, w * 0.84, h * 0.84);
  g.fillStyle = "#c9a95a";
  g.beginPath();
  g.arc(w / 2, h / 2, Math.min(w, h) * 0.2, 0, 7);
  g.fill();
  g.fillStyle = paper;
  g.beginPath();
  g.arc(w / 2 + Math.min(w, h) * 0.08, h / 2 - Math.min(w, h) * 0.04, Math.min(w, h) * 0.17, 0, 7);
  g.fill();
  return c.convertToBlob({ type: "image/png" });
}

const MOON = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="M62 8a44 44 0 1 0 30 58A36 36 0 0 1 62 8z"/></svg>';

export async function seed(lib: Library): Promise<void> {
  // sets in the cloud stay there: they are only no longer in this browser
  await lib.store.write({ del: (await lib.store.all<{ id: string }>("cloud")).map((k) => ["cloud", k.id]) });
  for (const s of [...lib.sets]) await lib.deleteSet(s.id);
  await lib.forget((await lib.trash()).map((t) => t.id));

  let n = 0;
  const add = async (setId: string, c: Card): Promise<CardRecord> => {
    const doc = lib.blankCard(setId);
    doc.title = chars(c.title);
    doc.types = chars(c.types);
    if (c.coin !== undefined || c.debt || c.potion) doc.cost = costNodes({ coin: c.coin ?? null, debt: c.debt ?? 0, potion: !!c.potion });
    doc.elements = written(c.text).map((e) => (c.ink ? { ...e, ink: c.ink } : e));
    if (c.art) doc.art = { id: await lib.addArt(await picture(c.art, n++)) };
    return lib.addCard(setId, Object.assign(doc, c.more));
  };
  const set = async (name: string, folder?: string) => {
    const s = await lib.addSet(name);
    if (folder) await lib.updateSet(s.id, { folder });
    return s.id;
  };

  // --- a full set: own icon, own colors, defaults, links, versions, landscapes ---
  const moon = await set("Moonlit Court", "Finished");
  const icon = await lib.addArt(await makeIcon(new Blob([MOON], { type: "image/svg+xml" })));
  await lib.addIcon(moon, { id: icon, name: "Crescent" });
  await lib.putColor(moon, { id: crypto.randomUUID(), name: "Rose", look: { texture: "action", banner: "#c9788f" } });
  const teal = { id: crypto.randomUUID(), name: "Teal", look: { texture: "action" as const, banner: "#4f9c9a" } };
  await lib.putColor(moon, teal);
  const rose = ownColorKey(lib.set(moon)!.colors![0]!.id);
  await lib.updateSet(moon, { defaults: { icon: ownIconKey(icon), creditLeft: chars("Illustration: Example"), creditRight: chars("© 2026 Example") } });

  const lantern = await add(moon, { title: "Lantern Keeper", types: "Action", coin: 3, art: ["#27406b", "#1f3b2d"], text: "+1 Card\n+1 Action\n---\nLook at the top 2 cards of your deck. Discard any number of them and put the rest back in any order." });
  await lib.addVersion(lantern.id, "First draft", { ...lantern.doc, cost: costNodes({ coin: 2, debt: 0, potion: false }), elements: written("+1 Card\n+1 Action") });
  await lib.addVersion(lantern.id, "Costs more", { ...lantern.doc, cost: costNodes({ coin: 4, debt: 0, potion: false }) });
  await add(moon, { title: "Night Garden", types: "Action - Victory", coin: 5, art: ["#40356b", "#2c5a3a"], text: "+2 Cards\n---\n{vp:2}" });
  await add(moon, { title: "Silver Moon", types: "Treasure", coin: 6, art: ["#8fa3bd", "#56657d"], text: "{coin:3}\n---\nWhen you play this, you may trash a card from your hand." });
  await add(moon, { title: "Gate Guard", types: "Action - Reaction", coin: 4, art: ["#6b87a8", "#3d4654"], text: "+2 Cards\n---\nWhen another player plays an Attack card, you may first reveal this from your hand, to be unaffected by it." });
  await add(moon, { title: "Long Vigil", types: "Action - Duration", coin: 5, art: ["#c98544", "#59351f"], text: "At the start of your next turn, +1 Card and {coin:+2}." });
  await add(moon, { title: "Masked Guest", types: "Action - Attack", coin: 5, art: ["#7a3f4f", "#32202c"], text: "+2 Cards\n---\nEach other player discards down to 3 cards in hand.", more: { color1: rose, color2: "none" } });
  await add(moon, { title: "Tide Caller", types: "Action", coin: 4, art: ["#3f8f94", "#1d4a4f"], text: "+1 Card\n+2 Actions", more: { color1: ownColorKey(teal.id), color2: "none" } });
  // more color options in use: a second color, white lettering; and a color with parts tuned by hand
  await add(moon, { title: "Orchard Path", types: "Action", coin: 3, art: ["#a9c98a", "#6a8a3a"], text: "+1 Action\n+1 Buy", more: { color1: "victory", color2: "duration", boxStyle: "edges" } });
  await lib.putColor(moon, { id: crypto.randomUUID(), name: "Ink", look: { texture: "night", banner: "#33405f", grain: 1.4, edge: "#6f7fa8", center: "#cfd6e6", metal: "#8c93a8" } });
  await add(moon, { title: "Sealed Letter", types: "Action", coin: 4, art: ["#4b5a80", "#1f2638"], text: "+3 Cards\n---\nPut a card from your hand onto your deck.", more: { color1: ownColorKey(lib.set(moon)!.colors!.at(-1)!.id), color2: "none" } });
  const page = await add(moon, { title: "Stable Hand", types: "Action - Traveller", coin: 2, art: ["#90b5d1", "#6a7a3a"], text: "+1 Card\n+1 Action" });
  const rider = partnerOf(page.doc, "traveller", "Night Rider", lib.blankCard(moon));
  rider.elements.unshift(...written("+2 Actions\n{coin:+1}")); // above "(This is not in the Supply.)"
  mention(page.doc, "traveller", "Night Rider");
  await lib.saveDoc(page.id, structuredClone(page.doc));
  await lib.link((await lib.addCard(moon, rider, page.id)).id, page.id);
  const heir = await add(moon, { title: "Old Steward", types: "Action", coin: 4, art: ["#a8926a", "#5d4a30"], text: "+1 Card\n+1 Action\n{coin:+1}" });
  const key = partnerOf(heir.doc, "heirloom", "Rusty Key", lib.blankCard(moon));
  key.elements = written("{coin:1}");
  const named = structuredClone(heir.doc);
  mention(named, "heirloom", "Rusty Key");
  await lib.saveDoc(heir.id, named);
  await lib.link((await lib.addCard(moon, key, heir.id)).id, heir.id);
  // a Liaison with its Ally
  const envoy = await add(moon, { title: "Dusk Envoy", types: "Action", coin: 3, art: ["#7f86b8", "#3a3550"], text: "+2 Cards" });
  const guild = partnerOf(envoy.doc, "ally", "Guild of Lamplighters", lib.blankCard(moon));
  guild.elements = written("At the start of your turn, you may spend a Favor, for +1 Buy.");
  const allied = structuredClone(envoy.doc);
  mention(allied, "ally", "Guild of Lamplighters");
  await lib.saveDoc(envoy.id, allied);
  await lib.link((await lib.addCard(moon, guild, envoy.id)).id, envoy.id);
  // a split pile
  const tent = await add(moon, { title: "Lamplit Tent", types: "Action - Dusk", coin: 3, art: ["#c98f5a", "#4a3a5e"], text: "+1 Card\n+2 Actions" });
  const camp = await add(moon, { title: "Sleeping Camp", types: "Victory - Dusk", coin: 5, art: ["#3f4a7a", "#2a3a33"], text: "{vp:2}" });
  await lib.link(camp.id, tent.id);
  await lib.link((await lib.addCard(moon, autoRandomizer(lib, tent.id), tent.id)).id, tent.id);
  await add(moon, { title: "Midnight Feast", types: "Event", coin: 3, art: ["#33406b", "#4d3a2a"], text: "Gain a card costing up to {cost:4}." });
  await add(moon, { title: "Observatory", types: "Landmark", art: ["#2a2f55", "#30344a"], text: "When scoring, 1 {vp} per differently named Night card you have." });

  // colors of types: one of its own, one built in; symbols: a pearl with a number, a feather
  const mist = { id: crypto.randomUUID(), name: "Dream", look: { texture: "action" as const, banner: "#9a8cc4" } };
  await lib.putColor(moon, mist);
  const pearl = await lib.addArt(await makeIcon(svg(PEARL), true)), feather = await lib.addArt(await makeIcon(svg(FEATHER), true));
  await lib.updateSet(moon, {
    typeColors: [{ type: "Dream", color: ownColorKey(mist.id) }, { type: "Relic", color: "treasure" }],
    symbols: [{ id: pearl, name: "Pearl", number: true }, { id: feather, name: "Feather", size: 0.9 }],
    counts: { victory: 8, types: { Dream: 6 } }, backs: { portrait: await lib.addArt(await backPicture(1181, 1819)), landscape: await lib.addArt(await backPicture(1819, 1181)) },
  });
  await lib.updateSet(moon, { rules: `**Dreams** are a type of this set. You pay for them with {symbol:${pearl} 1}, which you keep between turns.\n- Each player starts the game with {symbol:${pearl} 2}.\n- A Dream isn’t a Treasure unless it says so.\n- Put the pile of {symbol:${feather}} beside the supply. It doesn’t count for the end of the game.` });
  const pearls = (v: string): Node => ({ t: "s", s: symbolKey(pearl), v }), quill: Node = { t: "s", s: symbolKey(feather), v: "" };
  const para = (...parts: (string | Node)[]) => newElement("para", parts.flatMap((p) => (typeof p === "string" ? chars(p) : [p])));
  // rules about a card: a list, symbols, bold and italic
  const it = (s: string): Node[] => chars(s).map((n) => ({ ...n, i: true })), strong = (s: string): Node[] => chars(s).map((n) => ({ ...n, b: true }));
  const wisp = [...it("Clarifications for Will-o’-the-Wisp"), ...chars("\n•You may pay "), pearls("2"), ...chars(" only once each time you play this.\n•If you have only "), pearls("1"), ...chars(", you "), ...strong("can’t"), ...chars(" pay.\n•The "), quill, ...chars(" comes from the supply; if there is none, you get nothing.\n•A Reaction that costs "), { t: "s", s: "coin", v: "4" } as Node, ...chars(" isn’t affected.")];
  await add(moon, { title: "Will-o’-the-Wisp", types: "Action - Dream", coin: 2, art: ["#5a5fa0", "#2a2c4d"], text: "", more: { rules: wisp, elements: [para("+1 Card"), para("+1 Action"), para("+1 ", quill), newElement("rule"), para("You may pay ", pearls("2"), " to gain a ", quill, " from the supply.")] } });
  await add(moon, { title: "Drowned Bell", types: "Treasure - Dream", art: ["#3f6f86", "#22343f"], text: "", more: { cost: [{ t: "s", s: "coin", v: "3" }, pearls("2")], elements: [newElement("value", [pearls("3")]), newElement("rule"), para("When you gain this, each other player gets ", pearls("1"), ".")] } });
  await add(moon, { title: "Moon Dial", types: "Relic", coin: 5, art: ["#c7b27a", "#5b4a2a"], text: "{coin:2}\n---\n+1 Buy", more: { copies: 1, back: await lib.addArt(await backPicture(1181, 1819, "#5a2440")) } });
  // the same on both sides; the Dominion back in a set with its own; another card on the back
  await add(moon, { title: "Twin Mirror", types: "Artifact", art: ["#6b8a94", "#2f3e46"], text: "At the start of your turn, +1 Card.", more: { back: "self" } });
  await add(moon, { title: "Stray Copper", types: "Treasure", coin: 0, art: ["#b87b4a", "#5a3a22"], text: "{coin:1}", more: { back: "dominion" } });
  // a Shadow card: its art is on the back too
  await add(moon, { title: "Quiet Step", types: "Action - Shadow", coin: 4, art: ["#4a5d8c", "#1b2238"], text: "+2 Cards\n---\nYou can play this from your deck as if in your hand." });
  const mild = await add(moon, { title: "Restless", types: "State", art: ["#6d7488", "#3b3f4d"], text: "At the start of your turn, discard a card." });
  const worse = await add(moon, { title: "Sleepless", types: "State", art: ["#4a3f5e", "#241f33"], text: "At the start of your turn, discard 2 cards." });
  await lib.setReverse(mild.id, worse.id);

  const coast = await set("Harbor Lights", "Finished");
  await add(coast, { title: "Pilot Boat", types: "Action - Duration", coin: 3, art: ["#79b3cf", "#2f5f78"], text: "+1 Action\n---\nAt the start of your next turn, +2 Cards." });
  await add(coast, { title: "Pearl Diver's Debt", types: "Action", coin: 4, debt: 3, text: "+2 Cards" });
  await add(coast, { title: "Harbor Toll", types: "Action", coin: 4, debt: 3, text: "+2 Cards", more: { level: false } }); // its symbols as printed
  await add(coast, { title: "Smuggled Goods", types: "Treasure", debt: 5, art: ["#b98b5a", "#4b3323"], text: "{coin:2}\n---\n+1 Buy" });
  // its corners should show a ?: the Check section asks for it
  await add(coast, { title: "Tide Chest", types: "Treasure", coin: 5, art: ["#5a8fb9", "#23384b"], text: "+{coin:1} per Action card you have in play." });
  await add(coast, { title: "Tide Pool", types: "Victory", coin: 4, art: ["#8fc7bd", "#356b5f"], text: "Worth 1 {vp} per 3 Action cards you have." });

  // --- full art, a pile marker and mats ---
  const base = await set("Lantern Basics", "Finished");
  const full = (more: Partial<EditorDoc> = {}): Partial<EditorDoc> => ({ shape: "full-art", ...more });
  await add(base, { title: "Gold", types: "Treasure", coin: 6, art: ["#d9a53f", "#8a5a1e"], text: "{coin:3}", more: full() });
  await add(base, { title: "Province", types: "Victory", coin: 8, art: ["#e8b27a", "#3f6b3a"], text: "{vp:6}", more: full() });
  await add(base, { title: "Curse", types: "Curse", coin: 0, art: ["#a9c9c4", "#4a3f5e"], text: "{vp:-1}", more: full() });
  await add(base, { title: "Festival of Lights", types: "Action", coin: 5, art: ["#1b2348", "#0f1730"], text: "+2 Actions\n+1 Buy\n{coin:+2}\n---\nYou may play a Treasure from your hand.", ink: "white", more: full({ textShadow: true, textAt: "bottom" }) });
  await add(base, { title: "Bane", types: "", art: ["#b9a24a", "#3a2c18"], text: "", more: { shape: "pile-marker" } });
  await add(base, { title: "Omen", types: "", art: ["#c98f8f", "#3f1f2a"], text: "", more: { shape: "pile-marker", color1: "reaction" } });
  await add(base, { title: "Lanterns", types: "", art: ["#33406b", "#4d3a2a"], text: "Put a coin token here for each Lantern you light.\nSpend one at any time for {coin:+1}.", more: { shape: "mat" } });
  await add(base, { title: "", types: "", art: ["#6b3a2a", "#2a1a14"], text: "", more: { shape: "mat", outline: "#e0492f" } });

  // --- unfinished work: something for the check to find, old costs, a long name ---
  const odd = await set("Odds and ends", "Ideas");
  await add(odd, { title: "Rough Draft", types: "Action", coin: 4, text: "+2 card\n---\nPut a card from your hand in the graveyard" });
  await add(odd, { title: "Bottled Storm", types: "Action", coin: 3, potion: true, text: "+3 Cards\n+1 Action" });
  await add(odd, { title: "The Very Long Name of a Card", types: "Night - Duration - Attack", coin: 5, text: "Until your next turn, when another player gains a Treasure, they get {debt:+1}." });
  // for SVG and PDF: letters that the card fonts don't have, a multiplier
  await add(odd, { title: "Paper Lantern", types: "Treasure", coin: 5, art: ["#d98c5a", "#5a2f2a"], text: "{coin:×2}\n---\n+1 カードを引く\nYou may trash this. If you do, Taffy the Waiter’s office gives +1 Buy." });
  await add(odd, { title: "", types: "", text: "" });
  // so many symbols that the menus have a window for them
  const herbs = await set("Herbalist's Shelf", "Ideas");
  const HERBS = ["Sage", "Thyme", "Mint", "Basil", "Dill", "Rue", "Yarrow", "Nettle", "Fennel", "Lovage", "Sorrel", "Borage"], KINDS = ["leaf", "root", "seed", "bloom"];
  const shelf = await Promise.all(HERBS.flatMap((herb, i) => KINDS.map(async (kind, k) => {
    const ink = `hsl(${i * 30} 45% ${32 + k * 6}%)`;
    const shape = ['<path d="M50 6C14 30 14 70 50 94 86 70 86 30 50 6z"/>', '<path d="M30 8h40L56 94H44z"/>', '<ellipse cx="50" cy="50" rx="28" ry="42"/>', '<path d="M50 4l13 28 31 4-23 21 6 31-27-15-27 15 6-31L6 36l31-4z"/>'][k]!;
    return { id: await lib.addArt(await makeIcon(svg(`<g fill="${ink}">${shape}</g>`), true)), name: `${herb} ${kind}` };
  })));
  await lib.updateSet(herbs, { symbols: shelf });
  const herb = (i: number): Node => ({ t: "s", s: symbolKey(shelf[i]!.id), v: "" });
  await add(herbs, { title: "Apothecary's Bench", types: "Action", coin: 4, art: ["#7d9a62", "#3f4a2c"], text: "", more: { elements: [para("+2 Cards"), newElement("rule"), para("You may pay ", herb(0), herb(9), " for +1 ", herb(23), ".")] } });
  const alchemy = await set("Second try at Alchemy", "Ideas");
  await add(alchemy, { title: "Copper Still", types: "Action", coin: 2, potion: true, text: "+2 Cards" });

  const first = await set("My cards");
  await add(first, { title: "Village Fair", types: "Action", coin: 4, art: ["#86b6e0", "#5b8a43"], text: "+1 Card\n+2 Actions\n+1 Buy" });

  // --- recently deleted: a set, and cards ---
  const gone = await set("Abandoned Set");
  await add(gone, { title: "Lost Cause", types: "Action", coin: 1, text: "+1 Action" });
  await add(gone, { title: "Dead End", types: "Curse", coin: 0, text: "{vp:-1}" });
  await lib.trashSet(gone);
  const a = await add(coast, { title: "Leaky Barrel", types: "Action", coin: 2, text: "+1 Buy" }), b = await add(coast, { title: "Driftwood", types: "Treasure", coin: 1, text: "{coin:1}" });
  await lib.trashCards([a.id, b.id]);

  localStorage.setItem("dcg.open", lantern.id);
  location.reload();
}
