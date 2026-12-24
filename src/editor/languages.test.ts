import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { englishType } from "./languages";
import { autoBold, cardTypes, chars, colorsOf, newDoc, shapeOf, shownTypes, toCardDoc } from "./model";
import { statsOf } from "../library/stats";
import { mention } from "../library/partners";
import { plain } from "./model";

const card = (types: string) => ({ ...newDoc(), types: chars(types) });
const bold = (text: string) => {
  const n = chars(text), b = autoBold(n);
  return n.map((x, i) => (b[i] ? x.c : "|")).join("").replace(/\|+/g, "|").replace(/^\||\|$/g, "");
};

describe("types in other languages", () => {
  it("color the card as in English, and are shown as typed", () => {
    const d = card("Nacht - Dauer");
    expect(toCardDoc(d)).toMatchObject({ types: ["Night", "Duration"], typeLine: "Nacht - Dauer" });
    expect(colorsOf(d, cardTypes(d), { looks: {} })).toMatchObject({ banner1: "duration", banner2: null, night: true });
    expect([shownTypes(d), statsOf([d]).types.map(([t]) => t)]).toEqual([["Nacht", "Dauer"], ["Dauer", "Nacht"]]);
    expect(cardTypes(card("Aktion - Geld - Nacht"))).toEqual(["Action", "Treasure", "Night"]);
  });
  it("ignore capitals and accents", () => {
    expect(["EVENEMENT", "Événement", "trésor", "Действие", "イベント", "Łup"].map(englishType)).toEqual(["Event", "Event", "Treasure", "Action", "Event", "Loot"]);
  });
  it("choose the shape", () => {
    expect([shapeOf(card("Ereignis")), shapeOf(card("Reaktion"))]).toEqual(["landscape", "portrait"]);
  });
  it("leave English and made-up types alone", () => {
    const { cards } = JSON.parse(readFileSync("assets/cards.json", "utf8")) as { cards: { types: string[] }[] };
    for (const t of new Set(cards.flatMap((c) => c.types))) expect(englishType(t)).toBe(t);
    expect(englishType("Gadget")).toBe("Gadget");
  });
  it("stay in their language when a type is added", () => {
    const d = card("Aktion");
    mention(d, "study", "Jagd");
    expect(plain(d.types)).toBe("Aktion - Learning");
  });
});

describe("bold in other languages", () => {
  it("bolds the bonuses", () => {
    expect(bold("Zu Beginn: + 1 Karte und +2 Aktionen.")).toBe("+ 1 Karte|+2 Aktionen");
    for (const t of ["+1 Kauf", "+3 Käufe", "+1 Carte", "+2 Acciones", "+1 Ação", "+1 Aanschaf", "+3 karty", "+ 1 nákup", "+1 Карта", "+1 カードを引く", "+ 카드 1장", "+ 2 פעולות", "+Aktionen"]) expect(bold(t), t).toBe(t);
    expect(bold("besteed 2 Diensten")).toBe("2 Diensten");
  });
  it("leaves the rest plain, as printed", () => {
    for (const t of ["Spielvorbereitung: Lege 1 Karte ab.", "Überzahlen: Nimm 2 Aktionskarten.", "+1 Kartenlimit", "+1 Karte-Marker", "Nimm 1 Gefallen"]) expect(bold(t), t).toBe("");
  });
});
