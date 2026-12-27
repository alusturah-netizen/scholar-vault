'use client'

import { useState, type FormEvent } from 'react'
import { ArrowRight, LockKeyhole } from 'lucide-react'
import Image from 'next/image'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'

export default function RecoveryPage() {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    const password = String(new FormData(event.currentTarget).get('password') ?? '')
    if (password.length < 8) { setError('Use at least 8 characters for your new password.'); return }
    setBusy(true)
    const { error: updateError } = await createClient().auth.updateUser({ password })
    setBusy(false)
    if (updateError) setError('We could not update your password. Request a new reset link and try again.')
    else setDone(true)
  }

  return <main className="recovery-page"><section className="recovery-card"><a className="brand" href="/"><Image className="brand-mark" src="/argentum-logo.png" alt="" width={34} height={34} /><span>SCHOLAR <b>VAULT</b></span></a><div className="recovery-icon"><LockKeyhole size={20} /></div><span className="panel-kicker">ACCOUNT SECURITY</span><h1>{done ? 'Password updated' : 'Choose a new password'}</h1><p>{done ? 'Your password is ready. Sign in to return to your learning space.' : 'Create a new password for your Scholar Vault account.'}</p>{done ? <button className="button button-dark recovery-submit" onClick={() => router.push('/')}>Return to sign in <ArrowRight size={16} /></button> : <form className="modal-form" onSubmit={submit}><label>New password<input name="password" type="password" minLength={8} autoComplete="new-password" required /></label>{error && <p className="form-message form-error" role="alert">{error}</p>}<button className="button button-dark recovery-submit" disabled={busy}>{busy ? 'Saving…' : 'Update password'} <ArrowRight size={16} /></button></form>}</section></main>
}
