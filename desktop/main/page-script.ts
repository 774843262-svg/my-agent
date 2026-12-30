/// <reference lib="dom" />
/// <reference lib="dom.iterable" />
/**
 * Runs inside the page, in a world its own scripts cannot see. It is sent as text, so it may use nothing from outside.
 * `run` reads the page, or finds and prepares the element for one action.
 */
export function pageScript(request: { kind: "read"; first: number } | { kind: "aim"; ref: string } | { kind: "type"; ref?: string; text: string } | { kind: "select"; ref: string; text: string }) {
  const store = globalThis as unknown as { agentRefs?: Map<string, Element> };
  const clean = (text: string | null | undefined, limit = 200) => (text ?? "").replace(/\s+/g, " ").trim().slice(0, limit);
  const find = (ref: string) => {
    const element = store.agentRefs?.get(ref);
    if (!element?.isConnected) throw new Error("The page changed. Read it again.");
    return element as HTMLElement;
  };
  const secret = (element: Element) => element instanceof HTMLInputElement && (element.type === "password" || /password|one-time-code|cc-/.test(element.autocomplete));

  if (request.kind === "aim") {
    const element = find(request.ref);
    element.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
    const box = element.getBoundingClientRect();
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    let hit = document.elementFromPoint(x, y);
    while (hit?.shadowRoot?.elementFromPoint(x, y) && hit.shadowRoot.elementFromPoint(x, y) !== hit) hit = hit.shadowRoot.elementFromPoint(x, y);
    // A label or an icon inside the button is still the button.
    if (hit && (element.contains(hit) || hit.contains(element) && hit.tagName === "LABEL")) return { x, y };
    element.click();
    return null;
  }
  if (request.kind === "type") {
    const wanted = request.ref ? find(request.ref) : undefined;
    if (wanted && secret(wanted)) throw new Error("Password and card fields are off limits. Ask the user to fill it in.");
    wanted?.scrollIntoView({ block: "center", behavior: "instant" });
    wanted?.focus();
    let element = document.activeElement;
    while (element?.shadowRoot?.activeElement) element = element.shadowRoot.activeElement;
    // The page may move the cursor while it is being placed. From here to the insertion nothing else can run.
    if (wanted && element !== wanted) throw new Error("The page moved the cursor to another field. Nothing was typed.");
    if (!element || element === document.body) throw new Error("Nothing on the page has the cursor. Give a ref.");
    if (element.tagName === "IFRAME") throw new Error("The cursor is inside an embedded page. Ask the user to fill it in.");
    if (secret(element)) throw new Error("Password and card fields are off limits. Ask the user to fill it in.");
    const field = element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement ? element : undefined;
    if (!field && !(element as HTMLElement).isContentEditable) throw new Error("That element does not take text.");
    if (wanted) {
      if (field) field.select();
      else getSelection()?.selectAllChildren(element);
    }
    const done = request.text ? document.execCommand("insertText", false, request.text) : document.execCommand("delete");
    // Dates, numbers and the like only take a whole value.
    if (field && wanted && (!done || field.value !== request.text) && field instanceof HTMLInputElement && !["text", "search", "url", "tel", "email"].includes(field.type)) {
      field.value = request.text;
      for (const type of ["input", "change"]) field.dispatchEvent(new Event(type, { bubbles: true }));
    }
    return null;
  }
  if (request.kind === "select") {
    const element = find(request.ref);
    if (!(element instanceof HTMLSelectElement)) throw new Error("That is not a list. Click it instead.");
    const wanted = clean(request.text).toLowerCase();
    const option = [...element.options].find(item => clean(item.label).toLowerCase() === wanted || item.value.toLowerCase() === wanted);
    if (!option) throw new Error("No such option. Options: " + [...element.options].slice(0, 40).map(item => clean(item.label, 60)).join(", "));
    element.value = option.value;
    for (const type of ["input", "change"]) element.dispatchEvent(new Event(type, { bubbles: true }));
    return null;
  }

  const refs = store.agentRefs = new Map<string, Element>();
  const items: { ref: string; label: string; password?: boolean }[] = [];
  const lines: string[] = [];
  let size = 0;
  let line = "";
  const flush = () => {
    const text = line.replace(/\s+/g, " ").trim();
    line = "";
    if (text && size < 40_000) {
      lines.push(text);
      size += text.length;
    }
  };
  const name = (element: Element): string => {
    const by = element.getAttribute("aria-labelledby")?.split(" ").map(id => document.getElementById(id)?.textContent).join(" ");
    const input = element as HTMLInputElement;
    return clean(element.getAttribute("aria-label") || by || (input.labels?.[0]?.textContent) || input.placeholder || (element as HTMLElement).innerText || element.getAttribute("title") || element.querySelector("img[alt]")?.getAttribute("alt") || input.name || (element instanceof HTMLAnchorElement ? decodeURI(element.pathname).split("/").findLast(Boolean) : ""), 120);
  };
  const blocks = new Set(["ADDRESS", "ARTICLE", "ASIDE", "BLOCKQUOTE", "DD", "DIV", "DL", "DT", "FIGCAPTION", "FIGURE", "FOOTER", "FORM", "H1", "H2", "H3", "H4", "H5", "H6", "HEADER", "HR", "LI", "MAIN", "NAV", "OL", "P", "PRE", "SECTION", "TABLE", "TR", "UL", "BR", "SUMMARY", "DETAILS", "FIELDSET", "DIALOG"]);
  const skip = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "SVG", "HEAD", "CANVAS"]);
  const role = (element: Element) => {
    const given = element.getAttribute("role") ?? "";
    if (element instanceof HTMLAnchorElement && element.href) return "link";
    if (element instanceof HTMLButtonElement || element.tagName === "SUMMARY") return "button";
    if (element instanceof HTMLSelectElement) return "list";
    if (element instanceof HTMLTextAreaElement) return "text box";
    if (element instanceof HTMLInputElement) return element.type === "hidden" ? "" : ["submit", "button", "reset", "image"].includes(element.type) ? "button" : ["checkbox", "radio"].includes(element.type) ? element.type : element.type === "file" ? "file (ask the user)" : "text box";
    if (["button", "link", "checkbox", "radio", "switch", "tab", "menuitem", "option", "combobox", "textbox", "searchbox"].includes(given)) return given;
    if ((element as HTMLElement).isContentEditable && !element.parentElement?.isContentEditable) return "text box";
    return "";
  };
  const visit = (node: Node) => {
    if (size >= 40_000) return;
    if (node.nodeType === Node.TEXT_NODE) {
      line += node.textContent;
      return;
    }
    if (!(node instanceof Element) || skip.has(node.tagName.toUpperCase()) || node.getAttribute("aria-hidden") === "true") return;
    if (!node.checkVisibility({ visibilityProperty: true, opacityProperty: true })) return;
    const block = blocks.has(node.tagName);
    if (block) flush();
    const kind = role(node);
    if (kind) {
      const ref = "e" + (request.first + refs.size);
      const label = name(node);
      const password = secret(node);
      refs.set(ref, node);
      items.push({ ref, label, ...(password && { password }) });
      const input = node as HTMLInputElement;
      const state = [
        password ? "(password or card, off limits)" : kind === "text box" ? "= " + JSON.stringify(clean(input.value ?? node.textContent, 300)) : "",
        node instanceof HTMLSelectElement ? "= " + JSON.stringify(clean(node.selectedOptions[0]?.label, 80)) + " of " + node.options.length : "",
        input.checked === true || node.getAttribute("aria-checked") === "true" || node.getAttribute("aria-selected") === "true" ? "(on)" : "",
        input.disabled === true || node.getAttribute("aria-disabled") === "true" ? "(disabled)" : "",
      ].filter(Boolean).join(" ");
      line += ` [${ref}] ${kind} ${JSON.stringify(label)}${state && " " + state} `;
      if (kind !== "link" && kind !== "option") flush();
    } else if (node.tagName === "IFRAME") {
      line += " (embedded page, not shown) ";
    } else {
      if (/^H[1-6]$/.test(node.tagName)) line += "#".repeat(Number(node.tagName[1])) + " ";
      else if (node.tagName === "LI") line += "- ";
      else if (node.tagName === "IMG") line += node.getAttribute("alt") ? ` (image: ${clean(node.getAttribute("alt"), 80)}) ` : "";
      for (const child of node.shadowRoot ? node.shadowRoot.childNodes : node.childNodes) visit(child);
      if (node.tagName === "TD" || node.tagName === "TH") line += " | ";
    }
    if (block) flush();
  };
  if (document.body) visit(document.body);
  flush();
  const more = Math.round(document.documentElement.scrollHeight / Math.max(1, innerHeight));
  return { url: location.href, title: document.title, text: lines.join("\n") + (size >= 40_000 ? "\n[more text not shown]" : more > 1 ? `\n[page is ${more} screens long; text it loads only while scrolling is not here]` : ""), items };
}
