import type { Actualite } from "./actualites.types";

const escapeXml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function toRss(items: Actualite[], appBaseUrl: string): string {
  const entries = items
    .map((a) => {
      const url = escapeXml(new URL(`/article/${encodeURIComponent(a.key)}`, appBaseUrl).toString());
      return `    <item>
      <title>${escapeXml(a.title)}</title>
      <link>${url}</link>
      <guid isPermaLink="true">${url}</guid>
      <pubDate>${new Date(a.pubDate).toUTCString()}</pubDate>
      ${a.image ? `<enclosure url="${escapeXml(a.image)}" length="0" type="image/webp" />` : ""}
      <description>${escapeXml(a.title)}</description>
    </item>`;
    })
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>RTCR — Actualités</title>
    <link>https://www.rtcr.net/actualites</link>
    <description>Les dernières actualités de Radio Télévision Communautaire la Référence</description>
    <language>fr</language>
${entries}
  </channel>
</rss>`;
}
