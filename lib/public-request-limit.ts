import { isIP } from "node:net";

const limits: Record<string, number> = {
  "round/register": 30,
  "round/team-name": 90,
  "round/login": 120,
};
const windows = new Map<string, { count: number; expires: number }>();
const capacity = 4096;

// Configure this only for an ingress that overwrites the header and blocks direct access.
export function publicRequestLimit(request: Request, action: string, now = Date.now()) {
  const limit = limits[action];
  if (request.method !== "POST" || typeof limit !== "number") return null;
  const header = process.env.TRUSTED_CLIENT_IP_HEADER;
  const source = header ? request.headers.get(header)?.trim() : undefined;
  const key = isIP(source ?? "") ? action + ":" + source : action;
  let window = windows.get(key);
  if (!window || window.expires <= now) {
    if (windows.size >= capacity) {
      for (const [id, entry] of windows) {
        if (entry.expires <= now) windows.delete(id);
      }
      if (windows.size >= capacity && !window) return 60;
    }
    window = { count: 0, expires: now + 60_000 };
    windows.set(key, window);
  }
  if (window.count >= limit) return Math.ceil((window.expires - now) / 1000);
  window.count++;
  return null;
}
