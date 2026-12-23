import { useState } from 'react'
import { Lock, Zap } from 'lucide-react'
import { API_BASE, setToken } from '../api'

export default function LoginPage({ onLoginSuccess }) {
  const [mode, setMode] = useState('login')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const handleSubmit = async (e) => {
    e.preventDefault()
    setError('')
    setLoading(true)
    const endpoint = mode === 'login' ? '/api/auth/login' : '/api/auth/register'

    try {
      const res = await fetch(`${API_BASE}${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        throw new Error(data.detail || `Request failed (${res.status})`)
      }
      setToken(data.token)
      onLoginSuccess(data.user)
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'grid',
        placeItems: 'center',
        padding: '1.25rem',
        background: '#F8FAFC',
      }}
    >
      <div className="card" style={{ width: '100%', maxWidth: '400px', padding: '1.75rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '1.25rem' }}>
          <div className="brand-icon">
            <Zap size={20} />
          </div>
          <div>
            <h1 style={{ fontSize: '1.2rem', fontWeight: 700, color: '#0F172A' }}>
              PowerWise AI
            </h1>
            <p style={{ fontSize: '0.8rem', color: '#64748B' }}>
              Local Edge Energy Forecasting
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1.15rem' }}>
          <button
            type="button"
            className="toggle-btn"
            style={{
              flex: 1,
              justifyContent: 'center',
              background: mode === 'login' ? '#F0F9FF' : '#FFFFFF',
              borderColor: mode === 'login' ? '#BAE6FD' : '#CBD5E1',
              color: mode === 'login' ? '#0369A1' : '#475569',
              fontWeight: mode === 'login' ? 600 : 500,
            }}
            onClick={() => {
              setMode('login')
              setError('')
            }}
          >
            Sign In
          </button>
          <button
            type="button"
            className="toggle-btn"
            style={{
              flex: 1,
              justifyContent: 'center',
              background: mode === 'register' ? '#F0F9FF' : '#FFFFFF',
              borderColor: mode === 'register' ? '#BAE6FD' : '#CBD5E1',
              color: mode === 'register' ? '#0369A1' : '#475569',
              fontWeight: mode === 'register' ? 600 : 500,
            }}
            onClick={() => {
              setMode('register')
              setError('')
            }}
          >
            Create Account
          </button>
        </div>

        {error && (
          <div
            style={{
              padding: '0.65rem 0.8rem',
              borderRadius: '8px',
              background: '#FFFBEB',
              border: '1px solid #FCD34D',
              color: '#78350F',
              fontSize: '0.8rem',
              marginBottom: '0.9rem',
            }}
          >
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
          <div>
            <label
              htmlFor="auth-username"
              style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, color: '#334155', marginBottom: '0.3rem' }}
            >
              Username
            </label>
            <input
              id="auth-username"
              type="text"
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="demo"
              style={{
                width: '100%',
                padding: '0.55rem 0.75rem',
                borderRadius: '8px',
                border: '1px solid #CBD5E1',
                background: '#FFFFFF',
                color: '#0F172A',
                fontSize: '0.88rem',
              }}
            />
          </div>

          <div>
            <label
              htmlFor="auth-password"
              style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, color: '#334155', marginBottom: '0.3rem' }}
            >
              Password
            </label>
            <input
              id="auth-password"
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              style={{
                width: '100%',
                padding: '0.55rem 0.75rem',
                borderRadius: '8px',
                border: '1px solid #CBD5E1',
                background: '#FFFFFF',
                color: '#0F172A',
                fontSize: '0.88rem',
              }}
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            style={{
              marginTop: '0.25rem',
              padding: '0.6rem 1rem',
              borderRadius: '8px',
              border: 'none',
              background: '#0284C7',
              color: '#FFFFFF',
              fontWeight: 600,
              fontSize: '0.88rem',
              cursor: loading ? 'not-allowed' : 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '0.4rem',
            }}
          >
            <Lock size={15} />
            {loading ? 'Please wait...' : mode === 'login' ? 'Sign In' : 'Create Account'}
          </button>
        </form>

        <p style={{ marginTop: '1rem', fontSize: '0.76rem', color: '#64748B', textAlign: 'center' }}>
          Local demo credentials: <strong>demo</strong> / <strong>powerwise123</strong>
        </p>
      </div>
    </div>
  )
}
