'use client'

import { useState, type FormEvent } from 'react'
import { Camera, Trash2 } from 'lucide-react'
import UserAvatar from '@/components/user-avatar'
import { removeAvatar, uploadAvatar } from '@/lib/avatar'
import { USERNAME_MAX_LENGTH, validateUsername } from '@/lib/profile'

type Props = {
  profile: { id: string; name: string; avatarUrl: string | null }
  onClose: () => void
  onSaved: (changes: { name: string; avatarUrl: string | null }) => void
}

export default function ProfileDialog({ profile, onClose, onSaved }: Props) {
  const [name, setName] = useState(profile.name)
  const [avatarUrl, setAvatarUrl] = useState(profile.avatarUrl)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  async function pickPhoto(file: File) {
    setBusy(true)
    setError('')
    setNotice('')
    const result = await uploadAvatar(file, avatarUrl)
    if ('error' in result) setError(result.error)
    else {
      setAvatarUrl(result.path)
      onSaved({ name, avatarUrl: result.path })
      setNotice('Your profile picture is updated.')
    }
    setBusy(false)
  }

  async function clearPhoto() {
    setBusy(true)
    setError('')
    setNotice('')
    const problem = await removeAvatar(avatarUrl)
    if (problem) setError(problem)
    else {
      setAvatarUrl(null)
      onSaved({ name, avatarUrl: null })
      setNotice('Your profile picture was removed. The generated avatar is back.')
    }
    setBusy(false)
  }

  async function saveName(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const validated = validateUsername(name)
    if ('error' in validated) {
      setError(validated.error)
      return
    }
    setBusy(true)
    setError('')
    setNotice('')
    const { data: updated, error: updateError } = await (await import('@/lib/supabase/client')).createClient()
      .from('profiles')
      .update({ display_name: validated.value, username_set_at: new Date().toISOString() })
      .eq('id', profile.id)
      .select('id')
    if (updateError || !updated?.length) setError('Your username could not be saved. Please try again.')
    else {
      setName(validated.value)
      onSaved({ name: validated.value, avatarUrl })
      setNotice('Your username is updated.')
    }
    setBusy(false)
  }

  return (
    <div className="profile-dialog">
      <div className="profile-summary">
        <UserAvatar userId={profile.id} name={name} avatarUrl={avatarUrl} size={72} />
        <div className="profile-summary-text">
          <b>{name}</b>
          <small>{avatarUrl ? 'Custom profile picture' : 'Generated avatar from your account'}</small>
          <div className="profile-photo-actions">
            <label className={busy ? 'button button-light profile-upload is-busy' : 'button button-light profile-upload'}>
              <Camera size={15} /> {avatarUrl ? 'Change photo' : 'Upload photo'}
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="sr-only"
                disabled={busy}
                onChange={(event) => {
                  const file = event.target.files?.[0]
                  event.target.value = ''
                  if (file) void pickPhoto(file)
                }}
              />
            </label>
            {avatarUrl && (
              <button type="button" className="button button-light" disabled={busy} onClick={() => void clearPhoto()}>
                <Trash2 size={15} /> Remove
              </button>
            )}
          </div>
        </div>
      </div>
      <form className="modal-form profile-name-form" onSubmit={saveName}>
        <label>
          Username
          <input
            name="username"
            value={name}
            onChange={(event) => { setName(event.target.value); setError('') }}
            maxLength={USERNAME_MAX_LENGTH}
            autoComplete="nickname"
            placeholder="What should Scholar Vault call you?"
            required
          />
        </label>
        <p className="profile-hint">This is how your name appears across classes, study buddies and the Vault.</p>
        {error && <p className="form-message form-error" role="alert">{error}</p>}
        {notice && <p className="form-message form-success" role="status">{notice}</p>}
        <div className="modal-actions">
          <button type="button" className="button button-light" onClick={onClose}>Close</button>
          <button className="button button-dark" disabled={busy}>{busy ? 'Saving…' : 'Save username'}</button>
        </div>
      </form>
    </div>
  )
}
