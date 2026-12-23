# wxHm 微信活码管理系统

微信群二维码 7 天过期。wxHm 给每个群一个固定链接（`/group/<群组名>`），后台上传新二维码后，链接自动显示最新的那张。

运行在 Cloudflare Workers 上，不需要服务器：

| 组件 | 用途 |
|------|------|
| Workers + [Hono](https://hono.dev) | 页面和后台 |
| D1 | 群组、二维码记录、访问统计 |
| R2 | 二维码图片 |
| Cron Trigger | 每天清理过期的二维码和 7 天前的统计 |

早期的 Flask + SQLite 版本在 [`legacy/`](legacy/)，不再维护。它的 `app.py` 里写死了 `secret_key`，继续使用前必须换掉。

## 功能

- 固定链接始终显示最新的有效二维码，过期自动隐藏
- 上传时在浏览器里转成 WebP（不支持的浏览器直接传 PNG / JPG）
- 后台显示每个群的二维码还有几天过期
- 7 天 PV / UV 趋势和当天的设备分布
- 群组更名、删除

## 部署

需要 Node.js 22+、pnpm 和一个 Cloudflare 账号。

```bash
pnpm install
pnpm wrangler login
pnpm wrangler d1 create wxhm          # 把输出的 database_id 填进 wrangler.jsonc
pnpm wrangler r2 bucket create wxhm-qr
pnpm db:migrate:remote
```

首次部署时必须同时上传两个密钥，否则 Wrangler 会拒绝部署。先建一个 `.dev.vars.production`（已被 Git 忽略）：

```bash
ADMIN_PASSWORD='后台密码'
SESSION_SECRET='openssl rand -hex 32 的输出'
```

```bash
pnpm wrangler deploy --secrets-file .dev.vars.production
rm .dev.vars.production
```

之后更新代码只需要 `pnpm run deploy`，修改密钥用 `pnpm wrangler secret put <名称>`。

`wrangler.jsonc` 里的 `routes` 是我自己的域名，部署前换成你的；没有域名就删掉这一行，把 `workers_dev` 改成 `true`：

```jsonc
"routes": [{ "pattern": "join.example.com", "custom_domain": true }]
```

## 配置

| 名称 | 类型 | 说明 |
|------|------|------|
| `ADMIN_PASSWORD` | Secret | 后台密码。修改后，已登录的会话全部失效 |
| `SESSION_SECRET` | Secret | 登录 Cookie 的签名密钥，用随机字符串 |
| `EXPIRE_DAYS` | `vars` | 二维码有效天数，默认 7 |
| `TIMEZONE` | `vars` | 统计按这个时区划分日期 |

## 本地开发

```bash
cp .dev.vars.example .dev.vars
pnpm db:migrate:local
pnpm dev
pnpm test
pnpm check
```
