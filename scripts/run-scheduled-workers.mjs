const origin = new URL(process.env.APP_URL ?? "");
const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname);
const secret = process.env.EMAIL_JOB_SECRET?.trim();

if ((origin.protocol !== "https:" && !(loopback && origin.protocol === "http:")) ||
    !secret || origin.username || origin.password) {
  throw new Error("Set APP_URL to the HTTPS app origin (or local test URL) and configure EMAIL_JOB_SECRET.");
}

await Promise.all(["email", "announcements"].map(async worker => {
  try {
    const response = await fetch(new URL("/api/jobs/" + worker, origin), {
      method: "POST",
      headers: { Authorization: "Bearer " + secret },
      redirect: "error",
      signal: AbortSignal.timeout(55_000),
    });
    if (!response.ok) throw new Error("HTTP " + response.status);
    console.log(`Worker ${worker} completed.`);
  } catch (error) {
    console.error(`Worker ${worker} failed: ${error instanceof Error ? error.message : "request failed"}`);
    process.exitCode = 1;
  }
}));
