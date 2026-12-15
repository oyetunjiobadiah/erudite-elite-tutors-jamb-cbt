'use client'
// Number of questions + time picker (Study Mode, Practice by Topic).
// <CountTimePicker count={n} setCount={fn} time={minutes} setTime={fn} />   time 0 = untimed
export const COUNT_OPTIONS = [10, 20, 30, 40, 50, 60, 100]
export const TIME_OPTIONS = [0, 10, 15, 20, 30, 45, 60, 90, 120]
export const fmtTime = t => t === 0 ? 'Untimed' : t >= 60 ? `${t / 60} hr${t > 60 ? 's' : ''}` : `${t} mins`

export default function CountTimePicker({ count, setCount, time, setTime }) {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4">
      <div>
        <p className="font-bold text-sm">Number of Questions</p>
        <div className="flex flex-wrap gap-2 mt-2">{COUNT_OPTIONS.map(n => <button key={n} onClick={() => setCount(n)} className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${count === n ? 'bg-[#0A2463] text-white border-[#0A2463]' : 'bg-white'}`}>{n}</button>)}</div>
        <label className="flex items-center gap-2 mt-2 text-xs text-gray-600">Or type a number:<input type="number" min={1} max={200} value={count} onChange={e => setCount(Math.max(1, Math.min(200, Number(e.target.value) || 1)))} className="w-20 border rounded-lg px-2 py-1 text-sm font-bold" /></label>
      </div>
      <div>
        <p className="font-bold text-sm">Time</p>
        <div className="flex flex-wrap gap-2 mt-2">{TIME_OPTIONS.map(t => <button key={t} onClick={() => setTime(t)} className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${time === t ? 'bg-[#D4AF37] text-[#0A2463] border-[#D4AF37]' : 'bg-white'}`}>{fmtTime(t)}</button>)}</div>
        <label className="flex items-center gap-2 mt-2 text-xs text-gray-600">Or exact minutes:<input type="number" min={0} max={300} value={time} onChange={e => setTime(Math.max(0, Math.min(300, Number(e.target.value) || 0)))} className="w-20 border rounded-lg px-2 py-1 text-sm font-bold" /><span>(0 = untimed)</span></label>
      </div>
    </div>
  )
}
