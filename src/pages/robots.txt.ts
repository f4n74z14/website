import type { APIRoute } from "astro";

const getRobotsTxt = (sitemapURL: URL) => `
User-agent: *
Allow: /
Disallow: /test

Sitemap: ${sitemapURL.href}
`;

export const GET: APIRoute = ({ site, url }) => {
  const sitemapURL = new URL("sitemap-index.xml", site ?? url);
  return new Response(getRobotsTxt(sitemapURL));
};
