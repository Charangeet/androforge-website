import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { unzipSync } from "fflate";

const archiveUrl = "https://androforge-runtime-pack.vercel.app/androforge-runtime-assets-1eef9a1.zip";
const expectedHash = "e9f8cec8c0e0699af90e8613248ecc174f93b6c1ac07cb4bb85b3dd938853597";

const response = await fetch(archiveUrl, { signal: AbortSignal.timeout(30_000) });
if (!response.ok) throw new Error(`Runtime asset download returned HTTP ${response.status}`);

const archive = new Uint8Array(await response.arrayBuffer());
if (createHash("sha256").update(archive).digest("hex") !== expectedHash) {
  throw new Error("Runtime asset archive failed its SHA-256 check");
}

const files = Object.entries(unzipSync(archive));
for (const [path, bytes] of files) {
  if (!/^public\/(?:[\w.-]+\/)*[\w.-]+$/.test(path) ||
      path.split("/").some(segment => segment === "." || segment === "..")) {
    throw new Error(`Unexpected path in the runtime asset archive: ${path}`);
  }
  await mkdir(dirname(path), { recursive: true });
  try {
    // Files supplied by the checkout take precedence over the archived artwork.
    await writeFile(path, bytes, { flag: "wx" });
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
  }
}
console.log(`Restored runtime assets from the approved ${files.length}-file archive.`);
