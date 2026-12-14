import { createClient } from "@supabase/supabase-js";

let browserClient: ReturnType<typeof createClient> | undefined;

export function browserSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) throw new Error("Supabase browser configuration is incomplete");
  browserClient ??= createClient(url, key, {
    global: {
      fetch(input, init) {
        const endpoint = new URL(input instanceof Request ? input.url : input);
        if (!endpoint.pathname.startsWith("/auth/v1/")) return fetch(input, init);
        const timeout = AbortSignal.timeout(8000);
        const existingSignal = init?.signal ?? (input instanceof Request ? input.signal : null);
        return fetch(input, { ...init, signal: existingSignal ? AbortSignal.any([existingSignal, timeout]) : timeout });
      },
    },
  });
  return browserClient;
}
