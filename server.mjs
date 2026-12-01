/**
 * AKS Node server for runwal.limechat.ai
 * - HQ launch JWT → session cookie
 * - Session gate for HTML + APIs
 * - /api/report via local Metabase or Vercel fallback
 */
import http from "node:http"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { createHmac, timingSafeEqual } from "node:crypto"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const dist = path.join(__dirname, "dist")
const PORT = Number(process.env.PORT || 3000)
const DASH = "runwal"
const ALLOW = new Set([28982])
const COOKIE = "hq_dash_session"
const ISSUER = "limechat-hq"
const AUDIENCE = "limechat-external-dashboard"
const DASHBOARD_PASSWORD = process.env.DASHBOARD_PASSWORD || "L!M3CH@T4767"

const secret = () =>
  (process.env.HQ_EXTERNAL_DASHBOARD_LAUNCH_SECRET || process.env.HQ_LAUNCH_SECRET || "").trim()

function b64urlEncode(buf) {
  return Buffer.from(buf).toString("base64url")
}
function b64urlDecode(s) {
  return Buffer.from(s, "base64url")
}
function signingInput(p) {
  const accounts = [...p.accounts].map(Number).filter(Number.isFinite).sort((a, b) => a - b)
  return `v1|${p.email.trim().toLowerCase()}|${accounts.join(",")}|${p.dash}|${p.exp}`
}

function verifyLaunchJwt(token) {
  const sec = secret()
  if (!sec) return { ok: true, local: true }
  if (!token || token.length > 8192) return { ok: false, reason: "malformed" }
  const parts = token.split(".")
  if (parts.length !== 3) return { ok: false, reason: "malformed" }
  const [headerPart, payloadPart, signaturePart] = parts
  let header
  try {
    header = JSON.parse(b64urlDecode(headerPart).toString("utf8"))
  } catch {
    return { ok: false, reason: "malformed" }
  }
  if (!header || header.alg !== "HS256") return { ok: false, reason: "malformed" }

  const expected = createHmac("sha256", sec).update(`${headerPart}.${payloadPart}`).digest()
  const actual = b64urlDecode(signaturePart)
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
    return { ok: false, reason: "bad_signature" }
  }

  let payload
  try {
    payload = JSON.parse(b64urlDecode(payloadPart).toString("utf8"))
  } catch {
    return { ok: false, reason: "malformed" }
  }
  if (payload.v !== 1 || payload.iss !== ISSUER || payload.aud !== AUDIENCE || payload.dash !== DASH) {
    return { ok: false, reason: "invalid_payload" }
  }
  if (!Array.isArray(payload.accounts) || typeof payload.email !== "string") {
    return { ok: false, reason: "invalid_payload" }
  }
  const now = Math.floor(Date.now() / 1000)
  if (!Number.isInteger(payload.iat) || !Number.isInteger(payload.exp)) {
    return { ok: false, reason: "invalid_payload" }
  }
  if (payload.exp - payload.iat > 15 * 60 || payload.exp <= payload.iat) {
    return { ok: false, reason: "too_long" }
  }
  if (payload.iat > now + 30) return { ok: false, reason: "not_yet_valid" }
  if (payload.exp + 30 < now) return { ok: false, reason: "expired" }

  const accounts = payload.accounts.map(Number).filter((id) => ALLOW.has(id))
  if (!accounts.length) return { ok: false, reason: "no_account_overlap" }
  return {
    ok: true,
    payload: { email: payload.email.trim().toLowerCase(), accounts },
  }
}

function verifySession(token) {
  const sec = secret()
  if (!sec) return { ok: true, local: true }
  const parts = token.split(".")
  if (parts.length !== 2) return { ok: false, reason: "malformed" }
  let payload
  try {
    payload = JSON.parse(b64urlDecode(parts[0]).toString("utf8"))
  } catch {
    return { ok: false, reason: "malformed_json" }
  }
  if (payload.v !== 1 || payload.dash !== DASH) return { ok: false, reason: "invalid" }
  if (payload.exp * 1000 < Date.now()) return { ok: false, reason: "expired" }
  const expected = createHmac("sha256", sec).update(signingInput(payload)).digest()
  const actual = b64urlDecode(parts[1])
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
    return { ok: false, reason: "bad_signature" }
  }
  const accounts = payload.accounts.map(Number).filter((id) => ALLOW.has(id))
  if (!accounts.length) return { ok: false, reason: "no_account_overlap" }
  return { ok: true, payload: { ...payload, accounts } }
}

function signSession(payload) {
  const body = b64urlEncode(JSON.stringify(payload))
  const sig = createHmac("sha256", secret()).update(signingInput(payload)).digest()
  return `${body}.${b64urlEncode(sig)}`
}

