'use client'
// ONE DEVICE, SEVERAL ACCOUNTS (fix, Dec 12).
// Exam history and other progress are kept in localStorage, which belongs to the phone/browser, not to the account.
// So when a different account signed in on the same phone it saw the previous account's Exam History.
// Now every account has its own copy: when the signed-in account changes, the previous account's data is
// packed away under "eet_u_<their id>" and the new account gets back its own data (or a clean sheet).
// Key "eet_owner" remembers which account the live keys belong to.
export const PER_USER_KEYS = [
  'eet_tutor_chat', 'eet_results', 'eet_last_result', 'eet_combo', 'eet_novel', 'eet_game_best', 'eet_game_subject',
  'eet_session', 'eet_time', 'eet_ans', 'eet_marked', 'eet_ended', 'eet_pending',
  'eet_subjects', 'eet_mode', 'eet_custom', 'eet_quick_pref', 'eet_practice_pref',
  'eet_qotd', 'eet_wotd', 'eet_trivia', 'eet_trivia_best', 'eet_plan_rang', 'eet_wrapped_seen', 'eet_days', 'eet_plays',
]
const OWNER = 'eet_owner'
const pack = id => 'eet_u_' + id

// The daily cards (Question / Word of the Day) save their keys as soon as the dashboard shows, which can be a moment
// BEFORE the login check finishes. They are newer than the old shared history, so they never count as "old history"
// (otherwise a brand-new phone was asked "Exam history found on this device - is it yours?").
const NOT_HISTORY = ['eet_qotd', 'eet_wotd', 'eet_days', 'eet_plays', 'eet_trivia', 'eet_trivia_best', 'eet_plan_rang', 'eet_wrapped_seen']
function hasData() {
  try { return PER_USER_KEYS.some(k => !NOT_HISTORY.includes(k) && localStorage.getItem(k) !== null) } catch { return false }
}

// Called when we know who is signed in.
//   returns 'same'    : nothing to do (this account already owns the data on this device)
//           'switched': another account's data was packed away and this account's own data restored
//           'legacy'  : data from before this fix with no known owner (only when claimLegacy is false)
//           'claimed' : no data, or legacy data given to this account (claimLegacy true)
export function switchDeviceOwner(userId, { claimLegacy = false } = {}) {
  if (!userId || typeof window === 'undefined') return 'same'
  let owner = null
  try { owner = localStorage.getItem(OWNER) } catch { return 'same' }
  if (owner === userId) return 'same'
  if (!owner) {
    if (hasData() && !claimLegacy) return 'legacy'
    try { localStorage.setItem(OWNER, userId) } catch {}
    return 'claimed'
  }
  try {
    const out = {}
    PER_USER_KEYS.forEach(k => { const v = localStorage.getItem(k); if (v !== null) out[k] = v })
    try { localStorage.setItem(pack(owner), JSON.stringify(out)) } catch {}
    PER_USER_KEYS.forEach(k => localStorage.removeItem(k))
    const mine = JSON.parse(localStorage.getItem(pack(userId)) || 'null')
    if (mine) {
      Object.entries(mine).forEach(([k, v]) => { try { localStorage.setItem(k, v) } catch {} })
      localStorage.removeItem(pack(userId))
    }
    localStorage.setItem(OWNER, userId)
    // this account has nothing saved yet, but old unclaimed history exists: ask if it is theirs
    if (!mine && localStorage.getItem('eet_u_unclaimed')) return 'legacy'
  } catch {}
  return 'switched'
}

// Old history from before this fix (owner unknown): the student says whether it is theirs.
//   keep = true : it becomes this account's data
//   keep = false: it is put aside (never deleted) so the account it really belongs to can claim it later;
//                 this account starts with a clean sheet
export function settleLegacy(userId, keep) {
  if (!userId) return
  try {
    const live = hasData()
    const parked = localStorage.getItem('eet_u_unclaimed')
    if (keep && !live && parked) {
      Object.entries(JSON.parse(parked)).forEach(([k, v]) => { try { localStorage.setItem(k, v) } catch {} })
      localStorage.removeItem('eet_u_unclaimed')
    }
    if (!keep && live) {
      const out = {}
      PER_USER_KEYS.forEach(k => { const v = localStorage.getItem(k); if (v !== null) out[k] = v })
      localStorage.setItem('eet_u_unclaimed', JSON.stringify(out))
      PER_USER_KEYS.forEach(k => localStorage.removeItem(k))
    }
    localStorage.setItem(OWNER, userId)
  } catch {}
}
