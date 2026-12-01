# Pilot setup (ops)

Target pilot: **Mahindra** (account `28679` → `mahindra.limechat.ai`), then roll the same pattern to other brands.

## Preconditions

1. HQ PR merged (`cursor/external-dashboard-links-a5fa` → `prepare`/`main`) so Home shows **Your dashboards**.
2. Same `HQ_EXTERNAL_DASHBOARD_LAUNCH_SECRET` (≥32 chars) in HQ ConfigMap and Mahindra (and later each brand) ConfigMap.
3. If Helpdesk admin API for HQ org create is empty (`HQ_HELPDESK_API_*`), use the existing staff/MCP path already used on `prepare`, or unblock that secret before inviting clients.

## Steps

1. Share only **https://hq.limechat.ai** with the pilot user (e.g. Manan). Do not share Vercel or `*.limechat.ai` as the product URL.
2. In LimeChat HQ, create an organisation for Mahindra Auto and link Helpdesk account **28679**.
3. Invite/add the agent with account scope = `28679` only (wrong-account users must see no Mahindra link).
4. Smoke:
   - Login at HQ → only Mahindra (or expected) dashboard link(s).
   - Click → redirect to `mahindra.limechat.ai/hq-launch?token=…` → session cookie → dashboard loads.
   - User without that account scope → no link; direct launch → 403/reject.
5. After constitution hosts are live, confirm HQ env has no Vercel overrides (`EXTERNAL_DASHBOARD_URL_MAHINDRA` unset or `https://mahindra.limechat.ai`).

## Blocked today if

- HQ launch secret not set in prod ConfigMap, or brand app still on open local mode (empty secret).
- Org create/link needs Helpdesk admin token that is still empty — confirm against live HQ before client invite.
