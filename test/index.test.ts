import { env, exports } from 'cloudflare:workers'
import { beforeAll, beforeEach, expect, test } from 'vitest'
import { cleanup, logVisit } from '../src/db'
import { sniffImage } from '../src/image'
import { dateIn, detectPlatform } from '../src/visitor'
import schema from '../migrations/0001_init.sql?raw'

const ORIGIN = 'https://wxhm.test'
const WEBP = new Uint8Array([...'RIFF\x00\x00\x00\x00WEBPVP8 '].map((c) => c.charCodeAt(0)))
let ipCounter = 0

const call = (path: string, init: RequestInit = {}) =>
  exports.default.fetch(new Request(ORIGIN + path, { redirect: 'manual', ...init }))

function post(path: string, fields: Record<string, string | File>, headers: Record<string, string> = {}) {
  const body = new FormData()
  for (const [k, v] of Object.entries(fields)) body.append(k, v)
  return call(path, { method: 'POST', body, headers: { Origin: ORIGIN, 'CF-Connecting-IP': `10.0.0.${++ipCounter}`, ...headers } })
}

async function login(): Promise<string> {
  const res = await post('/admin/login', { password: 'test-password' })
  expect(res.status).toBe(303)
  return res.headers.get('Set-Cookie')!.split(';')[0]!
}

const upload = (Cookie: string, name: string, bytes: Uint8Array<ArrayBuffer> = WEBP) =>
  post('/admin', { group_name: name, file: new File([bytes], 'qr.webp') }, { Cookie })

beforeAll(async () => {
  for (const sql of schema.split(';').map((s) => s.trim()).filter(Boolean)) await env.DB.prepare(sql).run()
})
beforeEach(async () => {
  await env.DB.prepare('DELETE FROM groups').run()
})

test('admin pages require login', async () => {
  for (const path of ['/admin', '/admin/stats']) {
    const res = await call(path)
    expect(res.status).toBe(303)
    expect(res.headers.get('Location')).toBe('/admin/login')
  }
  const res = await post('/admin/delete', { name: 'x' })
  expect(res.headers.get('Location')).toBe('/admin/login')
})

test('rejects a wrong password, a forged session and cross-site posts', async () => {
  expect((await post('/admin/login', { password: 'nope' })).status).toBe(401)
  const forged = `__Host-wxhm_session=${Date.now() + 1e9}.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA%3D`
  expect((await call('/admin', { headers: { Cookie: forged } })).status).toBe(303)
  expect((await post('/admin/login', { password: 'test-password' }, { Origin: 'https://evil.test' })).status).toBe(403)
})

test('limits login attempts per IP', async () => {
  const headers = { 'CF-Connecting-IP': '203.0.113.9' }
  const codes = []
  for (let i = 0; i < 6; i++) codes.push((await post('/admin/login', { password: 'nope' }, headers)).status)
  expect(codes).toEqual([401, 401, 401, 401, 401, 429])
})

