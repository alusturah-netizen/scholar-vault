'use client'

import { useState, type FormEvent } from 'react'
import { ArrowDownRight, ArrowRight, BookOpen, Eye, EyeOff, Layers3, LockKeyhole, Mail, Menu, Sparkles, Users, X } from 'lucide-react'
import Image from 'next/image'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { isAllowedPortalEmail } from '@/lib/portal-access'

export default function LandingPage() {
  const router = useRouter()
  const [mode, setMode] = useState<'login' | 'signup'>('login')
  const [showPassword, setShowPassword] = useState(false)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [mobileOpen, setMobileOpen] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setNotice('')
    const form = new FormData(event.currentTarget)
    const email = String(form.get('email') ?? '').trim().toLowerCase()
    const password = String(form.get('password') ?? '')
    if (!isAllowedPortalEmail(email)) {
      setError('Use a verified @loyolajesuit.org address or the authorized portal email.')
      return
    }
    if (password.length < 8) {
      setError('Your password must contain at least 8 characters.')
      return
    }
    setBusy(true)
    const supabase = createClient()
    if (mode === 'signup') {
      const { error: authError } = await supabase.auth.signUp({
        email,
        password,
        options: {
          emailRedirectTo: process.env.NEXT_PUBLIC_DEV_SUPABASE_REDIRECT_URL ?? `${window.location.origin}/auth/callback`,
        },
      })
      if (authError) {
        setError(authError.message.toLowerCase().includes('password') ? 'Choose a stronger password and try again.' : 'We could not create your account. Check your details or try again shortly.')
      } else {
        setNotice('Check your inbox to confirm your email, then return here to sign in.')
        setMode('login')
      }
    } else {
      const { error: authError } = await supabase.auth.signInWithPassword({ email, password })
      if (authError) {
        setError(authError.message.toLowerCase().includes('email not confirmed') ? 'Confirm your email using the link we sent you.' : 'We couldn’t sign you in with those details. Check your email and password.')
      } else {
        router.push('/workspace')
        router.refresh()
      }
    }
    setBusy(false)
  }

  async function resetPassword() {
    const email = (document.querySelector<HTMLInputElement>('#school-email')?.value ?? '').trim().toLowerCase()
    if (!isAllowedPortalEmail(email)) {
      setError('Enter an allowed portal email above, then choose “Forgot password”.')
      return
    }
    setError('')
    setNotice('')
    setBusy(true)
    const { error: resetError } = await createClient().auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/auth/callback?next=/auth/recovery`,
    })
    setBusy(false)
    setNotice(resetError ? 'We couldn’t send a reset link right now. Please try again shortly.' : 'If an account exists for this address, a reset link is on its way.')
  }

  return (
    <main className="landing-page">
      <section className="landing-hero" aria-labelledby="hero-title">
        <div className="hero-image" role="img" aria-label="A peaceful campus beside a lake at sunset" />
        <div className="hero-shade" />
        <header className="landing-header">
          <a className="brand brand-light" href="#top" aria-label="Scholar Vault home">
            <Image className="brand-mark" src="/argentum-logo.png" alt="" width={34} height={34} priority />
            <span>SCHOLAR <b>VAULT</b></span>
          </a>
          <nav className={`landing-nav ${mobileOpen ? 'is-open' : ''}`} aria-label="Main navigation">
            <a href="#features" onClick={() => setMobileOpen(false)}>Explore</a>
            <a href="#how-it-works" onClick={() => setMobileOpen(false)}>How it works</a>
            <a href="#access" onClick={() => setMobileOpen(false)}>School access</a>
          </nav>
          <button className="mobile-menu" onClick={() => setMobileOpen(!mobileOpen)} aria-label={mobileOpen ? 'Close menu' : 'Open menu'}>
            {mobileOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
        </header>

        <div className="hero-layout" id="top">
          <div className="hero-copy">
            <div className="eyebrow hero-eyebrow"><span className="eyebrow-dot" /> A learning space for LJC</div>
            <h1 id="hero-title">Learning has<br /><span>no limits.</span></h1>
            <p>Your central space for discovering resources, sharing knowledge and building learning communities.</p>
            <a className="hero-link" href="#features">Explore Scholar Vault <ArrowDownRight size={17} /></a>
            <div className="hero-caption"><span className="caption-line" /> Made for curious minds at Loyola Jesuit College</div>
          </div>

          <section className="auth-card" id="access" aria-labelledby="auth-heading">
            <div className="auth-card-heading">
              <div className="auth-icon"><LockKeyhole size={18} /></div>
              <div><span className="auth-kicker">Loyola Jesuit College</span><h2 id="auth-heading">{mode === 'login' ? 'Welcome back' : 'Join your school'}</h2></div>
            </div>
            <p className="auth-intro">{mode === 'login' ? 'Sign in with your school account to continue.' : 'Create an account with your school or approved portal email.'}</p>
            <form onSubmit={submit} className="auth-form">
              <label htmlFor="school-email">Email address</label>
              <div className="field-wrap"><Mail size={17} /><input id="school-email" name="email" type="email" autoComplete="email" placeholder="you@loyolajesuit.org" required /></div>
              <div className="password-label"><label htmlFor="school-password">Password</label>{mode === 'login' && <button type="button" className="text-link" onClick={resetPassword} disabled={busy}>Forgot password?</button>}</div>
              <div className="field-wrap"><LockKeyhole size={17} /><input id="school-password" name="password" type={showPassword ? 'text' : 'password'} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} placeholder="At least 8 characters" minLength={8} required /><button type="button" className="reveal-password" onClick={() => setShowPassword(!showPassword)} aria-label={showPassword ? 'Hide password' : 'Show password'}>{showPassword ? <EyeOff size={17} /> : <Eye size={17} />}</button></div>
              {error && <p className="form-message form-error" role="alert">{error}</p>}
              {notice && <p className="form-message form-success" role="status">{notice}</p>}
              <button className="auth-submit" type="submit" disabled={busy}>{busy ? 'Please wait…' : mode === 'login' ? 'Sign in to Scholar Vault' : 'Create school account'} <ArrowRight size={17} /></button>
            </form>
            <div className="auth-switch">{mode === 'login' ? 'New to Scholar Vault?' : 'Already have an account?'} <button className="text-link strong" onClick={() => { setError(''); setNotice(''); setMode(mode === 'login' ? 'signup' : 'login') }}>{mode === 'login' ? 'Create an account' : 'Sign in'}</button></div>
            <div className="auth-divider"><span /> <small>SECURE SCHOOL ACCESS</small> <span /></div>
            <p className="auth-footnote">Verified school accounts can access the portal.</p>
          </section>
        </div>
        <div className="hero-bottom"><span>DISCOVER</span><span>LEARN</span><span>GROW TOGETHER</span></div>
      </section>

      <section className="features-section" id="features">
        <div className="section-heading"><div><span className="eyebrow"><span className="eyebrow-dot" /> YOUR SCHOOL, ONE SPACE</span><h2>Everything you need<br />to keep learning.</h2></div><p>Good resources make a difference. Good people make it even better. Scholar Vault brings both closer.</p></div>
        <div className="feature-grid">
          <article className="feature-card feature-featured"><span className="feature-number">01 / VAULT</span><div className="feature-icon"><BookOpen size={21} /></div><h3>Find your next<br />breakthrough.</h3><p>Explore textbooks, notes, past questions and study guides selected for your classes.</p><a href="#access">Browse the vault <ArrowRight size={16} /></a><div className="book-stack" aria-hidden="true"><span /><span /><span /></div></article>
          <article className="feature-card"><span className="feature-number">02 / BACKPACK</span><div className="feature-icon"><Layers3 size={21} /></div><h3>Your learning,<br />within reach.</h3><p>Save the materials you love and keep your own library close wherever you go.</p><a href="#access">Build your Backpack <ArrowRight size={16} /></a></article>
          <article className="feature-card"><span className="feature-number">03 / CLASSES</span><div className="feature-icon"><Users size={21} /></div><h3>Better together.</h3><p>Create a class, share resources and keep the conversation going with classmates.</p><a href="#access">Meet your community <ArrowRight size={16} /></a></article>
          <article className="feature-card"><span className="feature-number">04 / TEACHERS</span><div className="feature-icon"><Sparkles size={20} /></div><h3>Knowledge<br />worth sharing.</h3><p>Teachers can contribute learning materials and help good ideas travel further.</p><a href="#access">Share a resource <ArrowRight size={16} /></a></article>
        </div>
      </section>

      <section className="closing-section" id="how-it-works"><div className="closing-topline"><span className="eyebrow"><span className="eyebrow-dot" /> MADE FOR THE LJC COMMUNITY</span><span className="closing-note">One school. Many ways to learn.</span></div><div className="closing-content"><h2>Open a world<br />of <em>possibility.</em></h2><a href="#access" className="closing-cta">Step inside <ArrowRight size={18} /></a></div><footer className="site-footer"><a className="brand" href="#top"><Image className="brand-mark" src="/argentum-logo.png" alt="" width={34} height={34} /><span>SCHOLAR <b>VAULT</b></span></a><span>Learning has no limits.</span><span>For the Loyola Jesuit College community</span></footer></section>
    </main>
  )
}
