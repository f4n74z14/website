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

    const button = document.createElement("button");
    button.type = "button";
    button.className = "code-copy-btn";
    button.textContent = copyLabel;
    button.setAttribute("aria-label", copyLabel);

    let resetTimer: ReturnType<typeof setTimeout> | undefined;
    button.addEventListener("click", async () => {
      const text = code?.innerText ?? "";
      try {
        await navigator.clipboard.writeText(text);
        button.textContent = copiedLabel;
        button.setAttribute("aria-label", copiedLabel);
        button.dataset.copied = "true";
        if (resetTimer !== undefined) clearTimeout(resetTimer);
        resetTimer = setTimeout(() => {
          button.textContent = copyLabel;
          button.setAttribute("aria-label", copyLabel);
          delete button.dataset.copied;
          resetTimer = undefined;
        }, 1200);
      } catch {
        // Clipboard access may be blocked in insecure or restricted contexts.
      }
    });

    codeBlock.appendChild(button);
  }
}

document.addEventListener("astro:page-load", initCodeBlocks);
