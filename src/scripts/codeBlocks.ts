import { createSvgIcon } from "@/utils/client";

const COPY_ICON_PATHS = [
  "M7 7m0 2.667a2.667 2.667 0 0 1 2.667 -2.667h8.666a2.667 2.667 0 0 1 2.667 2.667v8.666a2.667 2.667 0 0 1 -2.667 2.667h-8.666a2.667 2.667 0 0 1 -2.667 -2.667z",
  "M4.012 16.737a2.005 2.005 0 0 1 -1.012 -1.737v-10c0 -1.1 .9 -2 2 -2h10c.75 0 1.158 .385 1.5 1",
];

const CHECK_ICON_PATHS = ["M5 12l5 5l10 -10"];

function initCodeBlocks(): void {
  const codeBlocks =
    document.querySelectorAll<HTMLPreElement>("pre.astro-code");
  if (codeBlocks.length === 0) return;

  const copyLabel = document.body.dataset.copyLabel || "Copy";
  const copiedLabel = document.body.dataset.copiedLabel || "Copied";

  for (const codeBlock of codeBlocks) {
    if (codeBlock.querySelector(".code-copy-btn")) continue;

    const code = codeBlock.querySelector("code");
    if (code && !code.hasAttribute("tabindex")) {
      code.setAttribute("tabindex", "0");
    }

    const button = document.createElement("m3e-button");
    button.setAttribute("variant", "tonal");
    button.setAttribute("size", "extra-small");
    button.className = "code-copy-btn";
    button.setAttribute("aria-label", copyLabel);

    const iconWrap = document.createElement("span");
    iconWrap.slot = "icon";
    iconWrap.className = "code-copy-icon";
    iconWrap.setAttribute("aria-hidden", "true");
    iconWrap.append(
      createSvgIcon(COPY_ICON_PATHS, {
        size: 15,
        strokeWidth: 2.1,
        className: "code-copy-svg code-copy-svg-copy",
      }),
      createSvgIcon(CHECK_ICON_PATHS, {
        size: 15,
        strokeWidth: 2.1,
        className: "code-copy-svg code-copy-svg-check",
      })
    );

    const label = document.createElement("span");
    label.className = "code-copy-label";
    label.setAttribute("aria-live", "polite");
    label.textContent = copyLabel;

    button.append(iconWrap, label);

    const syncReserve = () => {
      const width = Math.ceil(button.getBoundingClientRect().width);
      if (width > 0) {
        codeBlock.style.setProperty("--copy-btn-reserve", `${width + 20}px`);
      }
    };

    let resetTimer: ReturnType<typeof setTimeout> | undefined;
    let copyGen = 0;
    button.addEventListener("click", async () => {
      const text = code?.innerText ?? "";
      const gen = ++copyGen;
      try {
        await navigator.clipboard.writeText(text);
        if (gen !== copyGen || !button.isConnected) return;
        label.textContent = copiedLabel;
        button.setAttribute("aria-label", copiedLabel);
        button.dataset.copied = "true";
        syncReserve();
        if (resetTimer !== undefined) clearTimeout(resetTimer);
        resetTimer = setTimeout(() => {
          if (gen !== copyGen || !button.isConnected) return;
          label.textContent = copyLabel;
          button.setAttribute("aria-label", copyLabel);
          delete button.dataset.copied;
          syncReserve();
          resetTimer = undefined;
        }, 1600);
      } catch {
        // Clipboard access may be blocked in insecure or restricted contexts.
      }
    });

    codeBlock.appendChild(button);
    syncReserve();
    void customElements.whenDefined("m3e-button").then(() => {
      requestAnimationFrame(() => {
        if (button.isConnected) syncReserve();
      });
    });
  }
}

document.addEventListener("astro:page-load", initCodeBlocks);
