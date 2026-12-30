import { StrictMode, useCallback, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'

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
    <section className="mt-8">
      <h2 className="text-lg font-semibold">{title}</h2>
      {error && <p role="alert" className="text-red-700">{error}</p>}
      <ul className="divide-y divide-slate-200">
        {data?.items.map((item) => <li key={item._id || item.id} className="flex items-center justify-between gap-3 py-2">{render(item, load, setError)}</li>)}
      </ul>
      {data?.total === 0 && <p>{empty}</p>}
      {data?.total > data?.limit && (
        <div className="mt-2 flex gap-2">
          {page > 1 && <button onClick={() => setPage(page - 1)}>Previous</button>}
          {page * data.limit < data.total && <button onClick={() => setPage(page + 1)}>Next</button>}
        </div>
      )}
    </section>
  )
}

import Appointments from './Appointments.jsx'

import Queue from './Queue.jsx'

function Dashboard({ me, onLogout }) {
  const { role, name } = me.user
  const doctorRow = (d, reload, setError) => (
    <>
      <span>{d.userId.name}, {d.speciality}: {d.available ? 'available' : 'unavailable'}</span>
      {role !== 'patient' && (
        <button onClick={() => api(`/doctors/${d._id}/availability`, 'PATCH', { available: !d.available }).then(reload).catch((e) => setError(e.message))}>
          Mark {d.available ? 'unavailable' : 'available'}
        </button>
      )}
    </>
  )
  return (
    <>
      <header className="flex items-center justify-between border-b-4 border-teal-800 pb-3">
        <div>
          <h1 className="text-2xl font-bold">{me.clinic.name}</h1>
          <p>{name} ({role.replace('clinic_', '')})</p>
        </div>
        <button onClick={onLogout}>Sign out</button>
      </header>
      <Queue api={api} role={role} />
      <Appointments api={api} List={List} role={role} />
      <List title="Doctors" path="/doctors" render={doctorRow} empty="No doctors yet." />
      {role === 'clinic_owner' && (
        <>
          <List title="Staff" path="/staff" empty="No staff yet."
            render={(u) => <span>{u.name}, {u.email}{!u.active && ' (deactivated)'}</span>} />
          <List title="Audit log" path="/audit" empty="No changes recorded yet. Reload after making one."
            render={(l) => <><span>{l.actorId?.name ?? 'System'}: {l.action}</span><time>{new Date(l.createdAt).toLocaleString('en-IN')}</time></>} />
        </>
      )}
    </>
  )
}

function App() {
  const [me, setMe] = useState(null)
  const [demo, setDemo] = useState(false)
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
  const logout = () => api('/auth/logout', 'POST').then(() => setMe(null))
  return (
    <main className="mx-auto max-w-2xl p-5">
      {me ? <Dashboard me={me} onLogout={logout} /> : (
        <>
          <h1 className="text-3xl font-bold text-teal-900">OPDSlot</h1>
          <p className="mt-1">Clinic bookings and the OPD queue.</p>
          <form className="mt-6 flex max-w-sm flex-col gap-2" onSubmit={(e) => { e.preventDefault(); signIn('/auth/login', Object.fromEntries(new FormData(e.target))) }}>
            <input name="email" type="email" required placeholder="Email" aria-label="Email" className="rounded border p-2" />
            <input name="password" type="password" required placeholder="Password" aria-label="Password" className="rounded border p-2" />
            <button disabled={busy}>Sign in</button>
          </form>
          {demo && (
            <div className="mt-6 flex flex-wrap gap-2">
              {[['clinic_owner', 'owner'], ['receptionist', 'receptionist'], ['doctor', 'doctor'], ['patient', 'patient']].map(([role, label]) => (
                <button key={role} disabled={busy} onClick={() => signIn('/auth/demo', { role })}>Try as {label}</button>
              ))}
            </div>
          )}
          {error && <p role="alert" className="mt-3 text-red-700">{error}</p>}
        </>
      )}
    </main>
  )
}

createRoot(document.getElementById('root')).render(<StrictMode><App /></StrictMode>)
