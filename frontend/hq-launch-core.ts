import { createHmac, timingSafeEqual } from "node:crypto";

export type HqLaunchPayload = {
  v: 1;
  email: string;
  accounts: number[];
  dash: string;
  exp: number;
};

export type DashSession = {
  email: string;
  accounts: number[];
  dash: string;
  exp: number;
};

export const LAUNCH_COOKIE = "hq_dash_session";

const b64url = {
  encode(buf: Buffer | string): string {
    const b = Buffer.isBuffer(buf) ? buf : Buffer.from(buf, "utf8");
    return b.toString("base64url");
  },
  decode(s: string): Buffer {
    return Buffer.from(s, "base64url");
  },
};

export function launchSecret(): string {
  return (
    process.env.HQ_EXTERNAL_DASHBOARD_LAUNCH_SECRET?.trim() ||
    process.env.HQ_LAUNCH_SECRET?.trim() ||
    ""
  );
}

export function launchAuthRequired(): boolean {
  return !!launchSecret();
}

function signingInput(p: HqLaunchPayload): string {
  const accounts = [...p.accounts].map(Number).filter(Number.isFinite).sort((a, b) => a - b);
  return `v1|${p.email.trim().toLowerCase()}|${accounts.join(",")}|${p.dash}|${p.exp}`;
}

export function signLaunchPayload(p: HqLaunchPayload, secret = launchSecret()): string {
  if (!secret) throw new Error("HQ_EXTERNAL_DASHBOARD_LAUNCH_SECRET is not set");
  const body = b64url.encode(JSON.stringify(p));
  const sig = createHmac("sha256", secret).update(signingInput(p)).digest();
  return `${body}.${b64url.encode(sig)}`;
}

export function verifyLaunchToken(
  token: string,
  expectedDash: string,
  allowlist: readonly number[],
  secret = launchSecret(),
): { ok: true; payload: HqLaunchPayload } | { ok: false; reason: string } {
  if (!secret) return { ok: false, reason: "launch_secret_missing" };
  const parts = token.split(".");
  if (parts.length !== 2) return { ok: false, reason: "malformed" };
  let payload: HqLaunchPayload;
  try {
    payload = JSON.parse(b64url.decode(parts[0]).toString("utf8")) as HqLaunchPayload;
  } catch {
    return { ok: false, reason: "malformed_json" };
  }
  if (payload?.v !== 1 || typeof payload.email !== "string" || typeof payload.dash !== "string") {
    return { ok: false, reason: "invalid_payload" };
  }
  if (!Array.isArray(payload.accounts) || typeof payload.exp !== "number") {
    return { ok: false, reason: "invalid_payload" };
  }
  if (payload.dash !== expectedDash) return { ok: false, reason: "wrong_dashboard" };
  if (payload.exp * 1000 < Date.now()) return { ok: false, reason: "expired" };
  const expected = createHmac("sha256", secret).update(signingInput(payload)).digest();
  const actual = b64url.decode(parts[1]);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
    return { ok: false, reason: "bad_signature" };
  }
  const accounts = payload.accounts.map(Number).filter((id) => allowlist.includes(id));
  if (!accounts.length) return { ok: false, reason: "no_account_overlap" };
  return {
    ok: true,
    payload: { ...payload, email: payload.email.trim().toLowerCase(), accounts },
  };
}

export function sessionCookieOptions(maxAge = 60 * 60 * 12) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge,
  };
}
