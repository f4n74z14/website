import type { ThanksCreditItem } from "@/data/thanks";

export function getCreditMarkSvg(id: ThanksCreditItem["id"]): string {
  switch (id) {
    case "astro":
      return `<path d="M12 3L4.5 20h4.2l1.4-3.5h3.8L15.3 20h4.2L12 3zm0 5.6l1.3 4.9h-2.6L12 8.6z" fill="currentColor" opacity="0.9"/>`;
    case "cloudflare":
      return `<path d="M7.5 17h9.2a3.3 3.3 0 0 0 .4-6.57A5 5 0 0 0 7.4 9.1 3.9 3.9 0 0 0 7.5 17Z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`;
    case "github":
      return `<circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M9 19v-2.2c0-.6.3-1.1.7-1.4-2.1-.3-3.7-1.2-3.7-3.6 0-.9.3-1.7.9-2.3-.1-.3-.4-1.2.1-2.3 0 0 .8-.2 2.4.9a8 8 0 0 1 5.2 0c1.6-1.1 2.4-.9 2.4-.9.5 1.1.2 2 .1 2.3.6.6.9 1.4.9 2.3 0 2.4-1.6 3.3-3.7 3.6.4.3.7.8.7 1.5V19" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>`;
    case "nord":
      return `<path d="M4 17l5-9 3.6 5.4L15 10l5 7H4z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`;
    case "m3":
      return `<rect x="4.5" y="4.5" width="15" height="15" rx="5.5" fill="none" stroke="currentColor" stroke-width="1.7"/><circle cx="12" cy="12" r="3.2" fill="none" stroke="currentColor" stroke-width="1.7"/>`;
    case "audius":
      return `<path d="M5 10v4M8.5 7v10M12 4.5v15M15.5 8v8M19 10.5v3" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>`;
    case "zed":
      return `<path d="M6 6h12L7 18h11" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>`;
    case "ai":
      return `<path d="M12 4l1.9 5.3L19 11l-5.1 1.7L12 18l-1.9-5.3L5 11l5.1-1.7L12 4z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/>`;
    case "microsoft":
      return `<rect x="4.5" y="4.5" width="6.5" height="6.5" rx="1.2" fill="none" stroke="currentColor" stroke-width="1.7"/><rect x="13" y="4.5" width="6.5" height="6.5" rx="1.2" fill="none" stroke="currentColor" stroke-width="1.7"/><rect x="4.5" y="13" width="6.5" height="6.5" rx="1.2" fill="none" stroke="currentColor" stroke-width="1.7"/><rect x="13" y="13" width="6.5" height="6.5" rx="1.2" fill="none" stroke="currentColor" stroke-width="1.7"/>`;
    default:
      return `<circle cx="12" cy="12" r="7" fill="none" stroke="currentColor" stroke-width="1.7"/>`;
  }
}
