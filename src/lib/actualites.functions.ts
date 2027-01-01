import { createServerFn } from "@tanstack/react-start";

type Query = { page?: number; category?: string; q?: string };

export const fetchActualites = createServerFn({ method: "GET" })
  .validator((data: Query | undefined) => ({
    page: Math.max(1, Math.trunc(Number(data?.page)) || 1),
    category: String(data?.category ?? "").slice(0, 60),
    q: String(data?.q ?? "").slice(0, 100),
  }))
  .handler(async ({ data }) => {
    const { getActualitesPage } = await import("./rtcr-api.server");
    return getActualitesPage(data);
  });

export const fetchArticle = createServerFn({ method: "GET" })
  .validator((data: { slug: string }) => {
    if (!data?.slug || typeof data.slug !== "string") throw new Error("slug requis");
    return data;
  })
  .handler(async ({ data }) => {
    const { getArticle } = await import("./rtcr-api.server");
    return getArticle(data.slug);
  });

export const fetchPushKey = createServerFn({ method: "GET" }).handler(async () => {
  const { getPushKey } = await import("./rtcr-api.server");
  return getPushKey();
});

type Subscription = { endpoint: string; keys: { p256dh: string; auth: string } };

// Services d'alertes des navigateurs : toute autre adresse est refusée.
const PUSH_HOSTS =
  /^https:\/\/([a-z0-9-]+\.)*(googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com|push\.apple\.com)\//i;

function checkEndpoint(value: unknown): string {
  const endpoint = String(value ?? "");
  if (endpoint.length > 1000 || !PUSH_HOSTS.test(endpoint)) throw new Error("Abonnement invalide");
  return endpoint;
}

export const registerPush = createServerFn({ method: "POST" })
  .validator((data: Subscription) => ({
    endpoint: checkEndpoint(data?.endpoint),
    keys: {
      p256dh: String(data?.keys?.p256dh ?? "").slice(0, 200),
      auth: String(data?.keys?.auth ?? "").slice(0, 100),
    },
  }))
  .handler(async ({ data }) => {
    const { subscribePush } = await import("./rtcr-api.server");
    await subscribePush(data);
  });

export const removePush = createServerFn({ method: "POST" })
  .validator((data: { endpoint: string }) => ({ endpoint: checkEndpoint(data?.endpoint) }))
  .handler(async ({ data }) => {
    const { unsubscribePush } = await import("./rtcr-api.server");
    await unsubscribePush(data.endpoint);
  });
