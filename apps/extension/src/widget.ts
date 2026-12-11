import { errorText, formatCount } from "./copy";
import type { ClientError } from "./messages";

export type WidgetView =
  | { kind: "consent" }
  | { kind: "loading" }
  | { kind: "ready"; count: number; reacted: boolean; signedIn: boolean }
  | { kind: "error"; error: ClientError };

export type Widget = {
  element: HTMLElement;
  view: WidgetView;
  pending: boolean;
  show(view: WidgetView): void;
  setPending(pending: boolean): void;
  remove(): void;
};

const STYLE = `
  :host { display: flex; align-items: center; }
  button {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    box-sizing: border-box;
    height: 28px;
    margin: 0;
    padding: 0 8px;
    border: 1px solid var(--button-default-borderColor-rest, var(--borderColor-default, #d0d7de));
    border-radius: 6px;
    background: var(--button-default-bgColor-rest, var(--bgColor-default, #f6f8fa));
    color: var(--button-default-fgColor-rest, var(--fgColor-default, #24292f));
    font: 500 12px/20px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    cursor: pointer;
  }
  button:hover {
    background: var(--button-default-bgColor-hover, var(--bgColor-muted, #f3f4f6));
  }
  button[aria-pressed="true"] {
    background: var(--bgColor-accent-muted, #ddf4ff);
    border-color: var(--borderColor-accent-emphasis, #0969da);
  }
  button:focus-visible {
    outline: 2px solid var(--focus-outlineColor, #0969da);
    outline-offset: 2px;
  }
  button:disabled { cursor: progress; }
  .count { font-variant-numeric: tabular-nums; }
`;

export function createWidget(document: Document, onClick: () => void): Widget {
  const element = document.createElement("li");
  element.id = "github-cringe-reaction";
  const shadow = element.attachShadow({ mode: "open" });
  const style = document.createElement("style");
  style.textContent = STYLE;
  const button = document.createElement("button");
  button.type = "button";
  const emoji = document.createElement("span");
  emoji.setAttribute("aria-hidden", "true");
  emoji.textContent = "🤡";
  const count = document.createElement("span");
  count.className = "count";
  button.append(emoji, count);
  shadow.append(style, button);

  const widget: Widget = {
    element,
    view: { kind: "loading" },
    pending: false,
    show(view) {
      widget.view = view;
      paint();
    },
    setPending(pending) {
      widget.pending = pending;
      button.disabled = pending;
      button.setAttribute("aria-busy", pending ? "true" : "false");
    },
    remove() {
      element.remove();
    },
  };

  button.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    onClick();
  });
  widget.show({ kind: "loading" });
  return widget;

  function paint(): void {
    const view = widget.view;
    count.textContent = visibleCount(view);
    button.setAttribute("aria-label", label(view));
    button.title = label(view);
    if (view.kind === "ready" && view.reacted)
      button.setAttribute("aria-pressed", "true");
    else button.setAttribute("aria-pressed", "false");
  }
}

function visibleCount(view: WidgetView): string {
  switch (view.kind) {
    case "consent":
      return "Enable";
    case "loading":
      return "…";
    case "error":
      return "—";
    case "ready":
      return formatCount(view.count);
  }
}

function label(view: WidgetView): string {
  switch (view.kind) {
    case "consent":
      return "Open GitHub Cringe and confirm what data is sent to the server";
    case "loading":
      return "Loading the clown count";
    case "error":
      return errorText(view.error);
    case "ready":
      if (!view.signedIn) {
        return `Clowns: ${formatCount(view.count)}. Sign in from the extension icon to add yours`;
      }
      return view.reacted
        ? `Remove your clown. Current count: ${formatCount(view.count)}`
        : `Add a clown. Current count: ${formatCount(view.count)}`;
  }
}
