import type { VercelRequest, VercelResponse } from "@vercel/node";
import { createHmac, timingSafeEqual } from "node:crypto";

const DASHBOARD_KEY = "runwal";
const ACCOUNT_IDS = [28982];
const LAUNCH_COOKIE = "hq_dash_session";
const ISSUER = "limechat-hq";
const AUDIENCE = "limechat-external-dashboard";

function secret() {
  return (process.env.HQ_EXTERNAL_DASHBOARD_LAUNCH_SECRET || process.env.HQ_LAUNCH_SECRET || "").trim();
}

function b64url(buf: Buffer | string) {
  return Buffer.from(buf).toString("base64url");
}

function verify(token: string, sec: string) {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [h, p, s] = parts as [string, string, string];
  const expected = createHmac("sha256", sec).update(`${h}.${p}`).digest();
  const actual = Buffer.from(s, "base64url");
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;
  const payload = JSON.parse(Buffer.from(p, "base64url").toString("utf8"));
  if (payload.iss !== ISSUER || payload.aud !== AUDIENCE || payload.dash !== DASHBOARD_KEY) return null;
  const accounts = (payload.accounts || []).filter((id: number) => ACCOUNT_IDS.includes(id));
  if (!accounts.length) return null;
  return { email: String(payload.email || ""), accounts };
}

export default function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "GET") {
    res.statusCode = 405;
    return res.end();
  }
  const token = String(req.query.token || "");
  const next = String(req.query.next || "/");
  const safeNext = next.startsWith("/") && !next.startsWith("//") ? next : "/";
  const sec = secret();
  if (!sec) {
    res.statusCode = 302;
    res.setHeader("Location", safeNext);
    return res.end();
  }
  const claims = verify(token, sec);
  if (!claims) {
    res.statusCode = 302;
    res.setHeader("Location", `/?launch_error=invalid_token`);
    return res.end();
  }
  const exp = Math.floor(Date.now() / 1000) + 60 * 60 * 12;
  const body = b64url(JSON.stringify({ v: 1, email: claims.email, accounts: claims.accounts, dash: DASHBOARD_KEY, exp }));
  const sig = b64url(createHmac("sha256", sec).update(body).digest());
  const cookie = `${LAUNCH_COOKIE}=${body}.${sig}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${60 * 60 * 12}`;
  res.statusCode = 302;
  res.setHeader("Set-Cookie", cookie);
  res.setHeader("Location", safeNext);
  return res.end();
}
