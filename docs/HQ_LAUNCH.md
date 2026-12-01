# LimeChat HQ launch

Client-facing URL: **https://hq.limechat.ai** only.

HQ redirects here with `GET /hq-launch?token=...`. The token is an **HS256 JWT**
signed with `HQ_EXTERNAL_DASHBOARD_LAUNCH_SECRET` (same value as on HQ).

## Token claims

| Claim | Value |
| --- | --- |
| `v` | `1` |
| `iss` | `limechat-hq` |
| `aud` | `limechat-external-dashboard` |
| `email` | member email |
| `accounts` | Helpdesk account ids (membership ∩ allowlist) |
| `dash` | `runwal` |
| `iat` / `exp` | unix seconds; TTL ≤ 15 minutes |

After verify, this app sets an httpOnly `hq_dash_session` cookie (brand session).

Helpdesk accounts: **28982**. Production host: **runwal.limechat.ai**.
