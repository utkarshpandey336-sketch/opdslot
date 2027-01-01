import { useEffect, useMemo, useState } from 'react'

const IST = 'Asia/Kolkata'
const todayIst = () => new Intl.DateTimeFormat('en-CA', { timeZone: IST }).format(new Date())
const rupees = (p) => `₹${(p / 100).toLocaleString('en-IN')}`
const addDays = (day, n) => new Date(Date.parse(day) + n * 86400000).toISOString().slice(0, 10)
const complete = (d) =>
  /^\d{4}-\d{2}-\d{2}$/.test(d) && d >= '2024-01-01' && d <= '2100-12-31' && d >= todayIst()

const ICONS = {
  All: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
  'General Medicine': 'M12 5v14M5 12h14',
  Dermatology: 'M12 3c4 5 6 8 6 11a6 6 0 0 1-12 0c0-3 2-6 6-11z',
  Pediatrics: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM8 14q4 3 8 0',
  Orthopedics: 'M7 17L17 7M5 15l4 4M15 5l4 4',
  Cardiology: 'M12 20L4 12a4.5 4.5 0 0 1 8-5 4.5 4.5 0 0 1 8 5z',
  ENT: 'M7 9a5 5 0 0 1 10 0c0 4-4 4-4 8a3 3 0 0 1-6 0',
  Gynecology: 'M12 3a5 5 0 1 0 0 10 5 5 0 0 0 0-10zM12 13v8M9 18h6'
}

const AVATAR_GRADIENTS = [
  'from-[#5f6fff] to-[#3b47cc]',
  'from-[#6366f1] to-[#0ea5e9]',
  'from-[#4f46e5] to-[#7c3aed]',
  'from-[#0d9488] to-[#0284c7]',
  'from-[#7c3aed] to-[#ec4899]',
  'from-[#2563eb] to-[#06b6d4]'
]

const hashIndex = (str = '') => {
  let h = 0
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) | 0
  return Math.abs(h) % AVATAR_GRADIENTS.length
}

const initialsOf = (name = '') =>
  name.replace(/^Dr\.\s*/i, '').trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase() || 'DR'

function Icon({ path, className = 'h-4 w-4' }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={path} />
    </svg>
  )
}

export function Avatar({ name, photoUrl, small, variant }) {
  const [broken, setBroken] = useState(false)
  const gradient = AVATAR_GRADIENTS[hashIndex(name)]
  const initials = initialsOf(name)

  if (variant === 'portrait') {
    if (photoUrl && !broken) {
      return (
        <img
          src={photoUrl}
          alt={name}
          onError={() => setBroken(true)}
          className="h-full w-full object-cover object-top transition-transform duration-500 ease-out group-hover:scale-105"
        />
      )
    }
    return (
      <div className="relative flex h-full w-full items-center justify-center overflow-hidden bg-gradient-to-br from-[#eaefff] via-[#f1f4ff] to-[#dde6ff]">
        <div className="absolute -right-8 -top-8 h-28 w-28 rounded-full bg-white/50 transition-transform duration-500 group-hover:scale-125" />
        <div className="absolute -bottom-10 -left-8 h-32 w-32 rounded-full bg-brand/10 transition-transform duration-500 group-hover:scale-125" />
        <span
          aria-hidden="true"
          className={`relative flex h-24 w-24 items-center justify-center rounded-full bg-gradient-to-br ${gradient} text-3xl font-bold tracking-tight text-white shadow-[0_14px_28px_-10px_rgba(79,70,229,0.55)] ring-4 ring-white/90 transition-transform duration-300 ease-out group-hover:scale-110`}
        >
          {initials}
        </span>
      </div>
    )
  }

  const size = small ? 'h-9 w-9 text-xs' : 'h-24 w-24 text-2xl'
  if (photoUrl && !broken) {
    return <img src={photoUrl} alt={name} onError={() => setBroken(true)} className={`${size} shrink-0 rounded-full object-cover object-top ring-2 ring-brand-soft`} />
  }
  return (
    <span aria-hidden="true" className={`${size} inline-flex shrink-0 items-center justify-center rounded-full bg-gradient-to-br ${gradient} font-bold text-white shadow-sm ring-2 ring-white`}>
      {initials}
    </span>
  )
}

function useGet(api, path) {
  const [state, setState] = useState({})
  useEffect(() => {
    let active = true
    setState({})
    api(path)
      .then((data) => active && setState({ data }))
      .catch((e) => active && setState({ error: e.message }))
    return () => { active = false }
  }, [api, path])
  return state
}

