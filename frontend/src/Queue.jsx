import { useCallback, useEffect, useRef, useState } from 'react'

const time = (d) => new Date(d).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', timeStyle: 'short' })

export default function Queue({ api, role }) {
  const [queue, setQueue] = useState()
  const [error, setError] = useState('')
  const latest = useRef(0)
  const delayId = useRef({})
  const load = useCallback(async () => {
    const mine = ++latest.current
    try {
      const data = await api('/queue')
      if (mine === latest.current) setQueue(data)
    } catch (e) { setError(e.message) }
  }, [api])
  useEffect(() => {
    const stream = new EventSource('/api/queue/stream')
    stream.onopen = load
    stream.addEventListener('queue', load)
    load()
    return () => stream.close()
  }, [load])
  const act = async (path, body) => {
    setError('')
    try { await api(path, 'POST', body); return true } catch (e) { setError(e.message); return false } finally { load() }
  }
  const delay = async (id) => {
    if (await act(`/queue/${id}/delay`, { requestId: (delayId.current[id] ??= crypto.randomUUID()) })) delete delayId.current[id]
  }
  return (
    <section>
      <h2>Live queue</h2>
      {error && <p role="alert" className="error">{error}</p>}
      {!queue && !error && <p className="muted">Loading queue…</p>}
      {queue?.doctors.length === 0 && <p className="card muted">You are not in a queue today.</p>}
      {role !== 'patient' && queue && (
        <div className="stats">
          {[['Waiting', 'waiting'], ['In consultation', 'in_consultation'], ['Not arrived', 'none']].map(([label, visit]) => (
            <div key={visit} className="card"><p className="muted">{label}</p><p className="big">{queue.doctors.flatMap((d) => d.rows).filter((r) => r.visit === visit).length}</p></div>
          ))}
        </div>
      )}
      <div className="grid gap-3 lg:grid-cols-2">
      {queue?.doctors.map((d) => (
        <div key={d.doctorId} className="card">
          <p className="font-semibold">{d.doctorName}</p>
          <p className="big text-teal-800">{d.currentToken ? `Token ${d.currentToken}` : 'No one'} <span className="muted text-sm">now serving</span></p>
          {d.delayMinutes > 0 && <span className="badge warn">Running {d.delayMinutes} min late</span>}
          {role !== 'patient' && <div className="my-2 flex gap-2"><button onClick={() => act(`/queue/${d.doctorId}/call-next`)}>Call next</button><button onClick={() => delay(d.doctorId)}>+15 min delay</button></div>}
          {d.mine?.map((m, i) => <p key={i}>{m.tokenNumber ? `Token ${m.tokenNumber}, ${m.peopleAhead ?? 0} ahead` : 'Not checked in'}{m.etaAt && `, expected ${time(m.etaAt)}`}</p>)}
          {d.rows?.map((r) => (
            <div key={r.id} className="row">
              <span>{r.tokenNumber ?? '–'} {r.patientName} ({r.visit === 'none' ? 'not arrived' : r.visit.replace('_', ' ')}{r.etaAt && `, ${time(r.etaAt)}`})</span>
              {r.visit === 'none' && role !== 'doctor' && <button onClick={() => act(`/appointments/${r.id}/check-in`)}>Check in</button>}
              {r.visit === 'in_consultation' && <button onClick={() => act(`/appointments/${r.id}/complete`)}>Complete</button>}
            </div>
          ))}
        </div>
      ))}
      </div>
    </section>
  )
}
