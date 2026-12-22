type TooltipHost = HTMLElement & {
  isOpen?: boolean;
  show?: () => void;
  hide?: () => void;
};

let activeTooltip: TooltipHost | null = null;
let activeTrigger: HTMLElement | null = null;
let openScrollY = 0;

function clearActiveTooltip(): void {
  activeTrigger?.removeAttribute("aria-expanded");
  activeTooltip = null;
  activeTrigger = null;
}

function closeActiveTooltip(): void {
  const tooltip = activeTooltip;
  clearActiveTooltip();
  tooltip?.hide?.();
}

function getTooltipFor(trigger: HTMLElement): TooltipHost | null {
  if (!trigger.id) return null;
  const escapedId = CSS.escape(trigger.id);
  return document.querySelector<TooltipHost>(
    `m3e-rich-tooltip[for="${escapedId}"], m3e-tooltip[for="${escapedId}"]`
  );
}

function initTooltips(): void {
  document.addEventListener(
    "click",
    (e: MouseEvent) => {
      const target = e.target instanceof Element ? e.target : null;
      const trigger = target?.closest<HTMLElement>("abbr.custom-tooltip");

      if (!trigger) {
        if (activeTooltip) closeActiveTooltip();
        return;
      }

      const tooltip = getTooltipFor(trigger);
      if (!tooltip) return;

      // Stop before M3E's bubble click handler, which unconditionally hides non-interactive tooltips.
      e.stopPropagation();

      if (activeTooltip === tooltip && tooltip.isOpen) {
        closeActiveTooltip();
        return;
      }

      if (activeTooltip && activeTooltip !== tooltip) {
        closeActiveTooltip();
      }

      tooltip.show?.();
      activeTooltip = tooltip;
      activeTrigger = trigger;
      activeTrigger.setAttribute("aria-expanded", "true");
      openScrollY = window.scrollY;
    },
    { capture: true }
  );

  // Keep aria-expanded synced if M3E closes the active tooltip via hover/focus/other tooltip open.
  document.addEventListener(
    "toggle",
    (e: Event) => {
      const toggleEvent = e as ToggleEvent;
      if (toggleEvent.newState === "closed" && e.target === activeTooltip) {
        clearActiveTooltip();
      }
    },
    { capture: true }
  );

  document.addEventListener("keydown", (e: KeyboardEvent) => {
    if (e.key === "Escape" && activeTooltip) {
      closeActiveTooltip();
    }
  });

  window.addEventListener(
    "scroll",
    () => {
      if (activeTooltip && Math.abs(window.scrollY - openScrollY) > 12) {
        closeActiveTooltip();
      }
    },
    { passive: true }
  );

  document.addEventListener("astro:before-swap", closeActiveTooltip);
}

initTooltips();
