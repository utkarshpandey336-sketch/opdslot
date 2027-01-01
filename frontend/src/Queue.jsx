import { useCallback, useEffect, useRef, useState } from 'react'

const time = (d) => new Date(d).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', timeStyle: 'short' })
const clock = () =>
  new Date().toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })

const visitBadge = (visit) =>
  visit === 'in_consultation' ? 'good'
    : visit === 'waiting' ? 'brand'
      : ''

export default function Queue({ api, role, onNotify }) {
  const [queue, setQueue] = useState()
  const [live, setLive] = useState(false)
  const [updatedAt, setUpdatedAt] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const latest = useRef(0)
  const delayId = useRef({})

  const load = useCallback(async () => {
    const mine = ++latest.current
    try {
      const data = await api('/queue')
      if (mine === latest.current) {
        setQueue(data)
        setUpdatedAt(clock())
      }
    } catch (e) { setError(e.message) }
  }, [api])

  useEffect(() => {
    const stream = new EventSource('/api/queue/stream')
    stream.onopen = () => { setLive(true); load() }
    stream.onerror = () => setLive(false)
    stream.addEventListener('queue', load)
    load()
    return () => stream.close()
  }, [load])

  const act = async (path, body, okMsg) => {
    setError('')
    setBusy(true)
    try {
      await api(path, 'POST', body)
      if (okMsg) onNotify?.(okMsg)
      return true
    } catch (e) {
      setError(e.message)
      return false
    } finally {
      setBusy(false)
      load()
    }
  }

  const delay = async (id) => {
    if (await act(`/queue/${id}/delay`, { requestId: (delayId.current[id] ??= crypto.randomUUID()) }, '+15 min delay added')) {
      delete delayId.current[id]
    }
  }

  return (
    <section className="animate-fade-up space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900">Live Waiting-Room Queue</h2>
          <p className="text-sm text-slate-500">Real-time arrival-token updates synced across reception, doctors, and patients.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {updatedAt && (
            <span className="text-xs font-medium text-slate-400 tabular-nums">Updated {updatedAt}</span>
          )}
          <span className={`badge py-1 px-3 ${live ? 'good' : 'warn'}`}>
            <span className={`h-2 w-2 rounded-full ${live ? 'bg-emerald-500 dot-live' : 'bg-amber-500'}`} />
            {live ? 'Live stream connected' : 'Reconnecting…'}
          </span>
        </div>
      </div>

      {error && <p role="alert" className="error">{error}</p>}
      {!queue && !error && (
        <div className="grid gap-4 lg:grid-cols-2">
          {[1, 2].map((i) => <div key={i} className="card h-56 animate-pulse bg-slate-100/80" />)}
        </div>
      )}
      {queue?.doctors.length === 0 && (
        <div className="card py-10 text-center">
          <p className="font-semibold text-slate-700">No active queue right now</p>
          <p className="mt-1 text-sm text-slate-500">Check in for a confirmed appointment today to see your token and ETA here.</p>
        </div>
      )}

      {role !== 'patient' && queue && queue.doctors.length > 0 && (
        <div className="grid grid-cols-3 gap-3.5">
          {[
            ['Waiting', 'waiting', 'text-brand-dark bg-brand-tint'],
            ['In consultation', 'in_consultation', 'text-emerald-700 bg-emerald-50'],
            ['Not arrived', 'none', 'text-slate-700 bg-slate-100']
          ].map(([label, visit, tone]) => (
            <div key={visit} className="stat-card">
              <p className="text-xs font-medium text-slate-500">{label}</p>
              <div className="mt-2 flex items-baseline justify-between">
                <p className="big">{queue.doctors.flatMap((d) => d.rows).filter((r) => r.visit === visit).length}</p>
                <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${tone}`}>Today</span>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        {queue?.doctors.map((d) => {
          const waitingCount = d.rows ? d.rows.filter((r) => r.visit === 'waiting').length : 0
          const hasActive = Boolean(d.currentToken)
          const callDisabled = busy || waitingCount === 0 || hasActive
          const callTitle = hasActive
            ? 'Complete the current consultation first'
            : waitingCount === 0
              ? 'No waiting patients in queue'
              : 'Call the lowest waiting token'

          return (
            <div key={d.doctorId} className="card flex flex-col gap-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="text-lg font-bold text-slate-900">{d.doctorName}</h3>
                  {d.delayMinutes > 0 && <span className="badge warn mt-1">Running {d.delayMinutes} min late</span>}
                </div>
                {role !== 'patient' && (
                  <div className="flex flex-wrap gap-2">
                    <button
                      className="btn btn-primary btn-sm"
                      disabled={callDisabled}
                      title={callTitle}
                      onClick={() => act(`/queue/${d.doctorId}/call-next`, undefined, `Called next patient for ${d.doctorName}`)}
                    >
                      Call next
                    </button>
                    <button
                      className="btn btn-amber btn-sm"
                      disabled={busy}
                      onClick={() => delay(d.doctorId)}
                    >
                      +15 min delay
                    </button>
                  </div>
                )}
              </div>

              {/* Now Serving Hero Box */}
              <div className="flex items-center justify-between rounded-2xl border border-brand-border bg-gradient-to-r from-brand-tint to-white px-4 py-3.5">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Now serving</p>
                  <p className="text-2xl font-bold text-brand-dark tabular-nums">
                    {d.currentToken ? `Token #${d.currentToken}` : 'Idle'}
                  </p>
                </div>
                <span className={`badge ${d.currentToken ? 'good' : ''}`}>
                  {d.currentToken ? 'In room' : waitingCount > 0 ? `${waitingCount} waiting` : 'Ready'}
                </span>
              </div>

              {/* Patient View Token Card */}
              {d.mine?.map((m, i) => (
                <div key={i} className="rounded-2xl border border-emerald-200/80 bg-emerald-50/70 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">Your queue status</p>
                      <p className="mt-0.5 text-lg font-bold text-emerald-950 tabular-nums">
                        {m.tokenNumber ? `Token #${m.tokenNumber} · ${m.peopleAhead ?? 0} ahead` : 'Not checked in yet'}
                      </p>
                    </div>
                    {m.etaAt && (
                      <div className="rounded-xl bg-white px-3 py-1.5 text-right shadow-sm">
                        <p className="text-[10px] font-medium uppercase text-slate-400">Expected</p>
                        <p className="text-sm font-bold text-slate-900 tabular-nums">{time(m.etaAt)}</p>
                      </div>
                    )}
                  </div>
                </div>
              ))}

              {/* Staff Queue Rows */}
              {d.rows && (
                <div className="divide-y divide-slate-100">
                  {d.rows.length === 0 && <p className="py-3 text-center text-sm text-slate-400">No patients queued for this doctor today.</p>}
                  {d.rows.map((r) => (
                    <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                      <div className="flex items-center gap-3">
                        <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold tabular-nums ${r.tokenNumber ? 'bg-brand-soft text-brand-dark' : 'bg-slate-100 text-slate-400'}`}>
                          {r.tokenNumber ?? '–'}
                        </span>
                        <div>
                          <p className="text-sm font-semibold text-slate-900">{r.patientName}</p>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                            <span className={`badge capitalize ${visitBadge(r.visit)}`}>
                              {r.visit === 'none' ? 'Not arrived' : r.visit.replace('_', ' ')}
                            </span>
                            {r.etaAt && <span className="text-xs text-slate-500 tabular-nums">ETA {time(r.etaAt)}</span>}
                          </div>
                        </div>
                      </div>
                      <div className="flex gap-2">
                        {r.visit === 'none' && role !== 'doctor' && (
                          <button
                            className="btn btn-sm"
                            disabled={busy}
                            onClick={() => act(`/appointments/${r.id}/check-in`, undefined, `Checked in ${r.patientName}`)}
                          >
                            Check in
                          </button>
                        )}
                        {r.visit === 'in_consultation' && (
                          <button
                            className="btn btn-emerald btn-sm"
                            disabled={busy}
                            onClick={() => act(`/appointments/${r.id}/complete`, undefined, `Completed ${r.patientName}`)}
                          >
                            Complete
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </section>
  )
}