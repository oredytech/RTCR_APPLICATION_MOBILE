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

export function getChatDb(): SupabaseClient<Database> {
  if (cached) return cached;

  const url = process.env["SUPABASE_URL"] || process.env["VITE_SUPABASE_URL"];
  const key =
    process.env["SUPABASE_SERVICE_ROLE_KEY"] ||
    process.env["SUPABASE_PUBLISHABLE_KEY"] ||
    process.env["VITE_SUPABASE_PUBLISHABLE_KEY"] ||
    process.env["SUPABASE_ANON_KEY"] ||
    process.env["VITE_SUPABASE_ANON_KEY"];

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
