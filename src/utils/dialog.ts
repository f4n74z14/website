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
      ? "rounded-[22px] rounded-se-[6px] rounded-ee-[6px]"
      : "rounded-[22px] rounded-ss-[6px] rounded-es-[6px]";
  }
  return side === "end"
    ? "rounded-[22px] rounded-ee-[6px]"
    : "rounded-[22px] rounded-es-[6px]";
}
