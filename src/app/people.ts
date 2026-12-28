// How the other people in a set that is edited live are shown: initials in a square of their color, wherever they are.

import type { Person } from "../cloud/ops";
import { h } from "./ui";

/** White letters are readable on all of them, and none is the blue of one's own selection. One for each who may be there. */
const COLORS = ["#c2263a", "#1b7f3b", "#8a2fc4", "#b8500a", "#0b7a80", "#c21f86", "#7a5a00", "#4a4fc0", "#5b6b1a", "#7b3f2a", "#4a5568"];
export const colorOf = (p: Person): string => COLORS[p.color % COLORS.length]!;

/** The first letters of two words, or of the only one. */
export function initials(name: string): string {
  const words = name.split(/[^\p{L}\p{N}]+/u).filter(Boolean), [a = [...name], b] = words.map((w) => [...w]);
  return (b ? a[0]! + b[0]! : a.slice(0, 2).join("")).toUpperCase();
}

/** Each person once, also with the set open on two computers. */
export const oncePerName = (people: readonly Person[]): Person[] => people.filter((p, i) => people.findIndex((q) => q.name === p.name) === i);

export function badge(p: Person, title: string): HTMLElement {
  const el = h("span", { className: "who", title }, initials(p.name));
  el.setAttribute("aria-label", title);
  el.setAttribute("role", "img");
  el.style.background = colorOf(p);
  return el;
}

/** Puts badges into an element, if they aren't there already. */
export function showBadges(into: HTMLElement, people: readonly Person[], title: (p: Person) => string): void {
  const key = JSON.stringify(people.map((p) => [p.name, p.color, title(p)]));
  if ((into.dataset.key ?? "[]") === key) return;
  into.dataset.key = key;
  into.replaceChildren(...people.map((p) => badge(p, title(p))));
}
