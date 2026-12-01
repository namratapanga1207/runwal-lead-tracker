# Merge / go-live order

1. **HQ first** — `wavicletech/LimeChatHQ` branch `cursor/external-dashboard-links-a5fa` → merge to `prepare`/`main`. Sets membership links + launch on **https://hq.limechat.ai**.
2. **Brand PRs** (this repo and peers) — merge to `main` after HQ (or in parallel on Vercel staging). Constitution Actions deploy `*.limechat.ai` when runner/ACR rights exist.
3. **Flip URLs** — HQ env `EXTERNAL_DASHBOARD_URL_*` must point at `*.limechat.ai` (not Vercel) before client invite.
4. **Pilot** — see `OPS_PILOT.md`. Share **only** https://hq.limechat.ai.

## Open PRs (brands)

| Repo | PR |
| --- | --- |
| cult-dashboard | https://github.com/namratapanga1207/cult-dashboard/pull/1 |
| csm-dashboard- (HUL) | https://github.com/namratapanga1207/csm-dashboard-/pull/15 |
| Honasa-Brand-Dashboard- | https://github.com/namratapanga1207/Honasa-Brand-Dashboard-/pull/1 |
| runwal-lead-tracker | https://github.com/namratapanga1207/runwal-lead-tracker/pull/1 |
| mahindra-auto-dashboard | https://github.com/namratapanga1207/mahindra-auto-dashboard/pull/1 |

HQ compare (open PR if missing): https://github.com/wavicletech/LimeChatHQ/compare/prepare...cursor/external-dashboard-links-a5fa?expand=1
