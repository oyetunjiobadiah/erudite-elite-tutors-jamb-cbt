// Phase J3: speed limits for the server routes (supabase-setup.sql section 21, rate_hit).
// tooMany(db, key, max, seconds) -> true when this key already made "max" requests in the last "seconds".
// If the limit cannot be checked (e.g. section 21 not run yet), the request is allowed, so nothing ever breaks.
export async function tooMany(db: any, key: string, max: number, seconds: number) {
  try {
    const { data, error } = await db.rpc('rate_hit', { p_key: key, p_max: max, p_window_s: seconds })
    if (error) return false
    return data === false
  } catch { return false }
}

// The caller's address on Netlify (for routes used before log-in)
export function clientIp(req: Request) {
  return req.headers.get('x-nf-client-connection-ip') || (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'unknown'
}

export const SLOW_DOWN = 'Too many requests. Please wait a few minutes and try again.'
