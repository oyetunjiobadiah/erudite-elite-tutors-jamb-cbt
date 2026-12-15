// JAMB-standard score out of 400.
// JAMB marks each of the 4 subjects out of 100 and adds them up (e.g. English 60 questions and the
// others 40 each all count 100 marks). So: score = average subject percentage x 4.
// per = { English: { score, total }, Mathematics: { score, total }, ... }
// Falls back to score/total x 400 when no per-subject data was saved.

// Modes that are full CBT papers: their results are shown as JAMB scores out of 400.
export const CBT_MODES = ['mock', 'exam', 'monthly']
export const isCbtMode = (mode) => CBT_MODES.includes(String(mode || '').toLowerCase())

export function jambScore(per, score, total) {
  const subs = Object.values(per || {}).filter(v => v && v.total > 0)
  if (subs.length) {
    const avg = subs.reduce((s, v) => s + v.score / v.total, 0) / subs.length
    return Math.round(avg * 400)
  }
  return Math.round((score || 0) / Math.max(1, total || 0) * 400)
}

// Each subject's mark out of 100 (JAMB style).
export const subjectMark = (v) => Math.round((v?.score || 0) / Math.max(1, v?.total || 0) * 100)