export function Directory({ api, onOpen, onSignIn }) {
  const { data, error } = useGet(api, '/public/clinics')
  const [specialtyFilter, setSpecialtyFilter] = useState('All')

  const clinics = useMemo(() => {
    const list = data?.items ?? []
    if (specialtyFilter === 'All') return list
    return list.filter((c) => c.specialties?.includes(specialtyFilter))
  }, [data, specialtyFilter])

  return (
    <div className="animate-fade-up space-y-12 pb-8">
      {/* Hero Banner */}
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#5f6fff] via-[#5363f5] to-[#3f4cd8] px-6 py-10 text-white shadow-[0_24px_60px_-24px_rgba(95,111,255,0.6)] md:px-12 md:py-14">
        <div className="pointer-events-none absolute -right-24 -top-24 h-80 w-80 rounded-full bg-white/10 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-28 left-1/3 h-72 w-72 rounded-full bg-sky-300/20 blur-3xl" />
        <div className="relative grid items-center gap-10 lg:grid-cols-[1.2fr_0.8fr]">
          <div>
            <span className="inline-flex items-center gap-2 rounded-full border border-white/25 bg-white/15 px-3.5 py-1 text-xs font-medium text-white backdrop-blur-sm">
              <span className="h-2 w-2 rounded-full bg-emerald-300 dot-live" />
              Multi-hospital OPD booking · Live queue ETA
            </span>
            <h1 className="mt-5 text-3xl font-bold leading-tight tracking-tight md:text-5xl md:leading-[1.1]">
              Book Trusted OPD Visits With Live Queue Tracking
            </h1>
            <p className="mt-4 max-w-xl text-base text-indigo-100 md:text-lg">
              Choose your hospital, compare specialists by department, lock your exact IST time slot, and follow your token live from your phone.
            </p>
            <div className="mt-7 flex flex-wrap items-center gap-3">
              <a
                href="#hospitals"
                className="inline-flex items-center gap-2 rounded-full bg-white px-6 py-3 text-sm font-semibold text-brand-dark shadow-lg transition-all duration-200 hover:-translate-y-0.5 hover:bg-indigo-50"
              >
                Explore hospitals
                <Icon path="M5 12h14M13 5l7 7-7 7" className="h-4 w-4" />
              </a>
              <button
                onClick={onSignIn}
                className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-white/35 bg-white/10 px-6 py-3 text-sm font-semibold text-white backdrop-blur-sm transition-all duration-200 hover:-translate-y-0.5 hover:bg-white/20"
              >
                Sign in / Demo access
              </button>
            </div>
            <div className="mt-8 flex flex-wrap gap-6 border-t border-white/15 pt-6 text-sm text-indigo-100">
              <div>
                <p className="text-xl font-bold text-white tabular-nums">{data?.items.length ?? '3'}</p>
                <p className="text-xs text-indigo-100/90">Partner hospitals</p>
              </div>
              <div>
                <p className="text-xl font-bold text-white tabular-nums">
                  {data ? data.items.reduce((sum, c) => sum + c.doctorCount, 0) : '20'}
                </p>
                <p className="text-xs text-indigo-100/90">Specialist doctors</p>
              </div>
              <div>
                <p className="text-xl font-bold text-white">IST Locked</p>
                <p className="text-xs text-indigo-100/90">Zero double-bookings</p>
              </div>
            </div>
          </div>

          {/* Floating SaaS Preview Card */}
          <div className="hidden lg:block">
            <div className="relative mx-auto max-w-sm">
              <div className="rounded-2xl border border-white/20 bg-white p-5 text-slate-900 shadow-2xl transition-transform duration-500 hover:-translate-y-1">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <div className="flex items-center gap-2.5">
                    <span className="h-2.5 w-2.5 rounded-full bg-emerald-500 dot-live" />
                    <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Live waiting room</span>
                  </div>
                  <span className="badge brand">SSE real-time</span>
                </div>
                <div className="mt-4 flex items-center gap-3.5">
                  <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#5f6fff] to-[#4338ca] text-sm font-bold text-white shadow-md">
                    AS
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold text-slate-900">Dr. Ananya Sharma</p>
                    <p className="text-xs text-slate-500">General Medicine · OPD-101</p>
                  </div>
                  <span className="text-sm font-bold text-brand-dark">₹500</span>
                </div>
                <div className="mt-4 grid grid-cols-2 gap-2.5">
                  <div className="rounded-xl bg-brand-tint p-3">
                    <p className="text-[11px] font-medium text-slate-500">Now serving</p>
                    <p className="text-xl font-bold text-brand-dark tabular-nums">Token #04</p>
                  </div>
                  <div className="rounded-xl bg-emerald-50 p-3">
                    <p className="text-[11px] font-medium text-emerald-700">Your slot</p>
                    <p className="text-xl font-bold text-emerald-800 tabular-nums">10:20 AM</p>
                  </div>
                </div>
                <div className="mt-4 flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50 px-3 py-2 text-xs">
                  <span className="font-medium text-slate-600">Idempotent booking + hold cap</span>
                  <span className="font-semibold text-emerald-700">Active ✓</span>
                </div>
              </div>
              <div className="absolute -bottom-5 -left-6 flex items-center gap-2 rounded-2xl border border-white/60 bg-white/95 px-3.5 py-2.5 text-xs font-semibold text-slate-800 shadow-xl backdrop-blur-sm">
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">✓</span>
                Tenant-isolated clinics
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Browse by Specialty */}
      <section className="text-center">
        <h2 className="text-2xl font-bold tracking-tight text-slate-900 md:text-3xl">Find by Speciality</h2>
        <p className="mx-auto mt-2 max-w-md text-sm text-slate-500">
          Pick a department to highlight partner hospitals offering specialist consultations.
        </p>
        <div className="no-scrollbar mt-7 flex items-start justify-start gap-4 overflow-x-auto pb-2 sm:justify-center sm:gap-5">
          {Object.keys(ICONS).map((s) => {
            const active = specialtyFilter === s
            return (
              <button
                key={s}
                onClick={() => setSpecialtyFilter(s)}
                aria-pressed={active}
                className="group flex shrink-0 cursor-pointer flex-col items-center gap-2 focus:outline-none"
              >
                <span
                  className={`flex h-16 w-16 items-center justify-center rounded-full transition-all duration-300 group-hover:-translate-y-2 md:h-[72px] md:w-[72px] ${
                    active
                      ? 'bg-brand text-white shadow-[0_12px_24px_-8px_rgba(95,111,255,0.7)] ring-4 ring-brand/20'
                      : 'bg-brand-soft text-brand-dark shadow-sm group-hover:bg-white group-hover:shadow-[0_12px_22px_-10px_rgba(95,111,255,0.4)] group-hover:ring-2 group-hover:ring-brand/30'
                  }`}
                >
                  <Icon path={ICONS[s]} className="h-6 w-6 md:h-7 md:w-7" />
                </span>
                <span className={`max-w-[82px] text-center text-xs font-medium leading-tight transition-colors ${active ? 'font-semibold text-brand-dark' : 'text-slate-600 group-hover:text-brand-dark'}`}>
                  {s}
                </span>
              </button>
            )
          })}
        </div>
      </section>

      {/* Partner Hospitals Grid */}
      <section id="hospitals" className="scroll-mt-24">
        <div className="mb-5 flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="text-2xl font-bold tracking-tight text-slate-900 md:text-3xl">Partner Hospitals</h2>
            <p className="mt-1 text-sm text-slate-500">
              {specialtyFilter === 'All'
                ? 'Select a hospital to browse its doctors, fees, and open OPD slots.'
                : `Showing hospitals with ${specialtyFilter} specialists.`}
            </p>
          </div>
          {specialtyFilter !== 'All' && (
            <button className="btn btn-sm" onClick={() => setSpecialtyFilter('All')}>Clear filter ×</button>
          )}
        </div>

        {error && <p role="alert" className="error">{error}</p>}
        {!data && !error && (
          <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="card h-64 animate-pulse bg-slate-100/80" />
            ))}
          </div>
        )}
        {data && clinics.length === 0 && (
          <div className="card text-center">
            <p className="font-medium text-slate-700">No hospitals match "{specialtyFilter}" right now.</p>
            <button className="btn mt-3" onClick={() => setSpecialtyFilter('All')}>Show all hospitals</button>
          </div>
        )}

        <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
          {clinics.map((c) => (
            <article
              key={c.slug}
              onClick={() => onOpen(c.slug, specialtyFilter)}
              className="clinic-card group cursor-pointer"
            >
              <div
                className="absolute inset-x-0 top-0 h-1.5"
                style={{ background: c.accentColor || '#5f6fff' }}
              />
              <div className="mb-4 flex-1 pt-1">
                <div className="flex items-start justify-between gap-3">
                  <span
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-white shadow-sm transition-transform duration-300 group-hover:scale-105"
                    style={{ background: c.accentColor || '#5f6fff' }}
                  >
                    <Icon path="M12 5v14M5 12h14" className="h-5 w-5" />
                  </span>
                  <span className="badge good">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 dot-live" />
                    {c.doctorCount} doctors
                  </span>
                </div>
                <h3 className="mt-4 text-xl font-bold tracking-tight text-slate-900 transition-colors group-hover:text-brand-dark">
                  {c.name}
                </h3>
                <p className="mt-1 flex items-center gap-1.5 text-xs font-medium text-slate-500">
                  <Icon path="M12 21s-6-5.3-6-10a6 6 0 1 1 12 0c0 4.7-6 10-6 10z M12 11a2 2 0 1 0 0-.01" className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                  {[c.address, c.city].filter(Boolean).join(', ')}
                </p>
                <p className="mt-0.5 text-xs text-slate-400">{c.hoursLabel}</p>
                <p className="mt-3 text-sm leading-relaxed text-slate-600">{c.tagline}</p>

                <div className="mt-4 flex flex-wrap gap-1.5">
                  {c.specialties.slice(0, 4).map((s) => (
                    <span key={s} className={`badge ${specialtyFilter === s ? 'brand' : ''}`}>{s}</span>
                  ))}
                  {c.specialties.length > 4 && <span className="badge">+{c.specialties.length - 4} more</span>}
                </div>
              </div>

              <div className="mt-auto flex items-center justify-between border-t border-slate-100 pt-4 text-sm">
                <div>
                  <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">Consultation</p>
                  <p className="font-semibold text-slate-900 tabular-nums">
                    {c.feeMinPaise !== null ? `${rupees(c.feeMinPaise)} – ${rupees(c.feeMaxPaise)}` : 'Varies'}
                  </p>
                </div>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-brand-tint px-4 py-2 text-xs font-semibold text-brand-dark transition-all duration-200 group-hover:bg-brand group-hover:text-white group-hover:shadow-md">
                  View doctors
                  <Icon path="M5 12h14M13 5l7 7-7 7" className="h-3.5 w-3.5 transition-transform duration-200 group-hover:translate-x-0.5" />
                </span>
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* How It Works */}
      <section className="rounded-3xl border border-brand-border/80 bg-gradient-to-br from-brand-tint via-white to-slate-50 p-6 md:p-10">
        <div className="text-center">
          <h2 className="text-2xl font-bold tracking-tight text-slate-900">Built for fast, conflict-free clinic visits</h2>
          <p className="mt-1.5 text-sm text-slate-500">Three simple steps from discovery to consultation room.</p>
        </div>
        <div className="mt-7 grid gap-4 md:grid-cols-3">
          {[
            ['01', 'Pick a hospital & doctor', 'Browse verified specialists by department, experience, room number, and transparent ₹ fee.'],
            ['02', 'Hold your IST slot', 'Atomic MongoDB slot locking prevents double-bookings while enforcing active-hold caps.'],
            ['03', 'Follow your live token', 'Check in at the desk and watch your token, people ahead, and ETA update live via SSE.']
          ].map(([step, title, desc]) => (
            <div key={step} className="rounded-2xl border border-slate-200/70 bg-white p-5 shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-brand-border">
              <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-brand-soft text-xs font-bold text-brand-dark">
                {step}
              </span>
              <h3 className="mt-3.5 font-semibold text-slate-900">{title}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-500">{desc}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}

export function Clinic({ api, slug, signedIn, initialDoctor, initialSpecialty = 'All', onBook, onBooked }) {
  const { data, error } = useGet(api, `/public/clinics/${slug}/doctors`)
  const [filter, setFilter] = useState(initialSpecialty || 'All')
  const [query, setQuery] = useState('')
  const [picked, setPicked] = useState(initialDoctor)

  const filteredDoctors = useMemo(() => {
    const items = data?.items ?? []
    const q = query.trim().toLowerCase()
    return items.filter((d) => {
      const okSpecialty = filter === 'All' || d.specialty === filter
      const okSearch = !q || d.name.toLowerCase().includes(q) || d.specialty?.toLowerCase().includes(q) || d.qualification?.toLowerCase().includes(q)
      return okSpecialty && okSearch
    })
  }, [data, filter, query])

  if (error) return <p role="alert" className="error">{error}</p>
  if (!data) {
    return (
      <div className="space-y-4">
        <div className="card h-24 animate-pulse bg-slate-100/80" />
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {[1, 2, 3, 4].map((i) => <div key={i} className="h-80 animate-pulse rounded-2xl bg-slate-100/80" />)}
        </div>
      </div>
    )
  }

  const doctor = data.items.find((d) => d._id === picked)
  if (doctor) {
    return (
      <div className="animate-fade-up">
        <button className="btn mb-4" onClick={() => setPicked()}>
          <Icon path="M19 12H5M11 19l-7-7 7-7" className="h-4 w-4" />
          Back to {data.clinic.name} doctors
        </button>
        <Booking api={api} doctor={doctor} clinic={data.clinic} signedIn={signedIn} onBook={onBook} onBooked={onBooked} />
      </div>
    )
  }

  return (
    <div className="animate-fade-up space-y-5">
      {/* Clinic Showcase Header */}
      <div className="relative overflow-hidden rounded-3xl border border-brand-border/80 bg-gradient-to-r from-brand-soft via-[#f4f6ff] to-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <span className="badge brand mb-2">Verified Hospital</span>
            <h2 className="text-2xl font-bold tracking-tight text-slate-900 md:text-3xl">{data.clinic.name}</h2>
            <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-600">
              <span>{data.clinic.city}</span>
              <span className="text-slate-300">·</span>
              <span>{data.clinic.hoursLabel}</span>
              <span className="text-slate-300">·</span>
              <span>{data.items.length} specialists</span>
            </p>
          </div>
          <div className="relative w-full sm:w-64">
            <Icon path="M21 21l-4.3-4.3M11 18a7 7 0 1 1 0-14 7 7 0 0 1 0 14z" className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search doctor or degree…"
              aria-label="Search doctors"
              className="w-full rounded-full pl-9"
            />
          </div>
        </div>
      </div>

      {/* Specialty Pills */}
      <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
        {Object.keys(ICONS).map((s) => {
          const count = s === 'All' ? data.items.length : data.items.filter((d) => d.specialty === s).length
          if (s !== 'All' && count === 0) return null
          return (
            <button
              key={s}
              aria-pressed={filter === s}
              className={`pill ${filter === s ? 'on' : ''}`}
              onClick={() => setFilter(s)}
            >
              <Icon path={ICONS[s]} className="h-4 w-4" />
              <span>{s}</span>
              <span className={`ml-0.5 rounded-full px-1.5 py-0.5 text-[11px] font-semibold leading-none ${filter === s ? 'bg-white/25 text-white' : 'bg-slate-100 text-slate-500'}`}>
                {count}
              </span>
            </button>
          )
        })}
      </div>

      {/* Prescripto-style Doctor Card Grid */}
      {filteredDoctors.length === 0 ? (
        <div className="card text-center">
          <p className="font-medium text-slate-700">No doctors match your search.</p>
          <button className="btn mt-3" onClick={() => { setFilter('All'); setQuery('') }}>Reset filters</button>
        </div>
      ) : (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {filteredDoctors.map((d) => (
            <button
              key={d._id}
              className="doctor-card group"
              onClick={() => setPicked(d._id)}
            >
              {/* Soft lavender portrait container with hover zoom */}
              <div className="relative h-52 w-full overflow-hidden">
                <Avatar name={d.name} photoUrl={d.photoUrl} variant="portrait" />
                <span className={`absolute left-3 top-3 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold shadow-sm backdrop-blur-sm ${d.available ? 'bg-white/95 text-emerald-700' : 'bg-white/90 text-amber-800'}`}>
                  <span className={`h-2 w-2 rounded-full ${d.available ? 'bg-emerald-500 dot-live' : 'bg-amber-500'}`} />
                  {d.available ? 'Available' : 'Unavailable'}
                </span>
                {d.room && (
                  <span className="absolute right-3 top-3 rounded-full bg-white/90 px-2.5 py-1 text-[11px] font-medium text-slate-600 shadow-sm backdrop-blur-sm">
                    {d.room}
                  </span>
                )}
              </div>

              {/* Card Body */}
              <div className="flex flex-1 flex-col p-4">
                <div className="mb-4 flex-1">
                  <span className="badge brand self-start">{d.specialty}</span>
                  <h3 className="mt-2.5 text-lg font-bold tracking-tight text-slate-900 transition-colors group-hover:text-brand-dark">
                    {d.name}
                  </h3>
                  <p className="mt-0.5 text-xs font-medium text-slate-500">
                    {[d.qualification, d.experienceYears && `${d.experienceYears} yrs exp`].filter(Boolean).join(' · ')}
                  </p>
                  {d.bio && <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-slate-500">{d.bio}</p>}
                </div>

                <div className="mt-auto flex items-center justify-between border-t border-slate-100 pt-3.5">
                  <div>
                    <p className="text-[10px] font-medium uppercase tracking-wide text-slate-400">Fee</p>
                    <p className="text-base font-bold text-slate-900 tabular-nums">{rupees(d.consultationFeePaise)}</p>
                  </div>
                  <span className="inline-flex items-center gap-1 rounded-full bg-brand-tint px-3 py-1.5 text-xs font-semibold text-brand-dark transition-all duration-200 group-hover:bg-brand group-hover:text-white">
                    Book visit
                    <Icon path="M5 12h14M13 5l7 7-7 7" className="h-3.5 w-3.5 transition-transform duration-200 group-hover:translate-x-0.5" />
                  </span>
                </div>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function Booking({ api, doctor, clinic, signedIn, onBook, onBooked }) {
  const [date, setDate] = useState(todayIst)
  const [typed, setTyped] = useState('')
  const [slots, setSlots] = useState()
  const [selectedSlot, setSelectedSlot] = useState('')
  const [refreshKey, setRefreshKey] = useState(0)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  // Wait for a full, valid date before fetching slots (prevents partial-year fetches while typing)
  useEffect(() => {
    if (!complete(typed)) return
    const timer = setTimeout(() => setDate(typed), 400)
    return () => clearTimeout(timer)
  }, [typed])

  useEffect(() => {
    let live = true
    setSlots()
    setSelectedSlot('')
    setError('')
    if (signedIn && doctor.available) {
      api(`/doctors/${doctor._id}/slots?date=${date}`)
        .then((d) => live && setSlots(d.slots))
        .catch((e) => live && setError(e.message))
    }
    return () => { live = false }
  }, [api, signedIn, doctor, date, refreshKey])

  const hour = (s) => Number(new Intl.DateTimeFormat('en-GB', { timeZone: IST, hour: '2-digit', hourCycle: 'h23' }).format(new Date(s)))
  const fmtSlotTime = (s) => new Date(s).toLocaleTimeString('en-IN', { timeZone: IST, timeStyle: 'short' })
  const fmtSlotFull = (s) =>
    new Date(s).toLocaleString('en-IN', { timeZone: IST, weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })

  const hold = async (slotStart) => {
    setBusy(true)
    setError('')
    try {
      await api('/appointments', 'POST', { doctorId: doctor._id, slotStart, requestId: crypto.randomUUID() })
      onBooked()
    } catch (e) {
      setError(e.message)
      setBusy(false)
      setSelectedSlot('')
      setRefreshKey((k) => k + 1)
    }
  }

  const days = Array.from({ length: 7 }, (_, i) => addDays(todayIst(), i))

  return (
    <div className="space-y-6">
      {/* Prescripto-style Doctor Profile Split */}
      <div className="grid gap-5 md:grid-cols-[260px_1fr]">
        <div className="group h-64 overflow-hidden rounded-3xl border border-brand-border/80 shadow-sm md:h-auto md:min-h-[260px]">
          <Avatar name={doctor.name} photoUrl={doctor.photoUrl} variant="portrait" />
        </div>
        <div className="card flex flex-col justify-between p-6">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className={`badge ${doctor.available ? 'good' : 'warn'}`}>
                <span className={`h-2 w-2 rounded-full ${doctor.available ? 'bg-emerald-500 dot-live' : 'bg-amber-500'}`} />
                {doctor.available ? 'Available for booking' : 'Currently unavailable'}
              </span>
              <span className="badge brand">{doctor.specialty}</span>
              {doctor.experienceYears && <span className="badge">{doctor.experienceYears} years experience</span>}
            </div>
            <h2 className="mt-3 text-2xl font-bold tracking-tight text-slate-900 md:text-3xl">{doctor.name}</h2>
            <p className="mt-1 text-sm font-medium text-slate-500">
              {doctor.qualification} · {clinic.name}, {clinic.city}
            </p>
            <p className="mt-4 text-sm leading-relaxed text-slate-600">{doctor.bio}</p>
          </div>

          <div className="mt-6 grid grid-cols-2 gap-3 border-t border-slate-100 pt-5 sm:grid-cols-3">
            <div className="rounded-xl bg-brand-tint px-3.5 py-2.5">
              <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">Consultation fee</p>
              <p className="text-lg font-bold text-brand-dark tabular-nums">{rupees(doctor.consultationFeePaise)}</p>
            </div>
            <div className="rounded-xl bg-slate-50 px-3.5 py-2.5">
              <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">Room</p>
              <p className="text-lg font-bold text-slate-800">{doctor.room || 'OPD'}</p>
            </div>
            <div className="col-span-2 rounded-xl bg-slate-50 px-3.5 py-2.5 sm:col-span-1">
              <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">Duration</p>
              <p className="text-lg font-bold text-slate-800">{doctor.slotMinutes || 15} min slot</p>
            </div>
          </div>
        </div>
      </div>

      {/* Slot Picker Card */}
      <div className="card p-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h3 className="text-lg font-bold text-slate-900">Choose your visit date & time</h3>
            <p className="text-xs text-slate-500">All timings are in IST ({clinic.hoursLabel})</p>
          </div>
          <label className="flex items-center gap-2 text-xs font-medium text-slate-500">
            Another date
            <input
              type="date"
              aria-label="Other date"
              min={todayIst()}
              max="2100-12-31"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              className="py-1.5"
            />
          </label>
        </div>

        {/* Prescripto tall rounded 7-day pills */}
        <div className="no-scrollbar my-5 flex gap-2.5 overflow-x-auto pb-1">
          {days.map((d) => {
            const dt = new Date(d)
            const wk = dt.toLocaleDateString('en-IN', { timeZone: 'UTC', weekday: 'short' }).toUpperCase()
            const dayNum = dt.toLocaleDateString('en-IN', { timeZone: 'UTC', day: '2-digit' })
            const mon = dt.toLocaleDateString('en-IN', { timeZone: 'UTC', month: 'short' })
            const active = d === date
            return (
              <button
                key={d}
                onClick={() => { setDate(d); setTyped('') }}
                className={`flex min-w-[72px] shrink-0 cursor-pointer flex-col items-center rounded-2xl border px-3 py-3 text-center transition-all duration-200 hover:-translate-y-0.5 ${
                  active
                    ? 'border-brand bg-brand text-white shadow-[0_10px_22px_-8px_rgba(95,111,255,0.75)]'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-brand/40 hover:bg-brand-tint hover:text-brand-dark'
                }`}
              >
                <span className={`text-[10px] font-semibold tracking-wider ${active ? 'text-indigo-100' : 'text-slate-400'}`}>{wk}</span>
                <span className="mt-0.5 text-xl font-bold tabular-nums">{dayNum}</span>
                <span className={`text-[11px] font-medium ${active ? 'text-indigo-100' : 'text-slate-500'}`}>{mon}</span>
              </button>
            )
          })}
        </div>

        {error && <p role="alert" className="error">{error}</p>}

        {!doctor.available && (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
            This doctor is not accepting bookings right now. Please check back later or pick another specialist.
          </div>
        )}

        {doctor.available && !signedIn && (
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-brand-border bg-brand-tint p-5">
            <div>
              <p className="font-semibold text-slate-900">Sign in to view live free slots & hold your visit</p>
              <p className="mt-0.5 text-xs text-slate-600">
                Accounts stay isolated to {clinic.name} — quick demo buttons are included inside sign-in.
              </p>
            </div>
            <button className="btn btn-primary px-6 py-2.5" onClick={() => onBook(doctor._id)}>
              Sign in to book slot
              <Icon path="M5 12h14M13 5l7 7-7 7" className="h-4 w-4" />
            </button>
          </div>
        )}

        {signedIn && doctor.available && !slots && !error && (
          <div className="flex flex-wrap gap-2.5">
            {[1, 2, 3, 4, 5, 6].map((i) => <span key={i} className="h-10 w-24 animate-pulse rounded-full bg-slate-100" />)}
          </div>
        )}

        {slots?.length === 0 && (
          <p className="rounded-xl bg-slate-50 p-4 text-center text-sm text-slate-500">
            No free slots available on this date. Try picking another day above.
          </p>
        )}

        <div className="space-y-4">
          {[['Morning', 0, 12], ['Afternoon', 12, 17], ['Evening', 17, 24]].map(([label, from, to]) => {
            const group = slots?.filter((s) => hour(s) >= from && hour(s) < to)
            return group?.length > 0 && (
              <div key={label}>
                <p className="mb-2.5 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  <span className="h-1.5 w-1.5 rounded-full bg-brand" />
                  {label}
                  <span className="font-normal text-slate-400">({group.length} slots)</span>
                </p>
                <div className="flex flex-wrap gap-2">
                  {group.map((s) => {
                    const selected = selectedSlot === s
                    return (
                      <button
                        key={s}
                        disabled={busy}
                        aria-pressed={selected}
                        className={`pill ${selected ? 'on' : ''} py-2 text-xs font-semibold tabular-nums`}
                        onClick={() => setSelectedSlot((cur) => (cur === s ? '' : s))}
                      >
                        {fmtSlotTime(s)}
                      </button>
                    )
                  })}
                </div>
              </div>
            )
          })}
        </div>

        {/* Two-step slot confirmation bar */}
        {selectedSlot && (
          <div className="animate-fade-up mt-5 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-brand-border bg-brand-tint p-4">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-brand-dark">Selected slot</p>
              <p className="mt-0.5 text-sm font-bold text-slate-900 tabular-nums">
                {fmtSlotFull(selectedSlot)} IST · {rupees(doctor.consultationFeePaise)} · {doctor.room || 'OPD'}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button type="button" className="btn btn-sm" disabled={busy} onClick={() => setSelectedSlot('')}>
                Clear
              </button>
              <button type="button" className="btn btn-primary px-5 py-2" disabled={busy} onClick={() => hold(selectedSlot)}>
                {busy ? 'Holding slot…' : 'Confirm hold'}
                {!busy && <Icon path="M5 12h14M13 5l7 7-7 7" className="h-4 w-4" />}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

export function AuthModal({ slug, demo, onSignIn, onClose }) {
  const [signup, setSignup] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const send = async (path, body) => {
    setBusy(true)
    setError('')
    try {
      await onSignIn(path, body)
    } catch (e) {
      setError(e.message)
      setBusy(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-950/45 p-4 backdrop-blur-sm md:items-center"
      role="dialog"
      aria-modal="true"
      onClick={(e) => { if (e.target === e.currentTarget) onClose() }}
    >
      <div className="animate-modal-in relative my-8 w-full max-w-md rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl">
        <button
          onClick={onClose}
          aria-label="Close modal"
          className="absolute right-4 top-4 flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
        >
          ×
        </button>

        <div className="mb-5">
          <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-brand text-lg font-bold text-white shadow-md shadow-brand/30">+</span>
          <h2 className="mt-3 text-2xl font-bold text-slate-900">{signup ? 'Create patient account' : 'Welcome back'}</h2>
          <p className="mt-0.5 text-sm text-slate-500">
            {signup ? 'Register under your hospital clinic code to hold OPD slots.' : 'Sign in to manage bookings, live queues, or clinic analytics.'}
          </p>
        </div>

        {/* Segmented tab switch */}
        <div className="mb-4 grid grid-cols-2 rounded-full bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => { setSignup(false); setError('') }}
            className={`cursor-pointer rounded-full py-2 text-xs font-semibold transition ${!signup ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}
          >
            Sign in
          </button>
          <button
            type="button"
            onClick={() => { setSignup(true); setError('') }}
            className={`cursor-pointer rounded-full py-2 text-xs font-semibold transition ${signup ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}
          >
            Patient sign up
          </button>
        </div>

        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            send(signup ? '/auth/register' : '/auth/login', Object.fromEntries(new FormData(e.target)))
          }}
        >
          {signup && (
            <>
              <input name="name" required placeholder="Full name" aria-label="Your name" />
              <input name="clinicSlug" required defaultValue={slug} placeholder="Clinic code (e.g. sunrise)" aria-label="Clinic code" />
            </>
          )}
          <input name="email" type="email" required placeholder="Email address" aria-label="Email" />
          <input name="password" type="password" required minLength={signup ? 8 : undefined} placeholder={signup ? 'Password (8+ characters)' : 'Password'} aria-label="Password" />
          <button className="btn btn-primary mt-1 w-full py-2.5 text-sm font-semibold" disabled={busy}>
            {busy ? 'Please wait…' : signup ? 'Create account' : 'Sign in'}
          </button>
        </form>

        {error && <p role="alert" className="error mt-3 mb-0">{error}</p>}

        {demo && (
          <div className="mt-5 border-t border-slate-100 pt-4">
            <p className="mb-2.5 text-center text-xs font-semibold uppercase tracking-wide text-slate-400">
              Quick demo login · Sunrise Clinic
            </p>
            <div className="grid grid-cols-2 gap-2">
              {[['clinic_owner', 'Owner'], ['receptionist', 'Receptionist'], ['doctor', 'Doctor'], ['patient', 'Patient']].map(([role, label]) => (
                <button
                  key={role}
                  type="button"
                  disabled={busy}
                  className="btn btn-sm justify-center font-semibold"
                  onClick={() => send('/auth/demo', { role })}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}