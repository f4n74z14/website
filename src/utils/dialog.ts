export type DialogSide = "start" | "end";
export type DialogTone = "frost" | "neutral" | "sage" | "plum";

export function getSpeakerInitial(speaker: string): string {
  const trimmed = speaker.trim();
  if (!trimmed) return "?";
  const firstChar = Array.from(trimmed)[0];
  return firstChar ? firstChar.toLocaleUpperCase() : "?";
}

export function resolveDialogTone(
  side: DialogSide,
  tone?: DialogTone
): DialogTone {
  if (tone) return tone;
  return side === "end" ? "neutral" : "frost";
}

export function getDialogBubbleRadiusClass(
  side: DialogSide,
  grouped = false
): string {
  if (grouped) {
    return side === "end"
      ? "rounded-(--md-sys-shape-corner-large-increased) rounded-se-(--md-sys-shape-corner-small) rounded-ee-(--md-sys-shape-corner-small)"
      : "rounded-(--md-sys-shape-corner-large-increased) rounded-ss-(--md-sys-shape-corner-small) rounded-es-(--md-sys-shape-corner-small)";
  }
  return side === "end"
    ? "rounded-(--md-sys-shape-corner-large-increased) rounded-ee-(--md-sys-shape-corner-small)"
    : "rounded-(--md-sys-shape-corner-large-increased) rounded-es-(--md-sys-shape-corner-small)";
}
