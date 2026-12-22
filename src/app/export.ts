// Choosing how to export cards or a set.

import { showExportGuide } from "./help";
import { h } from "./ui";

export type ExportFormat = "image" | "readable" | "exact";
const PREF = "dcg.export";

const about = (what: "card" | "cards" | "set"): [ExportFormat, string, string][] => [
  ["image", what === "card" ? "Image" : "Images", what === "card" ? "A PNG picture of the card." : "A PNG picture of each card, in a ZIP file."],
  ["readable", "Human-readable", what === "card"
    ? "Text you can read and edit outside the app, with the pictures as separate files."
    : "A text file for each card that you can read and edit outside the app, with the pictures as separate files."],
  ["exact", "Exact layout", what === "set"
    ? "One file with everything inside, pictures and saved versions too. Best for backups and for moving the set."
    : "One file with everything inside, pictures and saved versions too. Best for sending to someone who uses this app."],
];

/** Asks for the format; null when cancelled. The last choice is offered first. */
export function askExport(title: string, what: "card" | "cards" | "set"): Promise<ExportFormat | null> {
  const formats = about(what), last = localStorage.getItem(PREF), first = formats.find(([f]) => f === last)?.[0] ?? "image";
  return new Promise((ok) => {
    const form = h("form", { method: "dialog" },
      h("h2", { id: "export-title" }, title),
      h("div", { className: "formats" }, ...formats.map(([value, name, text]) => h("label", {},
        h("input", { type: "radio", name: "format", value, checked: value === first, autofocus: value === first }),
        h("span", {}, h("strong", {}, name), text)))),
      h("div", { className: "buttons" },
        h("button", { type: "submit", value: "ok", className: "primary" }, "Export"),
        h("button", { onclick: () => d.close("") }, "Cancel"),
        h("button", { className: "guide", onclick: showExportGuide }, "Export guide")));
    const d = h("dialog", { className: "export-dialog", data: { keepFocus: "" } }, form);
    d.setAttribute("aria-labelledby", "export-title");
    d.addEventListener("close", () => {
      d.remove();
      if (d.returnValue !== "ok") return ok(null);
      const chosen = new FormData(form).get("format") as ExportFormat;
      localStorage.setItem(PREF, chosen);
      ok(chosen);
    });
    document.body.append(d);
    d.showModal();
  });
}
