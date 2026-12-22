import "@m3e/web/core";
import "@m3e/web/avatar";
import "@m3e/web/breadcrumb";
import "@m3e/web/button";
import "@m3e/web/card";
import "@m3e/web/chips";
import "@m3e/web/divider";
import "@m3e/web/fab";
import "@m3e/web/heading";
import "@m3e/web/icon-button";
import "@m3e/web/loading-indicator";
import "@m3e/web/menu";
import "@m3e/web/progress-indicator";
import "@m3e/web/seekbar";
import "@m3e/web/slider";
import "@m3e/web/tooltip";

// @m3e/web sets box-shadow on both .base and <m3e-elevation> for actionable cards.
const ACTIONABLE_CARD_SHADOW_FIX =
  ":host([actionable]) .base { box-shadow: none; }";

function deduplicateActionableCardShadows(): void {
  const Sheet = window.CSSStyleSheet;
  const CardCtor = customElements.get("m3e-card") as
    (typeof HTMLElement & { elementStyles?: unknown[] }) | undefined;
  if (!Sheet || !CardCtor) return;

  const sheet = new Sheet();
  sheet.replaceSync(ACTIONABLE_CARD_SHADOW_FIX);

  if (Array.isArray(CardCtor.elementStyles)) {
    CardCtor.elementStyles.push(sheet);
  }

  for (const card of document.querySelectorAll("m3e-card[actionable]")) {
    const root = card.shadowRoot;
    if (root && Array.isArray(root.adoptedStyleSheets)) {
      root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
    }
  }
}

deduplicateActionableCardShadows();
