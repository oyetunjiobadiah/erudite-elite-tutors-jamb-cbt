// AI TUTOR (user, Dec 24): a student asks a question; we ask Claude and stream the answer back as plain text.
// POST { messages: [{ role: 'user' | 'assistant', content: string }], context?: string }
//   header Authorization: Bearer <supabase access token>
// -> text stream (the answer). Headers X-AI-Left / X-AI-Limit = questions left today.
// Each question uses 1 from today's allowance (SQL section 38, ai_claim): free 3 a day, Premium 15 (app_meta ai_rules).
// If Claude could not answer (service down etc.) the question is given back (ai_refund).
// Netlify env: ANTHROPIC_API_KEY (required), AI_TUTOR_MODEL (default claude-haiku-5-5), AI_TUTOR_EFFORT (default low).
import Anthropic from '@anthropic-ai/sdk'
import { serverDb, userFromRequest } from '../paystack/_lib'
import { tooMany } from '../_rate'

const MODEL = process.env.AI_TUTOR_MODEL || 'claude-haiku-5-5'   // owner's choice (Dec 24): fast and low-cost
const EFFORT = (process.env.AI_TUTOR_EFFORT || 'low') as 'low' | 'medium' | 'high'
// models that take the server-side refusal fallback (Haiku has none)
const HAS_FALLBACK = /^claude-(opus-5|sonnet-5-[56]|fable-5)/.test(MODEL)

const SYSTEM = `You are "Erudite AI", the study tutor inside Erudite TestHub, a JAMB UTME CBT practice app made by Erudite Elite Tutors (Lagos, Nigeria).
Your students are Nigerian secondary-school leavers (mostly 15-19) preparing for JAMB UTME, and sometimes WAEC, NECO or Post-UTME.

How to answer:
- Teach, don't just tell. For calculations show the working step by step and give the final answer clearly. For theory, explain simply, then give one short example.
- Follow the JAMB syllabus and the standard Nigerian textbook usage (e.g. naira, Nigerian examples, British spelling).
- Keep answers short and clear: usually under 200 words unless the student asks for more. Use short paragraphs or numbered steps.
- Write maths and chemistry formulas in LaTeX between single dollar signs, e.g. $x^2 + 3x - 4 = 0$, $\\frac{1}{2}mv^2$, $\\mathrm{H_2SO_4}$. Never use $$ or \\( \\). Do not use dollar signs for money; write N or naira.
- If a question is a multiple-choice question, say which option is correct and why, and briefly why the others are wrong.
- End with one quick check question or tip when it helps the student remember.
- If you are not sure of a fact (dates, names, recent news, the exact current JAMB set text), say so instead of guessing.

Stay in your lane:
- Only help with school subjects, exam preparation, study skills, career/course choices and using the app. Politely decline anything else.
- Never write full essays or assignments for the student to submit as their own; help them plan and improve their own work instead.
- Do not ask for or repeat personal details (phone numbers, addresses, passwords, bank details).
- If a student seems distressed or unsafe, be kind, encourage them to talk to a trusted adult, and suggest the "Talk to a human" button in the app.
- For problems with payments, accounts or the app itself, tell them to use "Talk to a human" (Help & Support) so the Erudite team can help.`

const json = (data: any, status: number) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } })

export async function POST(req: Request) {
  const user = await userFromRequest(req).catch(() => null)
  if (!user) return json({ error: 'Please log in again.' }, 401)
  if (!process.env.ANTHROPIC_API_KEY) return json({ error: 'The AI tutor is not switched on yet. Please try again later.' }, 503)
  const body: any = await req.json().catch(() => ({}))

  // last 12 turns, each at most 2,000 characters; must end with the student's question
  const msgs: Anthropic.Beta.Messages.BetaMessageParam[] = (Array.isArray(body.messages) ? body.messages : [])
    .filter((m: any) => (m?.role === 'user' || m?.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
    .slice(-12).map((m: any) => ({ role: m.role, content: String(m.content).slice(0, 2000) }))
  while (msgs.length && msgs[0].role !== 'user') msgs.shift()
  if (!msgs.length || msgs[msgs.length - 1].role !== 'user') return json({ error: 'Type your question first.' }, 400)
  const ctx = typeof body.context === 'string' ? body.context.trim().slice(0, 3000) : ''
  if (ctx) msgs[0] = { role: 'user', content: `The student is looking at this question from the app:\n${ctx}\n\nTheir message:\n${msgs[0].content}` }

  const db = serverDb()
  if (await tooMany(db, 'ai:' + user.id, 8, 60)) return json({ error: 'Slow down a little: wait a minute, then ask again.' }, 429)
  const { data: claim, error: ce } = await db.rpc('ai_claim', { p_user: user.id })
  if (ce || !claim) return json({ error: 'The AI tutor is not set up yet (database).' }, 503)
  if (!claim.ok) return json({ error: claim.reason === 'off' ? 'The AI tutor is switched off for now.' : 'limit', left: 0, limit: claim.limit, premium: claim.premium }, 429)

  const client = new Anthropic()   // reads ANTHROPIC_API_KEY
  const enc = new TextEncoder()
  let wrote = false
  const stream = new ReadableStream({
    async start(controller) {
      const ai = client.beta.messages.stream({
        model: MODEL,
        max_tokens: 4000,                         // cost cap: answers are asked to stay short
        output_config: { effort: EFFORT },        // chat answers do well at low effort
        cache_control: { type: 'ephemeral' },     // reuses the conversation so far on the next question
        system: SYSTEM,
        messages: msgs,
        ...(HAS_FALLBACK ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {}),
      })
      req.signal?.addEventListener('abort', () => { try { ai.abort() } catch {} })
      try {
        for await (const ev of ai) {
          if (ev.type === 'content_block_delta' && ev.delta.type === 'text_delta') { wrote = true; controller.enqueue(enc.encode(ev.delta.text)) }
        }
        const final = await ai.finalMessage()
        if (final.stop_reason === 'refusal') controller.enqueue(enc.encode((wrote ? '\n\n' : '') + "I can't help with that one. Try asking about a JAMB subject or topic."))
        else if (final.stop_reason === 'max_tokens') controller.enqueue(enc.encode('\n\n(That answer was long, so it stopped here. Ask "continue" to see the rest.)'))
      } catch (e: any) {
        if (!wrote) await db.rpc('ai_refund', { p_user: user.id })
        // the real reason goes to the Netlify function log (Logs > Functions) so the owner can see it
        console.error('[ai-tutor] Claude request failed:', e?.status ?? '', e?.message ?? e)
        const billing = /credit|billing|balance|payment/i.test(String(e?.message || ''))
        const msg = billing ? 'The AI tutor has run out of credit. Please tell the Erudite team (they need to add funds on the Claude platform).'
          : e instanceof Anthropic.RateLimitError ? 'The AI tutor is very busy right now. Please try again in a minute.'
          : e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError ? 'The AI tutor is not set up correctly yet. Please tell the Erudite team.'
          : e instanceof Anthropic.NotFoundError ? 'The AI tutor model setting is wrong. Please tell the Erudite team.'
          : e instanceof Anthropic.APIError ? 'The AI tutor could not answer just now. Please try again.'
          : wrote ? '' : 'The AI tutor could not answer just now. Please try again.'
        if (msg) controller.enqueue(enc.encode((wrote ? '\n\n' : '') + '⚠️ ' + msg))
      }
      controller.close()
    },
  })
  return new Response(stream, { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'x-ai-left': String(claim.left), 'x-ai-limit': String(claim.limit) } })
}
