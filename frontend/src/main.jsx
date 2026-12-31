import { StrictMode, useCallback, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import Queue from './Queue.jsx'
import Appointments from './Appointments.jsx'
import { Overview, Team } from './Owner.jsx'

async function api(path, method = 'GET', body) {
  const res = await fetch(`/api${path}`, {
    method, credentials: 'include',
    headers: body && { 'content-type': 'application/json' },
    body: body && JSON.stringify(body)
  })
  const data = res.status === 204 ? null : await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.message || 'Could not reach the server')
  return data
}

function List({ title, path, render, empty }) {
  const [page, setPage] = useState(1)
  const [data, setData] = useState()
  const [error, setError] = useState('')
  const load = useCallback(() => api(`${path}?page=${page}&limit=10`).then(setData).catch((e) => setError(e.message)), [path, page])
  useEffect(() => { load() }, [load])
  return (
    <section className="card mb-4">
      <h2>{title}</h2>
      {error && <p role="alert" className="error">{error}</p>}
      <ul >
        {data?.items.map((item) => <li key={item._id || item.id} className="row">{render(item, load, setError)}</li>)}
      </ul>
      {!data && !error && <p className="muted">Loading…</p>}
      {data?.total === 0 && <p className="muted">{empty}</p>}
      {data?.total > data?.limit && (
        <div className="mt-2 flex gap-2">
          {page > 1 && <button onClick={() => setPage(page - 1)}>Previous</button>}
          {page * data.limit < data.total && <button onClick={() => setPage(page + 1)}>Next</button>}
        </div>
      )}
    </section>
  )
}

const TABS = {
  clinic_owner: ['Overview', 'Queue', 'Appointments', 'Team', 'Audit log'],
  receptionist: ['Queue', 'Appointments', 'Doctors'],
  doctor: ['Queue', 'Appointments', 'Doctors'],
  patient: ['Appointments', 'Queue']
}

function Dashboard({ me, onLogout }) {
  const { role, name, id } = me.user
  const [tab, setTab] = useState(TABS[role][0])
  const doctors = <List title="Doctors" path="/doctors" empty="No doctors yet." render={(d, reload, setError) => (
    <>
      <span>{d.userId.name}, {d.speciality} <span className={`badge ${d.available ? 'good' : 'warn'}`}>{d.available ? 'Available' : 'Unavailable'}</span></span>
      {(role !== 'doctor' || d.userId._id === id) && (
        <button onClick={() => api(`/doctors/${d._id}/availability`, 'PATCH', { available: !d.available }).then(reload).catch((e) => setError(e.message))}>
          Mark {d.available ? 'unavailable' : 'available'}
        </button>
      )}
    </>
  )} />
  return (
    <div className="min-h-screen">
      <header className="bg-teal-900 text-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 p-4">
          <div><h1 className="text-lg font-bold">OPDSlot · {me.clinic.name}</h1><p className="text-sm text-teal-100">{name}, {role.replace('clinic_', '')}</p></div>
          <button onClick={onLogout}>Sign out</button>
        </div>
        <nav className="mx-auto flex max-w-5xl gap-2 overflow-x-auto px-4 pb-3">
          {TABS[role].map((t) => <button key={t} aria-current={t === tab ? 'page' : undefined} className={`whitespace-nowrap ${t === tab ? 'bg-teal-100' : ''}`} onClick={() => setTab(t)}>{t}</button>)}
        </nav>
      </header>
      <main className="mx-auto max-w-5xl p-4">
        {tab === 'Overview' && <Overview api={api} />}
        {tab === 'Queue' && <Queue api={api} role={role} />}
        {tab === 'Appointments' && <Appointments api={api} List={List} role={role} />}
        {tab === 'Doctors' && doctors}
        {tab === 'Team' && <><Team api={api} List={List} me={me.user} />{doctors}</>}
        {tab === 'Audit log' && <List title="Audit log" path="/audit" empty="No changes recorded yet."
          render={(l) => <><span>{l.actorId?.name ?? 'System'} <span className="badge">{l.action}</span></span><time className="muted">{new Date(l.createdAt).toLocaleString('en-IN')}</time></>} />}
      </main>
    </div>
  )
}

function App() {
  const [me, setMe] = useState(null)
  const [demo, setDemo] = useState(false)
  const [signup, setSignup] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const refresh = () => api('/me').then(setMe)
  useEffect(() => {
    refresh().catch(() => {})
    api('/config').then((c) => setDemo(c.demo)).catch((e) => setError(e.message))
  }, [])
  const signIn = async (path, body) => {
    setBusy(true); setError('')
    try { await api(path, 'POST', body); await refresh() }
    catch (e) { setError(e.message) }
    setBusy(false)
  }
  const logout = () => api('/auth/logout', 'POST').then(() => setMe(null)).catch((e) => setError(e.message))
  if (me) return <Dashboard key={me.user.id} me={me} onLogout={logout} />
  return (
    <main className="mx-auto max-w-sm p-4 pt-12">
      <h1 className="text-3xl font-bold text-teal-900">OPDSlot</h1>
      <p className="muted mb-4">Clinic bookings and the live OPD queue.</p>
      <form className="card flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); signIn(signup ? '/auth/register' : '/auth/login', Object.fromEntries(new FormData(e.target))) }}>
        <h2>{signup ? 'Patient sign up' : 'Sign in'}</h2>
        {signup && <><input name="name" required placeholder="Your name" aria-label="Your name" /><input name="clinicSlug" required placeholder="Clinic code, e.g. sunrise" aria-label="Clinic code" /></>}
        <input name="email" type="email" required placeholder="Email" aria-label="Email" />
        <input name="password" type="password" required minLength={signup ? 8 : undefined} placeholder="Password" aria-label="Password" />
        <button disabled={busy}>{busy ? 'Please wait…' : signup ? 'Create account' : 'Sign in'}</button>
        <button type="button" className="border-transparent" onClick={() => { setSignup(!signup); setError('') }}>{signup ? 'I already have an account' : 'New patient? Sign up'}</button>
      </form>
      {error && <p role="alert" className="error mt-3">{error}</p>}
      {demo && (
        <div className="mt-4 grid grid-cols-2 gap-2">
          {[['clinic_owner', 'owner'], ['receptionist', 'receptionist'], ['doctor', 'doctor'], ['patient', 'patient']].map(([role, label]) => (
            <button key={role} disabled={busy} onClick={() => signIn('/auth/demo', { role })}>Try as {label}</button>
          ))}
        </div>
      )}
    </main>
  )
}

createRoot(document.getElementById('root')).render(<StrictMode><App /></StrictMode>)
