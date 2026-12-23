# CLAUDE.md

微信活码管理系统，Cloudflare Workers + Hono + D1 + R2。部署和配置见 `README.md`，旧的 Flask 版本在 `legacy/`，不要再改。

## 命令

```bash
pnpm dev                 # 本地运行，密钥放在 .dev.vars
pnpm test                # Vitest，跑在 workerd 里
pnpm check               # tsc
pnpm cf-typegen          # 改了 wrangler.jsonc 之后重新生成类型
pnpm db:migrate:remote   # 有新的 migrations/ 时，先迁移再部署
pnpm run deploy
```

## 结构

- `src/index.ts`：路由、提示消息、cron 入口
- `src/auth.ts`：密码校验、签名 Cookie
- `src/db.ts`：所有 D1 查询和 R2 清理
- `src/views.ts`：页面模板；`public/`：CSS 和浏览器脚本
- `migrations/`：D1 表结构，只新增文件，不改已有的

## 约定

- 页面用 `hono/html` 的 `html` 模板，插入的值会自动转义。不要对用户输入用 `raw()`
- CSP 禁止内联脚本，页面脚本放在 `public/js/`。升级 ECharts 要同时改 CSP、URL 和 SRI
- 图片类型按文件头判断（`src/image.ts`），不信任浏览器给的 MIME
- 访客 IP 用 `CF-Connecting-IP`；统计写入走 `waitUntil`，失败不能影响二维码展示
- `/group/<群组名>` 是已经发出去的链接，路径不能改
- 仓库是公开的，密钥只用 `wrangler secret put` 设置
