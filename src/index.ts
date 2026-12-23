import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import { csrf } from 'hono/csrf'
import { secureHeaders } from 'hono/secure-headers'
import type { Context } from 'hono'
import { checkPassword, endSession, isLoggedIn, startSession } from './auth'
import { addQrCode, cleanup, deleteGroup, findGroup, getStats, listGroups, logVisit, renameGroup } from './db'
import { contentType, sniffImage, type ImageExt } from './image'
import { detectPlatform } from './visitor'
import { adminPage, groupPage, homePage, loginPage, statsPage } from './views'

type AppContext = Context<{ Bindings: Env }>

const MAX_UPLOAD = 5 * 1024 * 1024

const MESSAGES = {
  uploaded: '更新成功',
  upload_missing: '请填写群组名并选择图片',
  upload_type: '只支持 WebP、PNG、JPG 图片',
  upload_size: '图片不能超过 5 MB',
  bad_name: '群组名最长 50 个字，不能包含斜杠',
  renamed: '群组已重命名',
  rename_taken: '新名字已被其他群组使用',
  group_missing: '群组不存在',
  deleted: '群组已删除',
  bad_password: '密码错误',
  too_many: '尝试次数过多，请一分钟后再试',
  logged_out: '已退出登录',
} as const

function flash(c: AppContext, code: keyof typeof MESSAGES, to = '/admin') {
  setCookie(c, 'flash', code, { path: '/admin', httpOnly: true, secure: true, sameSite: 'Lax', maxAge: 60 })
  return c.redirect(to, 303)
}

function takeFlash(c: AppContext): string | undefined {
  const code = getCookie(c, 'flash')
  if (!code) return undefined
  deleteCookie(c, 'flash', { path: '/admin', secure: true })
  return Object.hasOwn(MESSAGES, code) ? MESSAGES[code as keyof typeof MESSAGES] : undefined
}

/** 群组名会出现在 URL 路径里，所以不能有斜杠，也不能是 . 或 .. */
function parseGroupName(value: unknown): string | null {
  const name = typeof value === 'string' ? value.trim() : ''
  if (!name || [...name].length > 50 || /[/\\\p{Cc}]/u.test(name) || name === '.' || name === '..') return null
  return name
}

const app = new Hono<{ Bindings: Env }>()

// 自定义域名不会自动跳转 HTTPS，后台密码不能走明文；本地开发除外
app.use(async (c, next) => {
  const url = new URL(c.req.url)
  if (url.protocol === 'http:' && url.hostname !== 'localhost') {
    url.protocol = 'https:'
    return c.redirect(url.href, 301)
  }
  await next()
})

app.use(
  secureHeaders({
    contentSecurityPolicy: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", 'https://cdn.jsdelivr.net/npm/echarts@5.4.3/'],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", 'data:', 'blob:'],
      objectSrc: ["'none'"],
      baseUri: ["'none'"],
      formAction: ["'self'"],
      frameAncestors: ["'none'"],
    },
    referrerPolicy: 'strict-origin-when-cross-origin',
  }),
)
app.use(csrf())

app.get('/', (c) => c.html(homePage()))

app.get('/group/:name', async (c) => {
  const name = c.req.param('name')
  const group = await findGroup(c.env, name)
  c.header('Cache-Control', 'no-store')
  if (!group) return c.html(groupPage(name, null), 404)

  // 统计写入失败不影响二维码展示
  const ip = c.req.header('CF-Connecting-IP') ?? 'unknown'
  const platform = detectPlatform(c.req.header('User-Agent') ?? '')
  c.executionCtx.waitUntil(
    logVisit(c.env, group.id, ip, platform).catch((err) =>
      console.error(JSON.stringify({ message: 'log visit failed', error: String(err) })),
    ),
  )
  return c.html(groupPage(name, group.r2_key))
})

