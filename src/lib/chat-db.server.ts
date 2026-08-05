// Client base de données du salon de discussion.
// En production, la clé service role peut ne pas être injectée : on retombe alors
// sur la clé publiable (les politiques RLS du chat autorisent le salon public).
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

function isOpaqueKey(value: string): boolean {
  return value.startsWith("sb_publishable_") || value.startsWith("sb_secret_");
}

function makeFetch(key: string): typeof fetch {
  return (input, init) => {
    const headers = new Headers(
      typeof Request !== "undefined" && input instanceof Request ? input.headers : undefined,
    );
    if (init?.headers) {
      new Headers(init.headers).forEach((value, name) => headers.set(name, value));
    }
    if (isOpaqueKey(key) && headers.get("Authorization") === `Bearer ${key}`) {
      headers.delete("Authorization");
    }
    headers.set("apikey", key);
    return fetch(input, { ...init, headers });
  };
}

let cached: SupabaseClient<Database> | undefined;

type RuntimeEnv = Record<string, unknown>;

function readEnv(env: RuntimeEnv | undefined, name: string): string | undefined {
  const runtimeValue = env?.[name];
  if (typeof runtimeValue === "string" && runtimeValue.length > 0) return runtimeValue;

  const processValue = process.env[name];
  if (typeof processValue === "string" && processValue.length > 0) return processValue;

  const viteEnv = import.meta.env as Record<string, unknown>;
  const viteValue = viteEnv[name];
  return typeof viteValue === "string" && viteValue.length > 0 ? viteValue : undefined;
}

export function getChatDb(runtimeEnv?: unknown): SupabaseClient<Database> {
  if (cached) return cached;

  const env = runtimeEnv && typeof runtimeEnv === "object" ? runtimeEnv as RuntimeEnv : undefined;
  const url = readEnv(env, "SUPABASE_URL") || readEnv(env, "VITE_SUPABASE_URL");
  const key =
    readEnv(env, "SUPABASE_SERVICE_ROLE_KEY") ||
    readEnv(env, "SUPABASE_PUBLISHABLE_KEY") ||
    readEnv(env, "VITE_SUPABASE_PUBLISHABLE_KEY") ||
    readEnv(env, "SUPABASE_ANON_KEY") ||
    readEnv(env, "VITE_SUPABASE_ANON_KEY");

  if (!url || !key) {
    throw new Error(
      `Configuration base de données manquante (url: ${url ? "ok" : "absent"}, clé: ${key ? "ok" : "absent"}).`,
    );
  }

  cached = createClient<Database>(url, key, {
    global: { fetch: makeFetch(key) },
    auth: { storage: undefined, persistSession: false, autoRefreshToken: false },
  });
  return cached;
}
