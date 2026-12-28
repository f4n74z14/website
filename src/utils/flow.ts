export type FlowTone =
  | "frost"
  | "amber"
  | "coral"
  | "sage"
  | "plum"
  | "neutral";

export type FlowIcon =
  | "compass"
  | "friction"
  | "terminal"
  | "spark"
  | "check"
  | "loop";

const FLOW_TONES: ReadonlySet<FlowTone> = new Set([
  "frost",
  "amber",
  "coral",
  "sage",
  "plum",
  "neutral",
]);

export function resolveFlowTone(tone?: FlowTone): FlowTone {
  return tone && FLOW_TONES.has(tone) ? tone : "frost";
}

export function getFlowIconPaths(icon?: FlowIcon): string[] | null {
  switch (icon) {
    case "compass":
      return [
        "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z",
        "m15.8 8.2-2.2 5.4-5.4 2.2 2.2-5.4 5.4-2.2Z",
      ];
    case "friction":
      return [
        "M7 4.5h10",
        "M7 19.5h10",
        "M8.5 4.5v2.3c0 2.2 3.5 3.4 3.5 5.2s-3.5 3-3.5 5.2v2.3",
        "M15.5 4.5v2.3c0 2.2-3.5 3.4-3.5 5.2s3.5 3 3.5 5.2v2.3",
      ];
    case "terminal":
      return [
        "M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v11a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 17.5v-11Z",
        "m8.5 9.5 3 2.5-3 2.5",
        "M13 14.5h3",
      ];
    case "spark":
      return ["M12 3.5 14 9l5.5 2-5.5 2-2 5.5L10 13l-5.5-2L10 9l2-5.5Z"];
    case "check":
      return ["m5.5 12.5 4.2 4.2L18.5 8"];
    case "loop":
      return [
        "M19.5 11A7.5 7.5 0 0 0 5.3 8.5",
        "M4.5 5v3.8h3.8",
        "M4.5 13a7.5 7.5 0 0 0 14.2 2.5",
        "M19.5 19v-3.8h-3.8",
      ];
    default:
      return null;
  }
}
