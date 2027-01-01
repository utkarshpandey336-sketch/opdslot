import { useEffect, useState } from 'react'
import { Avatar } from './Directory.jsx'

const IST = 'Asia/Kolkata'
const todayIst = () => new Intl.DateTimeFormat('en-CA', { timeZone: IST }).format(new Date())
const addDays = (day, n) => new Date(Date.parse(day) + n * 86400000).toISOString().slice(0, 10)
const validIso = (d) =>
  /^\d{4}-\d{2}-\d{2}$/.test(d) &&
  d >= '2024-01-01' &&
  d <= '2100-12-31' &&
  !Number.isNaN(Date.parse(d)) &&
  new Date(Date.parse(d)).toISOString().slice(0, 10) === d
const rupees = (p) => `₹${(p / 100).toLocaleString('en-IN')}`

export function Overview({ api }) {
  const [s, setS] = useState()
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [preset, setPreset] = useState('default')
  const [applied, setApplied] = useState(null)
  const [draft, setDraft] = useState({ from: '', to: '' })

  useEffect(() => {
    let live = true
    setLoading(true)
    setError('')
    const qs = applied ? `?from=${applied.from}&to=${applied.to}` : ''
    api(`/analytics${qs}`)
      .then((data) => {
        if (!live) return
        setS(data)
        setDraft((cur) => (applied ? { from: applied.from, to: applied.to } : cur.from ? cur : { from: data.from, to: data.to }))
      })
      .catch((e) => live && setError(e.message))
      .finally(() => live && setLoading(false))
    return () => { live = false }
  }, [api, applied])

  const pickPreset = (key) => {
    setError('')
    setPreset(key)
    if (key === 'default') {
      setApplied(null)
      return
    }
    const today = todayIst()
    const days = key === '7d' ? 6 : key === '30d' ? 29 : 89
    const next = { from: addDays(today, -days), to: today }
    setDraft(next)
    setApplied(next)
  }

  const applyCustom = (e) => {
    e.preventDefault()
    if (!validIso(draft.from) || !validIso(draft.to)) {
      setError('Enter valid dates in YYYY-MM-DD format.')
      return
    }
    if (draft.from > draft.to) {
      setError('Start date must be on or before end date.')
      return
    }
    setPreset('custom')
    setApplied({ from: draft.from, to: draft.to })
  }

  if (!s && error) return <p role="alert" className="error">{error}</p>
  if (!s) {
    return (
      <div className="space-y-4">
        <div className="stats">{[1, 2, 3, 4, 5, 6, 7, 8].map((i) => <div key={i} className="h-24 animate-pulse rounded-2xl bg-slate-100" />)}</div>
        <div className="card h-48 animate-pulse bg-slate-100" />
      </div>
    )
  }

  const totalConfirmed = s.daily.reduce((sum, d) => sum + d.count, 0)
  const cards = [
    ['Collected online', rupees(s.collectedPaise), 'border-l-4 border-l-emerald-500', 'Paid online only'],
    ['Due at desk', rupees(s.dueDeskPaise), 'border-l-4 border-l-amber-400', 'Unpaid cash & walk-ins'],
    ['Confirmed bookings', totalConfirmed.toLocaleString('en-IN'), 'border-l-4 border-l-brand', 'In selected window'],
    ['Average wait', s.avgWaitMinutes === null ? 'No data' : `${Math.round(s.avgWaitMinutes)} min`, 'border-l-4 border-l-sky-500', 'Scheduled visits only'],
    ['Refunded', rupees(s.refundedPaise), 'border-l-4 border-l-slate-400', 'Completed refunds'],
    ['Refund pending', rupees(s.refundPendingPaise), 'border-l-4 border-l-indigo-400', 'Awaiting settlement'],
    ['Refund failed', rupees(s.refundFailedPaise), 'border-l-4 border-l-red-500', 'Needs desk retry'],
    ['No-shows', `${s.noShow.missed} of ${s.noShow.eligible}`, 'border-l-4 border-l-violet-400', 'Past ended slots']
  ]

  const maxCount = Math.max(1, ...s.daily.map((d) => d.count))

  return (
    <section className="animate-fade-up space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900">Clinic Overview</h2>
          <p className="text-sm text-slate-500">
            Appointments dated <strong className="font-medium text-slate-700 tabular-nums">{s.from}</strong> to{' '}
            <strong className="font-medium text-slate-700 tabular-nums">{s.to}</strong>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {[['default', 'Default'], ['7d', '7D'], ['30d', '30D'], ['90d', '90D']].map(([key, label]) => (
            <button
              key={key}
              type="button"
              disabled={loading}
              aria-pressed={preset === key}
              onClick={() => pickPreset(key)}
              className={`pill px-3 py-1.5 text-xs ${preset === key ? 'on' : ''}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <form className="card flex flex-wrap items-end gap-3 p-4" onSubmit={applyCustom}>
        <label className="flex flex-col gap-1 text-xs font-semibold uppercase tracking-wide text-slate-500">
          From
          <input
            type="date"
            aria-label="From date"
            value={draft.from}
            onChange={(e) => setDraft((cur) => ({ ...cur, from: e.target.value }))}
            className="py-1.5 font-normal normal-case"
          />
        </label>
        <label className="flex flex-col gap-1 text-xs font-semibold uppercase tracking-wide text-slate-500">
          To
          <input
            type="date"
            aria-label="To date"
            value={draft.to}
            onChange={(e) => setDraft((cur) => ({ ...cur, to: e.target.value }))}
            className="py-1.5 font-normal normal-case"
          />
        </label>
        <button type="submit" className="btn btn-primary btn-sm px-4 py-2" disabled={loading}>
          {loading ? 'Loading…' : 'Apply range'}
        </button>
      </form>

      {error && <p role="alert" className="error">{error}</p>}

      <div className={`stats transition-opacity duration-200 ${loading ? 'opacity-60' : 'opacity-100'}`}>
        {cards.map(([label, value, accent, note]) => (
          <div key={label} className={`stat-card ${accent}`}>
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
            <p className="big mt-2">{value}</p>
            <p className="mt-1 text-[11px] text-slate-400">{note}</p>
          </div>
        ))}
      </div>

      <div className="card">
        <div className="mb-4 flex items-center justify-between">
          <h2>Daily confirmed volume</h2>
          <span className="badge brand tabular-nums">{totalConfirmed} bookings</span>
        </div>
        {s.daily.length === 0 ? (
          <p className="rounded-xl bg-slate-50 py-8 text-center text-sm text-slate-500">No confirmed appointments in this range yet.</p>
        ) : (
          <div className="space-y-3">
            {s.daily.map((d) => (
              <div key={d._id} className="grid grid-cols-[100px_1fr_40px] items-center gap-3 text-sm">
                <span className="font-medium text-slate-600 tabular-nums">{d._id}</span>
                <div className="h-3 overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-brand to-indigo-400 transition-all duration-500"
                    style={{ width: `${Math.max(6, Math.round((d.count / maxCount) * 100))}%` }}
                  />
                </div>
                <strong className="text-right text-slate-900 tabular-nums">{d.count}</strong>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  )
}

export function Team({ api, List, me, onNotify }) {
  const [role, setRole] = useState('receptionist')
  const [asking, setAsking] = useState()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [version, setVersion] = useState(0)

  const send = async (path, method, body, okMsg) => {
    setError('')
    setBusy(true)
    try {
      await api(path, method, body)
      setVersion((v) => v + 1)
      setAsking()
      if (okMsg) onNotify?.(okMsg)
      return true
    } catch (e) {
      setError(e.message)
      return false
    } finally {
      setBusy(false)
    }
  }

  const create = async (e) => {
    e.preventDefault()
    const form = e.target
    const { fee, ...data } = Object.fromEntries(new FormData(form))
    if (
      await send(
        '/staff',
        'POST',
        { ...data, role, ...(role === 'doctor' && { feePaise: Math.round(Number(fee) * 100) }) },
        `Added ${data.name}`
      )
    ) {
      form.reset()
    }
  }

  return (
    <div className="animate-fade-up space-y-5">
      <form className="card space-y-4" onSubmit={create}>
        <div>
          <h2>Add staff member</h2>
          <p className="text-xs text-slate-500">New accounts are strictly scoped to your clinic.</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <select aria-label="Role" value={role} onChange={(e) => setRole(e.target.value)}>
            <option value="receptionist">Receptionist</option>
            <option value="doctor">Doctor</option>
            <option value="clinic_owner">Owner</option>
          </select>
          <input name="name" required placeholder="Full name" aria-label="Name" />
          <input name="email" type="email" required placeholder="Email address" aria-label="Email" />
          <input name="password" type="password" required minLength="8" autoComplete="new-password" placeholder="Temporary password (8+ chars)" aria-label="Temporary password" />
          {role === 'doctor' && (
            <>
              <input name="speciality" required placeholder="Speciality (e.g. Cardiology)" aria-label="Speciality" />
              <input name="fee" type="number" min="0" step="0.01" required placeholder="Fee in ₹" aria-label="Fee in rupees" />
            </>
          )}
        </div>
        <div className="flex justify-end">
          <button className="btn btn-primary" disabled={busy}>
            {busy ? 'Adding…' : '+ Add staff member'}
          </button>
        </div>
      </form>

      {error && <p role="alert" className="error">{error}</p>}

      <List
        key={version}
        title="Clinic Staff"
        path="/staff"
        empty="No staff yet."
        render={(u) => (
          <>
            <span className="flex flex-wrap items-center gap-3">
              <Avatar name={u.name} small />
              <span>
                <span className="block text-sm font-semibold text-slate-900">{u.name}</span>
                <span className="block text-xs text-slate-500">{u.email}</span>
              </span>
              <span className={`badge capitalize ${u.role === 'clinic_owner' ? 'brand' : ''}`}>
                {u.role.replace('clinic_', '')}
              </span>
            </span>
            {!u.active ? (
              <span className="badge warn">Deactivated</span>
            ) : u.id === me.id ? (
              <span className="badge good">You</span>
            ) : asking === u.id ? (
              <span className="flex gap-2">
                <button
                  className="btn btn-danger btn-sm"
                  disabled={busy}
                  onClick={() => send(`/staff/${u.id}/deactivate`, 'PATCH', undefined, `Deactivated ${u.name}`)}
                >
                  Confirm deactivate
                </button>
                <button className="btn btn-sm" onClick={() => setAsking()}>Keep</button>
              </span>
            ) : (
              <button className="btn btn-danger btn-sm" onClick={() => setAsking(u.id)}>Deactivate</button>
            )}
          </>
        )}
      />
    </div>
  )
}