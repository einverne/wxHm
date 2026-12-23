export function detectPlatform(ua: string): string {
  if (/iPhone|iPad|iPod/.test(ua)) return 'iOS'
  if (/Android|HarmonyOS/.test(ua)) return 'Android'
  if (ua.includes('Windows')) return 'Windows'
  if (ua.includes('Macintosh')) return 'Mac'
  if (ua.includes('Linux')) return 'Linux'
  return 'Other'
}

/** 指定时区里的日期（YYYY-MM-DD），daysAgo 天之前。 */
export function dateIn(timeZone: string, daysAgo = 0, now = Date.now()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone }).format(now - daysAgo * 86_400_000)
}