test('upload publishes the QR code, and the newest one wins', async () => {
  const cookie = await login()
  await upload(cookie, '读书群')
  const first = (await (await call('/group/' + encodeURIComponent('读书群'))).text()).match(/\/uploads\/[^"]+/)![0]
  await upload(cookie, '读书群')
  const page = await call('/group/' + encodeURIComponent('读书群'))
  expect(page.status).toBe(200)
  const second = (await page.text()).match(/\/uploads\/[^"]+/)![0]
  expect(second).not.toBe(first)

  const image = await call(second)
  expect(image.headers.get('Content-Type')).toBe('image/webp')
  expect(new Uint8Array(await image.arrayBuffer())).toEqual(WEBP)
})

test('rejects non-images and unsafe group names', async () => {
  const cookie = await login()
  const flashOf = (res: Response) => res.headers.get('Set-Cookie')
  expect(flashOf(await upload(cookie, 'g', new TextEncoder().encode('<svg onload=alert(1)>')))).toContain('flash=upload_type')
  expect(flashOf(await upload(cookie, 'a/b'))).toContain('flash=bad_name')
  expect(flashOf(await upload(cookie, '..'))).toContain('flash=bad_name')
  expect((await call('/group/g')).status).toBe(404)
})

test('escapes group names', async () => {
  const cookie = await login()
  const name = `"><img src=x onerror=alert(1)>`
  await upload(cookie, name)
  for (const path of ['/admin', '/admin/stats', '/group/' + encodeURIComponent(name)]) {
    expect(await (await call(path, { headers: { Cookie: cookie } })).text()).not.toContain('<img src=x')
  }
})

test('rename keeps the QR code and refuses an existing name; delete removes the image', async () => {
  const cookie = await login()
  await upload(cookie, 'a')
  await upload(cookie, 'b')
  expect((await post('/admin/rename', { old_name: 'a', new_name: 'b' }, { Cookie: cookie })).headers.get('Set-Cookie')).toContain('rename_taken')
  await post('/admin/rename', { old_name: 'a', new_name: 'c' }, { Cookie: cookie })
  expect((await call('/group/a')).status).toBe(404)
  const image = (await (await call('/group/c')).text()).match(/\/uploads\/[^"]+/)![0]
  await post('/admin/delete', { name: 'c' }, { Cookie: cookie })
  expect((await call('/group/c')).status).toBe(404)
  expect((await call(image)).status).toBe(404)
})

test('expired QR codes are hidden, then removed by cleanup with old visits', async () => {
  const cookie = await login()
  await upload(cookie, 'old')
  const image = (await (await call('/group/old')).text()).match(/\/uploads\/[^"]+/)![0]
  await env.DB.prepare('UPDATE qr_codes SET created_at = unixepoch() - 8 * 86400').run()
  const page = await call('/group/old')
  expect(page.status).toBe(200)
  expect(await page.text()).toContain('暂无有效二维码')
  await env.DB.prepare("INSERT INTO visit_logs (group_id, date, ip, platform) SELECT id, '2020-01-01', 'x', 'iOS' FROM groups").run()
  expect(await cleanup(env)).toEqual({ qrCodes: 1, visits: 1 })
  expect((await call(image)).status).toBe(404)
})

test('stats count PV and distinct-IP UV per day', async () => {
  const cookie = await login()
  await upload(cookie, 's')
  const { id } = (await env.DB.prepare("SELECT id FROM groups WHERE name = 's'").first<{ id: number }>())!
  await logVisit(env, id, '1.1.1.1', 'iOS')
  await logVisit(env, id, '1.1.1.1', 'iOS')
  await logVisit(env, id, '2.2.2.2', 'Android')
  const body = await (await call('/admin/stats', { headers: { Cookie: cookie } })).text()
  const [stats] = JSON.parse(body.match(/id="data">(.*?)<\/script>/s)![1]!)
  expect(stats.trend).toHaveLength(7)
  expect(stats.trend[6]).toEqual({ date: dateIn(env.TIMEZONE), pv: 3, uv: 2 })
  expect(stats.pie).toEqual([{ name: 'iOS', value: 2 }, { name: 'Android', value: 1 }])
})

test('redirects plain HTTP to HTTPS', async () => {
  const res = await exports.default.fetch(new Request('http://wxhm.test/group/a?x=1', { redirect: 'manual' }))
  expect(res.status).toBe(301)
  expect(res.headers.get('Location')).toBe('https://wxhm.test/group/a?x=1')
})

test('helpers', () => {
  expect(detectPlatform('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)')).toBe('iOS')
  expect(detectPlatform('Mozilla/5.0 (Linux; Android 15)')).toBe('Android')
  expect(detectPlatform('Mozilla/5.0 (Macintosh; Intel Mac OS X)')).toBe('Mac')
  expect(dateIn('Asia/Tokyo', 0, Date.UTC(2026, 0, 1, 16))).toBe('2026-01-02')
  expect(sniffImage(new Uint8Array())).toBeNull()
})
