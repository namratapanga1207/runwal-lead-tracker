import { next } from "@vercel/edge"

const LAUNCH_COOKIE = "hq_dash_session"
function launchRequired() {
  return !!(
    process.env.HQ_EXTERNAL_DASHBOARD_LAUNCH_SECRET?.trim() ||
    process.env.HQ_LAUNCH_SECRET?.trim()
  )
}
function hasCookie(request: Request) {
  const raw = request.headers.get("cookie") || ""
  return raw.split(";").some((p) => p.trim().startsWith(`${LAUNCH_COOKIE}=`))
}

export const config = {
  matcher: ["/((?!assets|.*\\.(?:svg|png|jpg|jpeg|ico|css|js|woff2)$).*)"],
}

export default async function middleware(request: Request): Promise<Response> {
  if (!launchRequired()) return next()
  const url = new URL(request.url)
    if (url.pathname === "/hq-launch") {
      url.pathname = "/api/hq-launch"
      return Response.redirect(url.toString(), 302)
    }
    if (url.pathname === "/api/hq-launch" || url.pathname === "/api/health") return next()
  if (hasCookie(request)) return next()
  if (url.pathname.startsWith("/api/")) {
    return Response.json({ error: "Open this dashboard from LimeChat HQ" }, { status: 401 })
  }
  return Response.redirect("https://hq.limechat.ai", 302)
}
