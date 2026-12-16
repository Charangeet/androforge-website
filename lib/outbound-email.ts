import { randomUUID } from "node:crypto";
import { z } from "zod";

type Message = {
  id: string;
  recipient: string;
  subject: string;
  textContent: string;
  htmlContent?: string;
  attachment?: { name: "team-pass.png"; content: string };
};

const wrapBase64 = (value: string) => value.match(/.{1,76}/g)?.join("\r\n") ?? "";

function encodeHeader(value: string) {
  // Split at Unicode code points so each encoded word stays within the MIME limit.
  const words = value.match(/[\s\S]{1,11}/gu) ?? [""];
  return words.map(word => "=?UTF-8?B?" + Buffer.from(word).toString("base64") + "?=").join("\r\n ");
}

function gmailMessage(message: Message, sender: { email: string; name: string }) {
  const boundary = randomUUID();
  const alternative = randomUUID();
  const encodePart = (type: string, body: string) => [
    "Content-Type: " + type + "; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    wrapBase64(Buffer.from(body).toString("base64")),
  ];
  const parts = [
    "From: " + encodeHeader(sender.name) + " <" + sender.email + ">",
    "To: " + z.email().parse(message.recipient),
    "Reply-To: " + sender.email,
    "Subject: " + encodeHeader(message.subject),
    "Message-ID: <" + z.uuid().parse(message.id) + "@" + sender.email.split("@")[1] + ">",
    "MIME-Version: 1.0",
    'Content-Type: multipart/mixed; boundary="' + boundary + '"',
    "",
    "--" + boundary,
    'Content-Type: multipart/alternative; boundary="' + alternative + '"',
    "",
    "--" + alternative,
    ...encodePart("text/plain", message.textContent),
  ];
  if (message.htmlContent !== undefined) {
    parts.push("--" + alternative, ...encodePart("text/html", message.htmlContent));
  }
  parts.push("--" + alternative + "--");
  if (message.attachment) {
    parts.push("--" + boundary, "Content-Type: image/png",
      'Content-Disposition: attachment; filename="' + message.attachment.name + '"',
      "Content-Transfer-Encoding: base64", "", wrapBase64(message.attachment.content));
  }
  parts.push("--" + boundary + "--", "");
  return Buffer.from(parts.join("\r\n")).toString("base64url");
}

export async function outboundEmail(requiredEnv: (name: string) => string) {
  const sender = {
    email: z.email().parse(requiredEnv("EMAIL_FROM")),
    name: process.env.EMAIL_FROM_NAME?.trim() || requiredEnv("EVENT_NAME"),
  };
  const provider = process.env.EMAIL_PROVIDER?.trim() || "brevo";
  if (provider === "gmail") {
    const token = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      body: new URLSearchParams({
        client_id: requiredEnv("GMAIL_CLIENT_ID"),
        client_secret: requiredEnv("GMAIL_CLIENT_SECRET"),
        refresh_token: requiredEnv("GMAIL_REFRESH_TOKEN"),
        grant_type: "refresh_token",
      }),
      signal: AbortSignal.timeout(8_000),
    });
    if (!token.ok) throw new Error("Gmail authorization returned HTTP " + token.status);
    const { access_token: accessToken } = z.object({ access_token: z.string().min(1) }).parse(await token.json());
    return async (message: Message) => {
      const response = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
        method: "POST",
        headers: { Authorization: "Bearer " + accessToken, "Content-Type": "application/json" },
        body: JSON.stringify({ raw: gmailMessage(message, sender) }),
        signal: AbortSignal.timeout(8_000),
      });
      return { accepted: response.ok, status: response.status };
    };
  }
  if (provider !== "brevo") throw new Error("Unsupported email provider");
  const apiKey = requiredEnv("BREVO_API_KEY");
  return async ({ id, recipient, attachment, ...content }: Message) => {
    const response = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: { "api-key": apiKey, "Content-Type": "application/json" },
      signal: AbortSignal.timeout(8_000),
      body: JSON.stringify({
        sender, replyTo: sender, to: [{ email: recipient }], ...content,
        headers: { idempotencyKey: id },
        ...(attachment ? { attachment: [attachment] } : {}),
      }),
    });
    const rejected = response.ok ? null : await response.json().catch(() => null);
    const alreadyAccepted = rejected?.code === "duplicate_parameter" &&
      /idempotency/i.test(String(rejected.message ?? ""));
    return { accepted: response.ok || alreadyAccepted, status: response.status };
  };
}
