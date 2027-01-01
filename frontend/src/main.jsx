import { StrictMode, useCallback, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import Queue from './Queue.jsx'
import Appointments from './Appointments.jsx'
import { Avatar, Directory, Clinic, AuthModal } from './Directory.jsx'
import { Overview, Team } from './Owner.jsx'

async function api(path, method = 'GET', body) {
  const res = await fetch(`/api${path}`, {
    method,
    credentials: 'include',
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
  const load = useCallback(
    () => api(`${path}?page=${page}&limit=10`).then(setData).catch((e) => setError(e.message)),
    [path, page]
  )
  useEffect(() => { load() }, [load])
  return (
    <section className="card mb-5">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2>{title}</h2>
        {typeof data?.total === 'number' && <span className="badge brand tabular-nums">{data.total} total</span>}
      </div>
      {error && <p role="alert" className="error">{error}</p>}
      <ul>
        {data?.items.map((item) => (
          <li key={item._id || item.id} className="row rounded-lg px-2 -mx-2">
            {render(item, load, setError)}
          </li>
        ))}
      </ul>
      {!data && !error && (
        <div className="space-y-2.5 py-2">
          {[1, 2, 3].map((i) => <div key={i} className="h-12 animate-pulse rounded-xl bg-slate-100" />)}
        </div>
      )}
      {data?.total === 0 && (
        <p className="rounded-xl bg-slate-50 py-8 text-center text-sm text-slate-500">{empty}</p>
      )}
      {data?.total > data?.limit && (
        <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3">
          <span className="text-xs text-slate-500 tabular-nums">
            Page {page} of {Math.ceil(data.total / data.limit)}
          </span>
          <div className="flex gap-2">
            {page > 1 && <button className="btn btn-sm" onClick={() => setPage(page - 1)}>← Previous</button>}
            {page * data.limit < data.total && <button className="btn btn-sm" onClick={() => setPage(page + 1)}>Next →</button>}
          </div>
        </div>
      )}
    </section>
  )
}

const TABS = {
  clinic_owner: ['Overview', 'Queue', 'Appointments', 'Team', 'Audit log'],
  receptionist: ['Queue', 'Appointments', 'Doctors'],
  doctor: ['Queue', 'Appointments', 'Doctors'],
  patient: ['Find a doctor', 'Appointments', 'Queue']
}

function BrandMark({ subtitle }) {
  return (
    <div className="flex items-center gap-2.5">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-brand to-indigo-600 text-lg font-bold text-white shadow-[0_6px_16px_-6px_rgba(95,111,255,0.75)]">
        +
      </span>
      <div className="leading-tight">
        <span className="block text-lg font-bold tracking-tight text-slate-900">
          OPD<span className="text-brand">Slot</span>
        </span>
        {subtitle && <span className="block max-w-[180px] truncate text-[11px] font-medium text-slate-500 sm:max-w-xs">{subtitle}</span>}
      </div>
    </div>
  )
}

function Dashboard({ me, onLogout, pending }) {
  const { role, name, id } = me.user
  const [tab, setTab] = useState(TABS[role][0])
  const [toast, setToast] = useState('')
  const timerRef = useRef()

  const notify = useCallback((msg) => {
    setToast(msg)
    clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => setToast(''), 3200)
  }, [])

  useEffect(() => () => clearTimeout(timerRef.current), [])

  const doctors = (
    <List
      title="Clinic Doctors"
      path="/doctors"
      empty="No doctors yet."
      render={(d, reload, setError) => (
        <>
          <span className="flex flex-wrap items-center gap-3">
            <Avatar name={d.userId.name} photoUrl={d.photoUrl} small />
            <span>
              <span className="block text-sm font-semibold text-slate-900">{d.userId.name}</span>
              <span className="block text-xs text-slate-500">{d.speciality || d.specialty}</span>
            </span>
            <span className={`badge ${d.available ? 'good' : 'warn'}`}>
              <span className={`h-1.5 w-1.5 rounded-full ${d.available ? 'bg-emerald-500 dot-live' : 'bg-amber-500'}`} />
              {d.available ? 'Available' : 'Unavailable'}
            </span>
          </span>
          {(role !== 'doctor' || d.userId._id === id) && (
            <button
              className={`btn btn-sm ${d.available ? 'btn-amber' : 'btn-emerald'}`}
              onClick={() =>
                api(`/doctors/${d._id}/availability`, 'PATCH', { available: !d.available })
                  .then(() => {
                    reload()
                    notify(`${d.userId.name} marked ${d.available ? 'unavailable' : 'available'}`)
                  })
                  .catch((e) => setError(e.message))
              }
            >
              Mark {d.available ? 'unavailable' : 'available'}
            </button>
          )}
        </>
      )}
    />
  )

  return (
    <div className="min-h-screen bg-[#f7f8fc]">
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3">
          <BrandMark subtitle={me.clinic.name} />
          <div className="flex items-center gap-3">
            <div className="hidden items-center gap-2.5 rounded-full border border-slate-200/80 bg-slate-50 py-1 pl-1.5 pr-3 sm:flex">
              <Avatar name={name} small />
              <div className="leading-tight">
                <p className="text-xs font-semibold text-slate-900">{name}</p>
                <p className="text-[11px] capitalize text-slate-500">{role.replace('clinic_', '')}</p>
              </div>
            </div>
            <button className="btn btn-sm" onClick={onLogout}>Sign out</button>
          </div>
        </div>
        <nav className="no-scrollbar mx-auto flex max-w-6xl gap-1 overflow-x-auto px-4 pb-2.5">
          {TABS[role].map((t) => {
            const active = t === tab
            return (
              <button
                key={t}
                aria-current={active ? 'page' : undefined}
                onClick={() => setTab(t)}
                className={`cursor-pointer whitespace-nowrap rounded-full px-4 py-1.5 text-sm font-medium transition-all duration-200 ${
                  active
                    ? 'bg-brand text-white shadow-[0_4px_12px_-4px_rgba(95,111,255,0.7)]'
                    : 'text-slate-600 hover:bg-brand-tint hover:text-brand-dark'
                }`}
              >
                {t}
              </button>
            )
          })}
        </nav>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-6">
        {tab === 'Find a doctor' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-brand-border/80 bg-white px-4 py-3 text-sm shadow-sm">
              <span className="flex items-center gap-2 text-slate-700">
                <span className="h-2 w-2 rounded-full bg-emerald-500 dot-live" />
                Signed in to <strong>{me.clinic.name}</strong>
              </span>
              <button className="btn btn-sm" onClick={onLogout}>Switch hospital</button>
            </div>
            {pending?.slug && pending.slug !== me.clinic.slug && (
              <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-brand-border bg-brand-tint px-4 py-3 text-sm text-brand-dark">
                <span>
                  {me.clinic.slug === 'sunrise'
                    ? `You're signed in to ${me.clinic.name} (quick demo accounts belong to Sunrise Clinic). Clinics stay strictly isolated — sign out to sign in or register at the other hospital.`
                    : `This account belongs to ${me.clinic.name}. Sign out to book at another hospital.`}
                </span>
                <button className="btn btn-sm" onClick={onLogout}>Sign out</button>
              </div>
            )}
            <Clinic
              api={api}
              slug={me.clinic.slug}
              initialDoctor={pending?.slug === me.clinic.slug ? pending.doctorId : undefined}
              signedIn
              onBooked={() => {
                setTab('Appointments')
                notify('Slot held — complete payment or confirm at desk.')
              }}
            />
          </div>
        )}
        {tab === 'Overview' && <Overview api={api} />}
        {tab === 'Queue' && <Queue api={api} role={role} onNotify={notify} />}
        {tab === 'Appointments' && <Appointments api={api} List={List} role={role} />}
        {tab === 'Doctors' && doctors}
        {tab === 'Team' && <><Team api={api} List={List} me={me.user} onNotify={notify} />{doctors}</>}
        {tab === 'Audit log' && (
          <List
            title="Audit log"
            path="/audit"
            empty="No changes recorded yet."
            render={(l) => (
              <>
                <span className="flex flex-wrap items-center gap-2.5 text-sm">
                  <span className="font-semibold text-slate-800">{l.actorId?.name ?? 'System'}</span>
                  <span className="badge brand font-mono text-[11px]">{l.action}</span>
                </span>
                <time className="text-xs text-slate-500 tabular-nums">{new Date(l.createdAt).toLocaleString('en-IN')}</time>
              </>
            )}
          />
        )}
      </main>

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="animate-fade-up fixed bottom-5 right-5 z-50 flex items-center gap-2.5 rounded-2xl border border-emerald-200 bg-slate-900 px-4 py-3 text-sm font-medium text-white shadow-2xl"
        >
          <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-500 text-xs font-bold text-white">✓</span>
          <span>{toast}</span>
          <button
            type="button"
            aria-label="Dismiss notification"
            onClick={() => setToast('')}
            className="ml-1 cursor-pointer text-slate-400 transition hover:text-white"
          >
            ×
          </button>
        </div>
      )}
    </div>
  )
}

