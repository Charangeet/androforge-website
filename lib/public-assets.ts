import { existsSync } from "node:fs";
import { join } from "node:path";

export function publicAsset(path: string) {
  return existsSync(join(process.cwd(), "public", path)) ? "/" + path : undefined;
}
