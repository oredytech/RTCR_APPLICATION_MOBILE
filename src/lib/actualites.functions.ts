// Articles et alertes : le téléphone les demande directement à www.rtcr.net.
// (Un serveur intermédiaire serait bloqué par la protection anti-robots du site.)
import type { Actualite, ActualitesPage, ArticleDetail } from "./actualites.types";

const ORIGIN = "https://www.rtcr.net";
const TTL_MS = 60 * 1000;
const cache = new Map<string, { at: number; value: unknown }>();

type Block = {
  type: string;
  html?: string;
  text?: string;
  items?: string[];
  ordered?: boolean;
  image?: string;
  alt?: string;
};

type SiteArticle = {
  slug: string;
  title: string;
  image?: string;
  categories?: string[];
  dateTime?: string;
  author?: string;
  blocks?: Block[];
};

async function getJson<T>(path: string): Promise<T> {
  const hit = cache.get(path);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value as T;
  try {
    const res = await fetch(`${ORIGIN}${path}`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) throw new Error(`rtcr.net a répondu ${res.status}`);
    const value = (await res.json()) as T;
    if (cache.size > 200) cache.clear();
    cache.set(path, { at: Date.now(), value });
    return value;
  } catch (error) {
    // Coupure passagère : mieux vaut la dernière version connue que rien.
    if (hit) return hit.value as T;
    throw error;
  }
}

function absolute(url: string | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url, `${ORIGIN}/`).toString();
  } catch {
    return null;
  }
}

// Le site écrit « 31-12-2026 17:47 », heure de Komanda (UTC+2).
function isoDate(value: string | undefined): string {
  const m = /^(\d{2})-(\d{2})-(\d{4})(?:\s+(\d{2}):(\d{2}))?/.exec(value ?? "");
  const date = m ? new Date(`${m[3]}-${m[2]}-${m[1]}T${m[4] ?? "00"}:${m[5] ?? "00"}:00+02:00`) : null;
  return date && !Number.isNaN(date.getTime()) ? date.toISOString() : new Date().toISOString();
}

function summary(a: SiteArticle): Actualite {
  return {
    slug: a.slug,
    key: a.slug,
    title: a.title,
    url: `${ORIGIN}/actualites/${encodeURIComponent(a.slug)}`,
    image: absolute(a.image),
    pubDate: isoDate(a.dateTime),
    categories: a.categories ?? [],
    author: a.author ?? "",
  };
}

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// Le site nettoie déjà le texte des articles ; seconde barrière ici.
function cleanHtml(html: string): string {
  return html
    .replace(/<(script|style|noscript|iframe|object|embed|form)\b[\s\S]*?(<\/\1\s*>|$)/gi, "")
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/(href|src)\s*=\s*(["'])\s*(javascript|vbscript):[^"']*\2/gi, '$1="#"')
    .replace(/(href|src)=(["'])(\/(?!\/)|images\/)/gi, (_m, attr, quote, start) =>
      `${attr}=${quote}${ORIGIN}/${start === "/" ? "" : start}`,
    );
}

function blockHtml(b: Block): string {
  if (b.html) return cleanHtml(b.html);
  const text = escapeHtml(b.text ?? "");
  if (b.type === "heading") return `<h2>${text}</h2>`;
  if (b.type === "quote") return `<blockquote>${text}</blockquote>`;
  if (b.type === "paragraph") return `<p>${text}</p>`;
  if (b.type === "divider") return "<hr />";
  if (b.type === "list") {
    const tag = b.ordered ? "ol" : "ul";
    return `<${tag}>${(b.items ?? []).map((i) => `<li>${escapeHtml(i)}</li>`).join("")}</${tag}>`;
  }
  const src = b.type === "image" ? absolute(b.image) : null;
  return src ? `<img src="${escapeHtml(src)}" alt="${escapeHtml(b.alt ?? "")}" />` : "";
}

async function getActualitesPage(
  { page = 1, category = "", q = "" }: { page?: number; category?: string; q?: string } = {},
): Promise<ActualitesPage> {
  const params = new URLSearchParams({ limit: "20", page: String(page) });
  if (category) params.set("category", category);
  if (q) params.set("q", q);
  const data = await getJson<{
    articles: SiteArticle[];
    page: number;
    totalPages: number;
    categories: string[];
  }>(`/api/articles?${params}`);
  return {
    items: data.articles.map(summary),
    page: data.page,
    totalPages: data.totalPages,
    categories: data.categories,
  };
}

async function getArticle(slug: string): Promise<ArticleDetail> {
  const { article } = await getJson<{ article: SiteArticle }>(
    `/api/articles/${encodeURIComponent(slug)}`,
  );
  return { ...summary(article), slug, html: (article.blocks ?? []).map(blockHtml).join("\n") };
}

async function postJson(path: string, body: unknown): Promise<void> {
  const res = await fetch(`${ORIGIN}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) throw new Error(`rtcr.net a répondu ${res.status}`);
}

export const fetchActualites = ({
  data,
}: { data?: { page?: number; category?: string; q?: string } } = {}) => getActualitesPage(data);

export const fetchArticle = ({ data }: { data: { slug: string } }) => getArticle(data.slug);

export const fetchPushKey = async () =>
  (await getJson<{ publicKey: string }>("/api/push/vapid-public-key")).publicKey;

type Subscription = { endpoint: string; keys: { p256dh: string; auth: string } };

export const registerPush = ({ data }: { data: Subscription }) =>
  postJson("/api/push/subscribe", data);

export const removePush = ({ data }: { data: { endpoint: string } }) =>
  postJson("/api/push/unsubscribe", data);
