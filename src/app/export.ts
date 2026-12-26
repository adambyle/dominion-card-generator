// The Export window: which cards, and as what.

import { showExportGuide } from "./help";
import { h } from "./ui";

export type ImageFormat = "png" | "svg" | "pdf";
export type ExportFormat = ImageFormat | "editable" | "single";
export const isImage = (f: ExportFormat): f is ImageFormat => f === "png" || f === "svg" || f === "pdf";
const PREF = "dcg.export";

/** Something that can be exported: cards, or the whole set with what it holds beside them. */
export interface Scope {
  label: string;
  /** How many cards. */
  count: number;
  set: boolean;
}

const GROUPS: [string, (s: Scope) => [ExportFormat, string, string][]][] = [
  ["To look at or share", ({ count }) => [
    ["png", count === 1 ? "PNG image" : "PNG images", count === 1 ? "A picture that works everywhere." : "A picture of each card, in a ZIP file."],
    ["svg", "SVG", `The text stays sharp at any size; the frame and the art are a picture.${count === 1 ? "" : " One file for each card, in a ZIP file."}`],
    ["pdf", "PDF", `The card${count === 1 ? "" : "s"} at real size, black margin included, with text as sharp as in SVG.${count === 1 ? "" : " One card to a page."} For sheets to cut out, use Print… instead.`],
  ]],
  ["To keep, share or edit", ({ count, set }) => [
    ["single", set ? "Set file" : count === 1 ? "Card file" : "Cards file", `Everything in one file, saved versions too. ${set ? "Best for backups and for moving the set." : "Best for sending to someone who uses this app."}`],
    ["editable", "Editable files", "Text to read and edit outside the app, with the pictures as separate files."],
  ]],
];

/** Asks what to export (one of `scopes`, `at` first) and how; null when cancelled. The last format is offered first. `images`: only
 *  pictures, no files that open in the editor. */
export function askExport(scopes: readonly Scope[], at: number, images = false): Promise<{ scope: number; format: ExportFormat } | null> {
  const last = localStorage.getItem(PREF), groups = images ? GROUPS.slice(0, 1) : GROUPS;
  let scope = at, format: ExportFormat = groups.flatMap(([, formats]) => formats(scopes[at]!).map(([f]) => f)).find((f) => f === last) ?? "png";
  return new Promise((ok) => {
    const list = h("div", { className: "formats" });
    const show = () => list.replaceChildren(...groups.map(([title, formats]) => h("fieldset", {}, h("legend", {}, title), ...formats(scopes[scope]!).map(([value, name, text]) => h("label", {},
      h("input", { type: "radio", name: "format", value, checked: value === format, onchange: () => (format = value) }),
      h("span", {}, h("strong", {}, name), text))))));
    const what = h("select", { onchange: () => {
      scope = what.selectedIndex;
      show();
    } }, ...scopes.map((s, i) => new Option(s.label, String(i), false, i === at)));
    const form = h("form", { method: "dialog" },
      h("h2", { id: "export-title" }, "Export"),
      h("label", { className: "what" }, "What", what),
      list,
      h("div", { className: "buttons" },
        h("button", { type: "submit", value: "ok", className: "primary", autofocus: true }, "Export"),
        h("button", { onclick: () => d.close("") }, "Cancel"),
        images ? null : h("button", { className: "guide", onclick: showExportGuide }, "Export guide")));
    const d = h("dialog", { className: "export-dialog", data: { keepFocus: "" } }, form);
    d.setAttribute("aria-labelledby", "export-title");
    d.addEventListener("close", () => {
      d.remove();
      if (d.returnValue !== "ok") return ok(null);
      localStorage.setItem(PREF, format);
      ok({ scope, format });
    });
    show();
    document.body.append(d);
    d.showModal();
  });
}
