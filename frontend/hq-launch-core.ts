/**
 * HQ launch JWT + brand session cookie.
 *
 * Launch token (from hq.limechat.ai): HS256 JWT
 *   header.payload.sig
 *   claims: { v:1, iss:"limechat-hq", aud:"limechat-external-dashboard",
 *             email, accounts:number[], dash, iat, exp }
 *   TTL ≤ 15 minutes (HQ signs for 10).
 *
 * Session cookie (brand-owned after exchange): base64url(JSON).base64url(HMAC)
 *   payload: { v:1, email, accounts, dash, exp }  // longer-lived
 */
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
export const HQ_LAUNCH_ISSUER = "limechat-hq";
export const HQ_LAUNCH_AUDIENCE = "limechat-external-dashboard";
export const HQ_LAUNCH_MAX_TTL_SECONDS = 15 * 60;
const CLOCK_SKEW_SECONDS = 30;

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

function parseJson(part: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(b64url.decode(part).toString("utf8"));
    return value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function isPositiveIntArray(value: unknown): value is number[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every((n) => typeof n === "number" && Number.isSafeInteger(n) && n > 0)
  );
}

function scopeAccounts(accounts: number[], allowlist: readonly number[]): number[] {
  return accounts.map(Number).filter((id) => allowlist.includes(id));
}

/** Verify short-lived HQ HS256 JWT from /hq-launch?token=… */
export function verifyLaunchToken(
  token: string,
  expectedDash: string,
  allowlist: readonly number[],
  secret = launchSecret(),
): { ok: true; payload: HqLaunchPayload } | { ok: false; reason: string } {
  if (!secret) return { ok: false, reason: "launch_secret_missing" };
  if (!token || token.length > 8192) return { ok: false, reason: "malformed" };
  const parts = token.split(".");
  if (parts.length !== 3) return { ok: false, reason: "malformed" };
  const [headerPart, payloadPart, signaturePart] = parts as [string, string, string];

  const header = parseJson(headerPart);
  if (!header || header.alg !== "HS256") return { ok: false, reason: "malformed" };

  const expected = createHmac("sha256", secret).update(`${headerPart}.${payloadPart}`).digest();
  const actual = b64url.decode(signaturePart);
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    return { ok: false, reason: "bad_signature" };
  }

  const c = parseJson(payloadPart);
  if (!c) return { ok: false, reason: "malformed" };
  if (c.v !== 1 || typeof c.email !== "string" || typeof c.dash !== "string") {
    return { ok: false, reason: "invalid_payload" };
  }
  if (!isPositiveIntArray(c.accounts) || !Number.isInteger(c.iat) || !Number.isInteger(c.exp)) {
    return { ok: false, reason: "invalid_payload" };
  }
  if (c.iss !== HQ_LAUNCH_ISSUER || c.aud !== HQ_LAUNCH_AUDIENCE) {
    return { ok: false, reason: "wrong_issuer_or_audience" };
  }
  if (c.dash !== expectedDash) return { ok: false, reason: "wrong_dashboard" };

  const iat = c.iat as number;
  const exp = c.exp as number;
  const nowSeconds = Math.floor(Date.now() / 1000);
  if (exp - iat > HQ_LAUNCH_MAX_TTL_SECONDS || exp <= iat) {
    return { ok: false, reason: "too_long" };
  }
  if (iat > nowSeconds + CLOCK_SKEW_SECONDS) return { ok: false, reason: "not_yet_valid" };
  if (exp + CLOCK_SKEW_SECONDS < nowSeconds) return { ok: false, reason: "expired" };

  const accounts = scopeAccounts(c.accounts, allowlist);
  if (!accounts.length) return { ok: false, reason: "no_account_overlap" };

  return {
    ok: true,
    payload: {
      v: 1,
      email: c.email.trim().toLowerCase(),
      accounts,
      dash: c.dash,
      exp,
    },
  };
}

function sessionSigningInput(p: HqLaunchPayload): string {
  const accounts = [...p.accounts].map(Number).filter(Number.isFinite).sort((a, b) => a - b);
  return `v1|${p.email.trim().toLowerCase()}|${accounts.join(",")}|${p.dash}|${p.exp}`;
}

/** Brand session cookie after launch exchange (longer-lived; not the HQ JWT). */
export function signLaunchPayload(p: HqLaunchPayload, secret = launchSecret()): string {
  if (!secret) throw new Error("HQ_EXTERNAL_DASHBOARD_LAUNCH_SECRET is not set");
  const body = b64url.encode(JSON.stringify(p));
  const sig = createHmac("sha256", secret).update(sessionSigningInput(p)).digest();
  return `${body}.${b64url.encode(sig)}`;
}

/** Verify brand session cookie (2-part). */
export function verifySessionToken(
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
  const expected = createHmac("sha256", secret).update(sessionSigningInput(payload)).digest();
  const actual = b64url.decode(parts[1]);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
    return { ok: false, reason: "bad_signature" };
  }
  const accounts = scopeAccounts(payload.accounts.map(Number), allowlist);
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
