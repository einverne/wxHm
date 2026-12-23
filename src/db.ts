import { dateIn } from './visitor'

const STATS_DAYS = 7

export interface GroupStats {
  name: string
  trend: { date: string; pv: number; uv: number }[]
  pie: { name: string; value: number }[]
}

const expireCutoff = (env: Env) => Math.floor(Date.now() / 1000) - Number(env.EXPIRE_DAYS) * 86400

/** 群组不存在时返回 null；存在但没有有效二维码时 r2_key 为 null。 */
export function findGroup(env: Env, name: string) {
  return env.DB.prepare(
    `SELECT g.id, (SELECT q.r2_key FROM qr_codes q WHERE q.group_id = g.id AND q.created_at > ?1
                   ORDER BY q.created_at DESC, q.id DESC LIMIT 1) AS r2_key
     FROM groups g WHERE g.name = ?2`,
  )
    .bind(expireCutoff(env), name)
    .first<{ id: number; r2_key: string | null }>()
}

export async function listGroups(env: Env) {
  const { results } = await env.DB.prepare(
    `SELECT g.name, MAX(q.created_at) AS uploaded_at
     FROM groups g LEFT JOIN qr_codes q ON q.group_id = g.id AND q.created_at > ?
     GROUP BY g.id ORDER BY g.name`,
  )
    .bind(expireCutoff(env))
    .all<{ name: string; uploaded_at: number | null }>()
  return results
}

export async function addQrCode(env: Env, groupName: string, r2Key: string): Promise<void> {
  await env.DB.batch([
    env.DB.prepare('INSERT INTO groups (name) VALUES (?) ON CONFLICT (name) DO NOTHING').bind(groupName),
    env.DB.prepare(
      'INSERT INTO qr_codes (group_id, r2_key, created_at) SELECT id, ?, unixepoch() FROM groups WHERE name = ?',
    ).bind(r2Key, groupName),
  ])
}

export async function renameGroup(env: Env, from: string, to: string): Promise<'ok' | 'missing' | 'taken'> {
  const taken = await env.DB.prepare('SELECT 1 FROM groups WHERE name = ?').bind(to).first()
  if (taken) return 'taken'
  const { meta } = await env.DB.prepare('UPDATE groups SET name = ? WHERE name = ?').bind(to, from).run()
  return meta.changes > 0 ? 'ok' : 'missing'
}

export async function deleteGroup(env: Env, name: string): Promise<boolean> {
  const [keys, deleted] = await env.DB.batch<{ r2_key: string }>([
    env.DB.prepare('SELECT q.r2_key FROM qr_codes q JOIN groups g ON g.id = q.group_id WHERE g.name = ?').bind(name),
    env.DB.prepare('DELETE FROM groups WHERE name = ? RETURNING id').bind(name),
  ])
  if (!deleted?.results.length) return false
  if (keys?.results.length) await env.QR.delete(keys.results.map((r) => r.r2_key))
  return true
}

export async function logVisit(env: Env, groupId: number, ip: string, platform: string): Promise<void> {
  await env.DB.prepare('INSERT INTO visit_logs (group_id, date, ip, platform) VALUES (?, ?, ?, ?)')
    .bind(groupId, dateIn(env.TIMEZONE), ip, platform)
    .run()
}

export async function getStats(env: Env): Promise<GroupStats[]> {
  const dates = Array.from({ length: STATS_DAYS }, (_, i) => dateIn(env.TIMEZONE, STATS_DAYS - 1 - i))
  const [groups, trend, pie] = await env.DB.batch<Record<string, string | number>>([
    env.DB.prepare('SELECT id, name FROM groups ORDER BY name'),
    env.DB.prepare(
      `SELECT group_id, date, COUNT(*) AS pv, COUNT(DISTINCT ip) AS uv
       FROM visit_logs WHERE date >= ? GROUP BY group_id, date`,
    ).bind(dates[0]),
    env.DB.prepare(
      `SELECT group_id, platform, COUNT(*) AS value FROM visit_logs
       WHERE date = ? GROUP BY group_id, platform ORDER BY value DESC`,
    ).bind(dates.at(-1)),
  ])
  return (groups?.results ?? []).map((g) => ({
    name: String(g.name),
    trend: dates.map((date) => {
      const row = trend?.results.find((r) => r.group_id === g.id && r.date === date)
      return { date, pv: Number(row?.pv ?? 0), uv: Number(row?.uv ?? 0) }
    }),
    pie: (pie?.results ?? [])
      .filter((r) => r.group_id === g.id)
      .map((r) => ({ name: String(r.platform), value: Number(r.value) })),
  }))
}

/** 每天由 cron 调用：删除过期的二维码（R2 + D1）和超过 7 天的访问记录。 */
export async function cleanup(env: Env): Promise<{ qrCodes: number; visits: number }> {
  // R2 一次最多删 1000 个
  const { results } = await env.DB.prepare('SELECT id, r2_key FROM qr_codes WHERE created_at <= ? LIMIT 1000')
    .bind(expireCutoff(env))
    .all<{ id: number; r2_key: string }>()
  if (results.length) {
    await env.QR.delete(results.map((r) => r.r2_key))
    await env.DB.prepare('DELETE FROM qr_codes WHERE id IN (SELECT value FROM json_each(?))')
      .bind(JSON.stringify(results.map((r) => r.id)))
      .run()
  }
  const { meta } = await env.DB.prepare('DELETE FROM visit_logs WHERE date < ?')
    .bind(dateIn(env.TIMEZONE, STATS_DAYS))
    .run()
  return { qrCodes: results.length, visits: meta.changes }
}
