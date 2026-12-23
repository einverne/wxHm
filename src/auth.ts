import type { Context } from 'hono'
import { deleteCookie, getSignedCookie, setSignedCookie } from 'hono/cookie'

const COOKIE = '__Host-wxhm_session'
const MAX_AGE = 30 * 86400

// 签名密钥里带上密码，改密码后旧的登录状态自动失效
const signingKey = (env: Env) => `${env.SESSION_SECRET}:${env.ADMIN_PASSWORD}`

export async function checkPassword(env: Env, input: string): Promise<boolean> {
  const digest = (s: string) => crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))
  const [a, b] = await Promise.all([digest(input), digest(env.ADMIN_PASSWORD)])
  return crypto.subtle.timingSafeEqual(a, b)
}

export async function isLoggedIn(c: Context<{ Bindings: Env }>): Promise<boolean> {
  const value = await getSignedCookie(c, signingKey(c.env), COOKIE)
  return !!value && Number(value) > Date.now()
}

export async function startSession(c: Context<{ Bindings: Env }>): Promise<void> {
  await setSignedCookie(c, COOKIE, String(Date.now() + MAX_AGE * 1000), signingKey(c.env), {
    path: '/',
    secure: true,
    httpOnly: true,
    sameSite: 'Lax',
    maxAge: MAX_AGE,
  })
}

export function endSession(c: Context<{ Bindings: Env }>): void {
  deleteCookie(c, COOKIE, { path: '/', secure: true })
}
