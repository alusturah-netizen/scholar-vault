'use client'

import { useState, type FormEvent } from 'react'
import { ArrowRight } from 'lucide-react'
import { USERNAME_MAX_LENGTH, validateUsername } from '@/lib/profile'

type Props = {
  initialName: string
  onSave: (username: string) => Promise<string | null>
}

export default function UsernameDialog({ initialName, onSave }: Props) {
  const [name, setName] = useState(initialName)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const validated = validateUsername(name)
    if ('error' in validated) {
      setError(validated.error)
      return
    }
    setBusy(true)
    setError('')
    const problem = await onSave(validated.value)
    if (problem) setError(problem)
    setBusy(false)
  }

  return (
    <div className="modal-backdrop onboarding-backdrop">
      <section className="modal-card onboarding-card" role="dialog" aria-modal="true" aria-labelledby="onboarding-heading">
        <div className="onboarding-heading">
          <span className="panel-kicker">WELCOME TO SCHOLAR VAULT</span>
          <h2 id="onboarding-heading">What should Scholar Vault call you?</h2>
          <p>This becomes your username in classes, study buddies and the Vault, so pick something your classmates will recognise.</p>
        </div>
        <form className="modal-form onboarding-form" onSubmit={submit}>
          <label>
            Your username
            <input
              name="username"
              value={name}
              onChange={(event) => { setName(event.target.value); setError('') }}
              maxLength={USERNAME_MAX_LENGTH}
              autoComplete="nickname"
              autoFocus
              placeholder="e.g. Ada or adalovelace"
              required
            />
          </label>
          {error && <p className="form-message form-error" role="alert">{error}</p>}
          <button className="button button-dark onboarding-submit" type="submit" disabled={busy || name.trim().length < 2}>
            {busy ? 'Saving…' : 'Continue to Scholar Vault'}
            <ArrowRight size={16} />
          </button>
        </form>
      </section>
    </div>
  )
}
