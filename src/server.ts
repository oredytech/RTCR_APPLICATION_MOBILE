import "./lib/error-capture";

import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m.default ?? m) as ServerEntry,
    );
  }
  return serverEntryPromise;
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!isH3SwallowedErrorBody(body)) return response;

  console.error(consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`));
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function isH3SwallowedErrorBody(body: string): boolean {
  try {
    const payload = JSON.parse(body) as { unhandled?: unknown; message?: unknown };
    return payload.unhandled === true && payload.message === "HTTPError";
  } catch {
    return false;
  }
}

type Msg = { id: string; name: string; text: string; ts: number; authorId?: string; senderIp?: string };

type ChatRow = {
  id: string;
  name: string;
  text: string;
  author_id: string | null;
  sender_ip: string | null;
  created_at: string;
};

const TTL_MS = 24 * 60 * 60 * 1000;
const MAX_MESSAGES = 250;

function toMsg(row: ChatRow): Msg {
  return {
    id: row.id,
    name: row.name,
    text: row.text,
    ts: new Date(row.created_at).getTime(),
    authorId: row.author_id ?? undefined,
    senderIp: row.sender_ip ?? undefined,
  };
}

async function getDb(env: unknown) {
  const { getChatDb } = await import("./lib/chat-db.server");
  return getChatDb(env);
}


function getClientIp(request: Request): string {
  const headers = request.headers;
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const candidates = [forwarded, headers.get("cf-connecting-ip"), headers.get("x-real-ip"), headers.get("true-client-ip"), headers.get("x-client-ip")];
  const ip = candidates.find((value): value is string => typeof value === "string" && value.length > 0);
  return ip ?? "unknown";
}

function jsonResponse(body: unknown, status = 200, extraHeaders: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...extraHeaders },
  });
}

const CHAT_PATHS = new Set(["/api/chat", "/api/public/chat"]);

async function handleChatRequest(request: Request, env: unknown): Promise<Response | null> {
  const url = new URL(request.url);
  if (!CHAT_PATHS.has(url.pathname)) {
    return null;
  }

  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: { Allow: "GET, POST, PUT, DELETE, OPTIONS" } });
  }

  try {
    return await chatRequest(request, env);
  } catch (error) {
    // Toute erreur du salon doit rester une réponse JSON : sinon le client reçoit
    // la page d'erreur HTML et affiche « Envoi impossible » sans détail.
    console.error("[chat]", error);
    const detail = error instanceof Error ? error.message : "Erreur inconnue";
    return jsonResponse({ error: "Envoi impossible", detail }, 500, { "cache-control": "no-store" });
  }
}

async function chatRequest(request: Request, env: unknown): Promise<Response> {
  const db = await getDb(env);
  const cutoff = new Date(Date.now() - TTL_MS).toISOString();
  // Filet de sécurité : les messages de plus de 24h ne sont jamais renvoyés
  // (une tâche planifiée les supprime aussi en base toutes les 15 minutes).
  const { error: purgeError } = await db.from("chat_messages").delete().lt("created_at", cutoff);
  if (purgeError) console.error("[chat] purge", purgeError);


  if (request.method === "GET") {
    const { data, error } = await db
      .from("chat_messages")
      .select("id, name, text, author_id, sender_ip, created_at")
      .gte("created_at", cutoff)
      .order("created_at", { ascending: true })
      .limit(MAX_MESSAGES);

    if (error) {
      console.error(error);
      return jsonResponse({ error: "Chargement impossible" }, 500);
    }

    return jsonResponse(
      { messages: ((data ?? []) as ChatRow[]).map(toMsg), viewerIp: getClientIp(request) },
      200,
      { "cache-control": "no-store, max-age=0" },
    );
  }

  if (request.method === "POST") {
    const payload = await request.json().catch(() => null);
    if (
      !payload ||
      typeof payload.text !== "string" ||
      !payload.text.trim() ||
      typeof payload.name !== "string" ||
      typeof payload.clientId !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(payload.clientId)
    ) {
      return jsonResponse({ error: "Payload invalide" }, 400);
    }

    const name = payload.name.trim().slice(0, 24) || "Anonyme";
    const text = payload.text.trim().slice(0, 500);
    const authorId =
      typeof payload.authorId === "string" && payload.authorId.trim() ? payload.authorId.trim() : crypto.randomUUID();

    // Le client conserve cet identifiant pendant les renvois. Si la première
    // requête a été enregistrée mais que sa réponse s'est perdue, on renvoie
    // simplement le même message au lieu d'en créer un second.
    const { data: existing, error: existingError } = await db
      .from("chat_messages")
      .select("id, name, text, author_id, sender_ip, created_at")
      .eq("id", payload.clientId)
      .maybeSingle();

    if (existingError) {
      console.error(existingError);
      return jsonResponse({ error: "Envoi impossible", detail: existingError.message }, 500);
    }
    if (existing) {
      return jsonResponse(toMsg(existing as ChatRow), 200);
    }

    const { data, error } = await db
      .from("chat_messages")
      .insert({ id: payload.clientId, name, text, author_id: authorId, sender_ip: getClientIp(request) })
      .select("id, name, text, author_id, sender_ip, created_at")
      .single();

    if (error?.code === "23505") {
      const { data: duplicate } = await db
        .from("chat_messages")
        .select("id, name, text, author_id, sender_ip, created_at")
        .eq("id", payload.clientId)
        .maybeSingle();
      if (duplicate) return jsonResponse(toMsg(duplicate as ChatRow), 200);
    }

    if (error || !data) {
      console.error(error);
      return jsonResponse({ error: "Envoi impossible", detail: error?.message ?? "insertion vide" }, 500);
    }

    return jsonResponse(toMsg(data as ChatRow), 201);
  }

  if (request.method === "PUT") {
    const payload = await request.json().catch(() => null);
    if (!payload || typeof payload.id !== "string" || typeof payload.text !== "string") {
      return jsonResponse({ error: "Payload invalide" }, 400);
    }

    const { data: existing } = await db
      .from("chat_messages")
      .select("id, name, text, author_id, sender_ip, created_at")
      .eq("id", payload.id)
      .maybeSingle();

    if (!existing) {
      return jsonResponse({ error: "Message introuvable" }, 404);
    }

    const row = existing as ChatRow;
    const payloadAuthorId = typeof payload.authorId === "string" ? payload.authorId.trim() : undefined;
    if (row.author_id) {
      if (!payloadAuthorId || row.author_id !== payloadAuthorId) {
        return jsonResponse({ error: "Non autorisé" }, 403);
      }
    } else if (row.sender_ip !== getClientIp(request)) {
      return jsonResponse({ error: "Non autorisé" }, 403);
    }

    const { data, error } = await db
      .from("chat_messages")
      .update({ text: payload.text.trim().slice(0, 500) })
      .eq("id", payload.id)
      .select("id, name, text, author_id, sender_ip, created_at")
      .single();

    if (error || !data) {
      console.error(error);
      return jsonResponse({ error: "Modification impossible" }, 500);
    }

    return jsonResponse(toMsg(data as ChatRow));
  }

  if (request.method === "DELETE") {
    const payload = await request.json().catch(() => null);
    if (!payload || typeof payload.id !== "string") {
      return jsonResponse({ error: "Payload invalide" }, 400);
    }

    const { data: existing } = await db
      .from("chat_messages")
      .select("id, name, text, author_id, sender_ip, created_at")
      .eq("id", payload.id)
      .maybeSingle();

    if (!existing) {
      return jsonResponse({ error: "Message introuvable" }, 404);
    }

    const row = existing as ChatRow;
    const payloadAuthorId = typeof payload.authorId === "string" ? payload.authorId.trim() : undefined;
    if (!row.author_id || !payloadAuthorId || row.author_id !== payloadAuthorId) {
      return jsonResponse({ error: "Non autorisé" }, 403);
    }

    const { error } = await db.from("chat_messages").delete().eq("id", payload.id);
    if (error) {
      console.error(error);
      return jsonResponse({ error: "Suppression impossible" }, 500);
    }

    return jsonResponse(toMsg(row));
  }

  return jsonResponse({ error: "Méthode non autorisée" }, 405, { Allow: "GET, POST, PUT, DELETE" });
}

export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    try {
      const chatResponse = await handleChatRequest(request, env);
      if (chatResponse) return chatResponse;

      const handler = await getServerEntry();
      const response = await handler.fetch(request, env, ctx);
      return await normalizeCatastrophicSsrResponse(response);
    } catch (error) {
      console.error(error);
      return new Response(renderErrorPage(), {
        status: 500,
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }
  },
};
