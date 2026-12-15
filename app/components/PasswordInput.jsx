'use client'
// Password box with an eye button to show / hide the password (login and sign-up pages).
// Use it exactly like an <input>:  <PasswordInput value={password} onChange={e => setPassword(e.target.value)} placeholder="Password" className="..." />
import { useState } from 'react'

const Eye = ({ open }) => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" />
    {!open && <line x1="3" y1="3" x2="21" y2="21" />}
  </svg>
)

export default function PasswordInput({ className = '', style = /** @type {any} */ (undefined), ...props }) {
  const [show, setShow] = useState(false)
  return (
    <div className="relative w-full">
      <input {...props} type={show ? 'text' : 'password'} className={className} style={{ ...(style || {}), paddingRight: 44 }} />
      <button type="button" onClick={() => setShow(s => !s)} aria-label={show ? 'Hide password' : 'Show password'} title={show ? 'Hide password' : 'Show password'}
        className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-gray-500 hover:text-[#0A2463]">
        <Eye open={show} />
      </button>
    </div>
  )
}