function parseCookie(header, name) {
  if (!header) return ""
  for (const part of header.split(";")) {
    const [k, ...rest] = part.trim().split("=")
    if (k === name) return rest.join("=")
  }
  return ""
}

function json(res, status, obj) {
  res.writeHead(status, {
    "content-type": "application/json",
    "cache-control": "no-store",
    "access-control-allow-origin": "*",
    "access-control-allow-headers": "Content-Type, x-dashboard-password",
  })
  res.end(JSON.stringify(obj))
}

async function proxyReport(url, res) {
  const fallback =
    (process.env.API_FALLBACK_ORIGIN || "https://runwal-lead-tracker.vercel.app").replace(/\/$/, "")
  const target = `${fallback}/api/report${url.search}`
  const upstream = await fetch(target, {
    headers: { "x-dashboard-password": DASHBOARD_PASSWORD },
  })
  const ct = upstream.headers.get("content-type") || "application/json"
  const buf = Buffer.from(await upstream.arrayBuffer())
  res.writeHead(upstream.status, { "content-type": ct, "cache-control": "no-store" })
  res.end(buf)
}

function serveStatic(url, res) {
  let filePath = path.join(dist, url.pathname === "/" ? "index.html" : url.pathname)
  if (!filePath.startsWith(dist)) {
    res.writeHead(403)
    res.end()
    return
  }
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(dist, "index.html")
  }
  const ext = path.extname(filePath)
  const types = {
    ".html": "text/html",
    ".js": "text/javascript",
    ".css": "text/css",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".ico": "image/x-icon",
    ".woff2": "font/woff2",
  }
  res.writeHead(200, { "content-type": types[ext] || "application/octet-stream" })
  fs.createReadStream(filePath).pipe(res)
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url || "/", `http://${req.headers.host}`)

    if (req.method === "OPTIONS") {
      res.writeHead(204, {
        "access-control-allow-origin": "*",
        "access-control-allow-methods": "GET,OPTIONS",
        "access-control-allow-headers": "Content-Type, x-dashboard-password",
      })
      res.end()
      return
    }

    if (url.pathname === "/api/hq-launch" || url.pathname === "/hq-launch") {
      const token = url.searchParams.get("token") || ""
      const next = url.searchParams.get("next") || "/"
      const safeNext = next.startsWith("/") && !next.startsWith("//") ? next : "/"
      if (!secret()) {
        res.writeHead(302, { Location: safeNext })
        res.end()
        return
      }
      const verified = verifyLaunchJwt(token)
      if (!verified.ok || verified.local) {
        res.writeHead(302, {
          Location: `/?launch_error=${encodeURIComponent(verified.reason || "fail")}`,
        })
        res.end()
        return
      }
      const cookieVal = signSession({
        v: 1,
        email: verified.payload.email,
        accounts: verified.payload.accounts,
        dash: DASH,
        exp: Math.floor(Date.now() / 1000) + 60 * 60 * 12,
      })
      res.writeHead(302, {
        Location: safeNext,
        "Set-Cookie": `${COOKIE}=${cookieVal}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${60 * 60 * 12}; Secure`,
      })
      res.end()
      return
    }

    if (url.pathname === "/api/health") {
      return json(res, 200, { ok: true, dash: DASH, launchAuth: !!secret() })
    }

    if (secret()) {
      const raw = parseCookie(req.headers.cookie, COOKIE)
      const verified = raw ? verifySession(raw) : { ok: false }
      if (!verified.ok) {
        if (url.pathname.startsWith("/api/")) {
          return json(res, 401, { error: "Open this dashboard from LimeChat HQ" })
        }
        res.writeHead(302, { Location: "https://hq.limechat.ai" })
        res.end()
        return
      }
    }

    if (url.pathname === "/api/report") {
      if (req.method !== "GET") return json(res, 405, { detail: "Method not allowed" })
      // When launch auth is off (local), keep password gate for parity with Vercel.
      if (!secret()) {
        const provided = req.headers["x-dashboard-password"] || ""
        if (provided !== DASHBOARD_PASSWORD) {
          return json(res, 401, { detail: "Unauthorized" })
        }
      }
      return proxyReport(url, res)
    }

    if (url.pathname.startsWith("/api/")) {
      return json(res, 404, { error: "Unknown API route" })
    }

    serveStatic(url, res)
  } catch (err) {
    console.error(err)
    json(res, 500, { error: "Internal server error" })
  }
})

server.listen(PORT, () => console.log(`runwal dashboard on :${PORT}`))
