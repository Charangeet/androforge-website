export function publicSettingsCache<T>(load: () => Promise<T>, ttl = 20_000) {
  let current: { expires: number; value: Promise<T> } | undefined;
  return {
    read() {
      if (current && current.expires > Date.now()) return current.value;
      const entry = { expires: Date.now() + ttl, value: load() };
      current = entry;
      void entry.value.catch(() => {
        if (current === entry) current = undefined;
      });
      return entry.value;
    },
    invalidate() { current = undefined; },
  };
}
