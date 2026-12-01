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
function verify(token) {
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

const server = http.createServer((req, res) => {
  const url = new URL(req.url || "/", `http://${req.headers.host}`)
  if (url.pathname === "/api/health") {
    res.writeHead(200, { "content-type": "application/json" })
    res.end(JSON.stringify({ ok: true, dash: DASH, launchAuth: !!secret() }))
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
    const verified = verify(token)
    if (!verified.ok || verified.local) {
      res.writeHead(302, { Location: `/?launch_error=${encodeURIComponent(verified.reason || "fail")}` })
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

  if (secret()) {
    const raw = parseCookie(req.headers.cookie, COOKIE)
    const verified = raw ? verify(raw) : { ok: false }
    if (!verified.ok) {
      if (url.pathname.startsWith("/api/")) {
        res.writeHead(401, { "content-type": "application/json" })
        res.end(JSON.stringify({ error: "Open this dashboard from LimeChat HQ" }))
        return
      }
      res.writeHead(302, { Location: "https://hq.limechat.ai" })
      res.end()
      return
    }
  }

  // static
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
  const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml" }
  res.writeHead(200, { "content-type": types[ext] || "application/octet-stream" })
  fs.createReadStream(filePath).pipe(res)
})

server.listen(PORT, () => console.log(`runwal dashboard on :${PORT}`))
