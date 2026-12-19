function initThanksSwatches(): void {
  const statusEl = document.getElementById("nord-swatch-status");
  const swatches =
    document.querySelectorAll<HTMLButtonElement>("[data-nord-hex]");
  if (!statusEl || swatches.length === 0) return;

  const defaultHint = statusEl.dataset.defaultHint ?? "";
  const copiedLabel = statusEl.dataset.copiedLabel ?? "Copied";
  let resetTimer: ReturnType<typeof setTimeout> | undefined;

  for (const swatch of swatches) {
    if (swatch.dataset.bound === "true") continue;
    swatch.dataset.bound = "true";

    swatch.addEventListener("click", async () => {
      const hex = swatch.dataset.nordHex;
      if (!hex) return;
      try {
        await navigator.clipboard.writeText(hex);
        for (const other of swatches) {
          delete other.dataset.copied;
        }
        swatch.dataset.copied = "true";
        statusEl.textContent = `${hex} · ${copiedLabel}`;
        statusEl.dataset.state = "copied";

        if (resetTimer !== undefined) clearTimeout(resetTimer);
        resetTimer = setTimeout(() => {
          delete swatch.dataset.copied;
          delete statusEl.dataset.state;
          statusEl.textContent = defaultHint;
          resetTimer = undefined;
        }, 1600);
      } catch {
        // Clipboard access may be blocked in restricted contexts.
      }
    });
  }
}

document.addEventListener("astro:page-load", initThanksSwatches);
