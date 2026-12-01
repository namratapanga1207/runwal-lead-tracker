import type { VercelRequest, VercelResponse } from "@vercel/node"
import { DASHBOARD_ACCOUNT_IDS, DASHBOARD_KEY } from "../dashboard-accounts"
import { launchAuthRequired } from "../hq-launch-core"

export default function handler(_req: VercelRequest, res: VercelResponse) {
  res.status(200).json({
    ok: true,
    dash: DASHBOARD_KEY,
    accounts: DASHBOARD_ACCOUNT_IDS,
    launchAuth: launchAuthRequired(),
  })
}