app.get('/uploads/:file{[0-9a-f-]{36}\\.(?:webp|png|jpg)}', async (c) => {
  const file = c.req.param('file')
  const object = await c.env.QR.get(file)
  if (!object) return c.notFound()
  return c.body(object.body, 200, {
    'Content-Type': contentType(file.split('.')[1] as ImageExt),
    'Cache-Control': 'public, max-age=604800, immutable',
    ETag: object.httpEtag,
  })
})

app.get('/admin/login', async (c) => {
  if (await isLoggedIn(c)) return c.redirect('/admin')
  return c.html(loginPage(takeFlash(c)))
})

app.post('/admin/login', bodyLimit({ maxSize: 10 * 1024 }), async (c) => {
  const { success } = await c.env.LOGIN_LIMITER.limit({ key: c.req.header('CF-Connecting-IP') ?? 'unknown' })
  if (!success) return c.html(loginPage(MESSAGES.too_many), 429)
  const { password } = await c.req.parseBody()
  if (typeof password !== 'string' || !(await checkPassword(c.env, password))) {
    return c.html(loginPage(MESSAGES.bad_password), 401)
  }
  await startSession(c)
  return c.redirect('/admin', 303)
})

// 以下全部需要登录
app.use('/admin/*', async (c, next) => {
  if (!(await isLoggedIn(c))) return c.redirect('/admin/login', 303)
  c.header('Cache-Control', 'no-store')
  await next()
})

app.post('/admin/logout', (c) => {
  endSession(c)
  return flash(c, 'logged_out', '/admin/login')
})

app.get('/admin', async (c) => c.html(adminPage(await listGroups(c.env), Number(c.env.EXPIRE_DAYS), takeFlash(c))))

app.get('/admin/stats', async (c) => c.html(statsPage(await getStats(c.env))))

app.post(
  '/admin',
  bodyLimit({ maxSize: MAX_UPLOAD + 10 * 1024, onError: (c) => flash(c as AppContext, 'upload_size') }),
  async (c) => {
    const { group_name, file } = await c.req.parseBody()
    if (!group_name || !(file instanceof File) || !file.size) return flash(c, 'upload_missing')
    const name = parseGroupName(group_name)
    if (!name) return flash(c, 'bad_name')
    if (file.size > MAX_UPLOAD) return flash(c, 'upload_size')

    const bytes = await file.arrayBuffer()
    const ext = sniffImage(new Uint8Array(bytes))
    if (!ext) return flash(c, 'upload_type')

    const key = `${crypto.randomUUID()}.${ext}`
    await c.env.QR.put(key, bytes, { httpMetadata: { contentType: contentType(ext) } })
    try {
      await addQrCode(c.env, name, key)
    } catch (err) {
      await c.env.QR.delete(key)
      throw err
    }
    return flash(c, 'uploaded')
  },
)

app.post('/admin/rename', async (c) => {
  const body = await c.req.parseBody()
  const to = parseGroupName(body.new_name)
  if (typeof body.old_name !== 'string' || !to) return flash(c, 'bad_name')
  const result = await renameGroup(c.env, body.old_name, to)
  return flash(c, result === 'ok' ? 'renamed' : result === 'taken' ? 'rename_taken' : 'group_missing')
})

app.post('/admin/delete', async (c) => {
  const { name } = await c.req.parseBody()
  const deleted = typeof name === 'string' && (await deleteGroup(c.env, name))
  return flash(c, deleted ? 'deleted' : 'group_missing')
})

app.onError((err, c) => {
  if ('getResponse' in err) return err.getResponse()
  console.error(JSON.stringify({ message: 'unhandled error', path: c.req.path, error: err.stack ?? String(err) }))
  return c.text('服务暂时不可用，请稍后再试', 500)
})

export default {
  fetch: app.fetch,
  async scheduled(_controller, env) {
    console.log(JSON.stringify({ message: 'cleanup', ...(await cleanup(env)) }))
  },
} satisfies ExportedHandler<Env>
