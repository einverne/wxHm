import { html, raw } from 'hono/html'
import type { GroupStats } from './db'

// html`` 会自动转义插入的值，群组名等用户输入可以直接写进模板

const GITHUB_URL = 'https://github.com/einverne/wxHm'
const ECHARTS_SRI = 'sha384-BQKzmHvQLMCAnL3UtDBA1Al5tFjsCz1wrMlIUA1wkzo14DYkRWjywW+p9pCj0cwd'

type Content = ReturnType<typeof html>

const layout = (title: string, css: string, body: Content) => html`<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${title}</title>
  <link rel="stylesheet" href="/css/${css}.css">
</head>
<body>
${body}
</body>
</html>`

const logoutButton = html`<form method="post" action="/admin/logout"><button type="submit" class="logout-btn">退出登录</button></form>`

export const groupPage = (name: string, qrFile: string | null) =>
  layout(
    `${name} - 进群通道`,
    'group',
    html`<div class="card">
  <h3>${name}</h3>
  ${
    qrFile
      ? html`<div class="qr-box">
    <div class="scanner"></div>
    <img src="/uploads/${qrFile}" class="qr-img" alt="群二维码">
  </div>
  <p class="ok">● 入口已激活</p>
  <p class="hint">长按上方二维码识别并加入群聊</p>`
      : html`<p class="empty">⚠️ 暂无有效二维码</p>`
  }
</div>`,
  )

export const loginPage = (message?: string) =>
  layout(
    '管理员登录 - wxHm',
    'login',
    html`<div class="login-container">
  <div class="logo">
    <h1>🔐 wxHm 管理后台</h1>
    <p>WeChat LiveCode Manager</p>
  </div>
  ${message ? html`<div class="alert alert-error">${message}</div>` : ''}
  <form method="post" action="/admin/login">
    <div class="form-group">
      <label for="password">管理员密码</label>
      <input type="password" id="password" name="password" placeholder="请输入管理员密码" autocomplete="current-password" required autofocus>
    </div>
    <button type="submit">登 录</button>
  </form>
  <div class="session-info">登录后 30 天内保持登录状态</div>
  <div class="footer">© 2026 wxHm - 微信活码管理系统</div>
</div>`,
  )

function daysLeft(uploadedAt: number | null, expireDays: number): string {
  if (!uploadedAt) return '没有有效二维码'
  const left = uploadedAt + expireDays * 86400 - Date.now() / 1000
  return left < 86400 ? '今天内过期，请尽快更新' : `还有 ${Math.ceil(left / 86400)} 天过期`
}

export const adminPage = (
  groups: { name: string; uploaded_at: number | null }[],
  expireDays: number,
  message?: string,
) =>
  layout(
    '后台管理',
    'admin',
    html`<div class="header">
  <a href="/admin/stats" style="color: #1890ff; font-size: 14px; text-decoration: none;">📈 查看数据趋势</a>
  ${logoutButton}
</div>
<div class="card">
  <h3 style="margin-top:0">管理中心</h3>
  ${message ? html`<p class="msg">${message}</p>` : ''}
  <form id="uploadForm" method="post" action="/admin" enctype="multipart/form-data">
    <input type="text" name="group_name" placeholder="群组名" maxlength="50" list="groupNames" required>
    <datalist id="groupNames">${groups.map((g) => html`<option value="${g.name}"></option>`)}</datalist>
    <input type="file" name="file" accept="image/*" required>
    <button type="submit">上传并发布</button>
  </form>
</div>
<div style="width:100%; max-width:400px; margin-top:20px;">
  ${groups.map(
    (g) => html`<div class="group-item">
    <span><strong>${g.name}</strong><small>${daysLeft(g.uploaded_at, expireDays)}</small></span>
    <div class="ops">
      <a href="/group/${encodeURIComponent(g.name)}" target="_blank">预览</a>
      <form method="post" action="/admin/rename" data-action="rename">
        <input type="hidden" name="old_name" value="${g.name}"><input type="hidden" name="new_name">
        <button type="submit" class="btn-op">更名</button>
      </form>
      <form method="post" action="/admin/delete" data-action="delete">
        <input type="hidden" name="name" value="${g.name}">
        <button type="submit" class="btn-op btn-del">删除</button>
      </form>
    </div>
  </div>`,
  )}
</div>
<script src="/js/admin.js"></script>`,
  )

export const statsPage = (stats: GroupStats[]) =>
  layout(
    '流量分析看板',
    'stats',
    html`<div class="header">
  <h3>7日数据看板</h3>
  <div class="nav-links">
    <a href="/admin" style="color:#067a3c; text-decoration:none;">返回后台</a>
    ${logoutButton}
  </div>
</div>
<div class="wrap">
  ${stats.map(
    (g) => html`<div class="card">
    <h4>${g.name}</h4>
    <div class="chart-row"><div class="trend-box"></div><div class="pie-box"></div></div>
  </div>`,
  )}
</div>
<script type="application/json" id="data">${raw(JSON.stringify(stats).replaceAll('<', '\\u003c'))}</script>
<script src="https://cdn.jsdelivr.net/npm/echarts@5.4.3/dist/echarts.min.js" integrity="${ECHARTS_SRI}" crossorigin="anonymous"></script>
<script src="/js/stats.js"></script>`,
  )

export const homePage = () =>
  layout(
    'wxHm - 智能微信活码管理系统',
    'home',
    html`<section class="hero">
  <span class="badge">Open Source Project</span>
  <h1>wxHm 智能活码系统</h1>
  <p class="desc">解决微信群二维码 7 天有效期限制，运行在 Cloudflare 边缘网络上，自带实时数据看板。</p>
  <div class="btns">
    <a href="${GITHUB_URL}" target="_blank" class="btn btn-outline">GitHub 源码</a>
    <a href="https://www.einverne.info" class="btn btn-primary">博客</a>
  </div>
</section>
<div class="features">
  <div class="f-card"><h3>🚀 边缘加速</h3><p>页面由 Cloudflare Workers 就近响应，二维码自动转为 WebP 并存放在 R2，扫码秒开。</p></div>
  <div class="f-card"><h3>📊 实时看板</h3><p>内置 ECharts 流量看板，支持查看 7 日 PV/UV 趋势及访问设备分布。</p></div>
  <div class="f-card"><h3>🔒 私有部署</h3><p>Workers + D1 + R2 架构，不需要服务器，部署在自己的 Cloudflare 账号里，数据自主掌控。</p></div>
</div>
<footer><p>&copy; 2026 wxHm Project. 基于 MIT 协议开源.</p></footer>`,
  )
