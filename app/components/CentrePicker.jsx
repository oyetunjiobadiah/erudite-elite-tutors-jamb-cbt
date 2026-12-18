'use client'
// Tutorial logos + the searchable list of tutorials (supabase-setup.sql section 18).
//   <CentrePicker value={centre} onChange={setCentre} />  searchable list of ACTIVE tutorials (logo, name, city); used on
//        the sign-up page and in My Tutorial -> Join. The student then types THAT tutorial's access key.
//   <CentreLogo url name size />  the logo, or the tutorial's initials when it has none
//   uploadCentreLogo(file, userId)  resizes the picture (whole logo kept, white background, 256 px) and uploads it to the
//        public Storage bucket 'centre-logos' inside the user's own folder; returns the public link.
import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'

const initials = (n = '') => n.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '🏫'

export function CentreLogo({ url = '', name = '', size = 44, className = '' }) {
  const [bad, setBad] = useState(false)
  const box = { width: size, height: size, minWidth: size }
  if (url && !bad) return <img src={url} alt={name ? `${name} logo` : 'Tutorial logo'} onError={() => setBad(true)} style={box} className={`rounded-xl object-contain bg-white border ${className}`} />
  return <div style={{ ...box, fontSize: size * 0.36 }} className={`rounded-xl bg-[#0A2463] text-[#D4AF37] font-black flex items-center justify-center ${className}`} aria-hidden="true">{initials(name)}</div>
}

function containJpeg(file, size = 256) {
  return new Promise((resolve, reject) => {
    const img = new Image(), url = URL.createObjectURL(file)
    img.onload = () => {
      const c = document.createElement('canvas'); c.width = size; c.height = size
      const ctx = c.getContext('2d'); if (!ctx) { reject(new Error('Your browser cannot resize pictures')); return }
      ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, size, size)
      const k = Math.min(size / img.width, size / img.height), w = img.width * k, h = img.height * k
      ctx.drawImage(img, (size - w) / 2, (size - h) / 2, w, h)
      URL.revokeObjectURL(url)
      c.toBlob(b => b ? resolve(b) : reject(new Error('Could not read the picture')), 'image/jpeg', 0.9)
    }
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('That file is not a picture. Choose a JPG or PNG logo.')) }
    img.src = url
  })
}

export async function uploadCentreLogo(file, userId) {
  if (!file) throw new Error('Choose the logo picture')
  if (!/^image\//.test(file.type || '')) throw new Error('The logo must be a picture (JPG or PNG)')
  if (file.size > 10 * 1024 * 1024) throw new Error('That picture is too large (max 10 MB)')
  const blob = await containJpeg(file)
  const path = `${userId}/logo-${Date.now()}.jpg`
  const up = await supabase.storage.from('centre-logos').upload(path, blob, { contentType: 'image/jpeg', upsert: false })  // new name each time, so no overwrite needed
  if (up.error) throw new Error('Could not upload the logo: ' + up.error.message)
  return supabase.storage.from('centre-logos').getPublicUrl(path).data.publicUrl
}

export default function CentrePicker({ value = /** @type {any} */ (null), onChange, compact = false }) {
  const [q, setQ] = useState('')
  const [list, setList] = useState(null)
  const [err, setErr] = useState('')
  useEffect(() => {
    let off = false
    const t = setTimeout(async () => {
      const { data, error } = await supabase.rpc('centre_directory', { p_search: q.trim() })
      if (off) return
      if (error) { setErr('The list of tutorials is not available right now.'); setList([]); return }
      setErr(''); setList(Array.isArray(data) ? data : [])
    }, q ? 300 : 0)
    return () => { off = true; clearTimeout(t) }
  }, [q])

  if (value) return (
    <div className="flex items-center gap-3 border-2 border-[#D4AF37] bg-[#FFF8DC] rounded-xl p-2.5">
      <CentreLogo url={value.logo_url} name={value.name} size={40} />
      <div className="flex-1 min-w-0"><p className="font-black text-[#0A2463] text-sm truncate">{value.name}</p>{value.city && <p className="text-[11px] text-gray-500 truncate">{value.city}</p>}</div>
      <button type="button" onClick={() => onChange(null)} className="text-xs font-bold border border-gray-300 bg-white rounded-lg px-2.5 py-1.5">Change</button>
    </div>
  )
  return (
    <div>
      <input value={q} onChange={e => setQ(e.target.value)} placeholder="🔍 Search tutorial name or town" aria-label="Search tutorials"
        className="w-full border rounded-xl px-3 py-2.5 text-sm outline-none bg-white focus:border-[#0A2463]" />
      <div className={`mt-2 border rounded-xl bg-white overflow-y-auto divide-y ${compact ? 'max-h-48' : 'max-h-64'}`} role="listbox" aria-label="Tutorials">
        {list === null ? <p className="p-3 text-xs text-gray-500">Loading tutorials…</p>
          : !list.length ? <p className="p-3 text-xs text-gray-500">{err || (q ? 'No tutorial with that name yet.' : 'No tutorials on the app yet.')}</p>
          : list.map(c => (
            <button key={c.id} type="button" role="option" aria-selected={false} onClick={() => onChange(c)} className="w-full flex items-center gap-3 p-2.5 text-left hover:bg-[#F5F7FF]">
              <CentreLogo url={c.logo_url} name={c.name} size={36} />
              <div className="flex-1 min-w-0"><p className="font-bold text-sm text-[#0A2463] truncate">{c.name}</p>{c.city && <p className="text-[11px] text-gray-500 truncate">{c.city}</p>}</div>
              <span className="text-xs font-bold text-[#0A2463]">Choose ›</span>
            </button>))}
      </div>
    </div>
  )
}