function App() {
  const [me, setMe] = useState(null)
  const [demo, setDemo] = useState(false)
  const [clinicView, setClinicView] = useState()
  const [auth, setAuth] = useState()
  const [pending, setPending] = useState()

  const refresh = () => api('/me').then(setMe)
  useEffect(() => {
    refresh().catch(() => {})
    api('/config').then((c) => setDemo(c.demo)).catch(() => {})
  }, [])

  const signIn = async (path, body) => {
    await api(path, 'POST', body)
    setPending(auth)
    await refresh()
    setAuth()
  }

  const logout = () =>
    api('/auth/logout', 'POST')
      .then(() => { setMe(null); setPending(); setClinicView() })
      .catch((e) => alert(e.message))

  if (me) return <Dashboard key={me.user.id} me={me} onLogout={logout} pending={pending} />

  return (
    <div className="min-h-screen bg-[#f7f8fc]">
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3.5">
          <button className="cursor-pointer focus:outline-none" onClick={() => setClinicView()}>
            <BrandMark subtitle="Multi-hospital OPD SaaS" />
          </button>
          <div className="flex items-center gap-2.5">
            {clinicView && (
              <button className="btn btn-sm hidden sm:inline-flex" onClick={() => setClinicView()}>
                All hospitals
              </button>
            )}
            <button className="btn btn-primary" onClick={() => setAuth({})}>Sign in</button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-6 md:py-8">
        {clinicView ? (
          <>
            <button className="btn mb-4" onClick={() => setClinicView()}>← All hospitals</button>
            <Clinic
              api={api}
              slug={clinicView.slug}
              initialSpecialty={clinicView.specialty}
              onBook={(doctorId) => setAuth({ slug: clinicView.slug, doctorId })}
            />
          </>
        ) : (
          <Directory
            api={api}
            onOpen={(slug, specialty) => setClinicView({ slug, specialty })}
            onSignIn={() => setAuth({})}
          />
        )}
      </main>

      <footer className="mt-10 border-t border-slate-200/80 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-6 text-xs text-slate-500">
          <p><strong className="text-slate-700">OPDSlot</strong> · Multi-tenant OPD booking, idempotent payments & live SSE queue</p>
          <p>Node.js · Express · MongoDB · React · Tailwind · Docker</p>
        </div>
      </footer>

      {auth && <AuthModal slug={auth.slug} demo={demo} onSignIn={signIn} onClose={() => setAuth()} />}
    </div>
  )
}

createRoot(document.getElementById('root')).render(<StrictMode><App /></StrictMode>)