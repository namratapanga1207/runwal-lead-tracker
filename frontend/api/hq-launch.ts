import type { VercelRequest, VercelResponse } from "@vercel/node"
import { DASHBOARD_ACCOUNT_IDS, DASHBOARD_KEY } from "../dashboard-accounts"
import {
  LAUNCH_COOKIE,
  launchAuthRequired,
  sessionCookieOptions,
  signLaunchPayload,
  verifyLaunchToken,
} from "../hq-launch-core"

export default function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "GET") return res.status(405).end()
  const token = String(req.query.token || "")
  const next = String(req.query.next || "/")
  const safeNext = next.startsWith("/") && !next.startsWith("//") ? next : "/"
  if (!launchAuthRequired()) {
    res.writeHead(302, { Location: safeNext })
    return res.end()
  }
  const verified = verifyLaunchToken(token, DASHBOARD_KEY, [...DASHBOARD_ACCOUNT_IDS])
  if (!verified.ok) {
    res.writeHead(302, { Location: `/?launch_error=${encodeURIComponent(verified.reason)}` })
    return res.end()
  }
  const cookieVal = signLaunchPayload({
    v: 1,
    email: verified.payload.email,
    accounts: verified.payload.accounts,
    dash: DASHBOARD_KEY,
    exp: Math.floor(Date.now() / 1000) + 60 * 60 * 12,
  })
  const opts = sessionCookieOptions()
  const parts = [`${LAUNCH_COOKIE}=${cookieVal}`, "Path=/", "HttpOnly", `Max-Age=${opts.maxAge}`, "SameSite=Lax"]
  if (opts.secure) parts.push("Secure")
  res.setHeader("Set-Cookie", parts.join("; "))
  res.writeHead(302, { Location: safeNext })
  return res.end()
}
