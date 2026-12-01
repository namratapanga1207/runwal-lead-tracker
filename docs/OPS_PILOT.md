# Pilot setup (ops)

1. Share only https://hq.limechat.ai with the client.
2. In LimeChat HQ, create an organisation and link Helpdesk account id(s) for that brand.
3. Invite the agent (e.g. Manan) with account scope covering those ids.
4. Set the same `HQ_EXTERNAL_DASHBOARD_LAUNCH_SECRET` on HQ and on the brand dashboard ConfigMap.
5. Smoke: HQ login → Your dashboards → open → lands on brand host with session cookie.
