import { useCallback, useEffect, useRef, useState } from 'react'

const time = (d) => new Date(d).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', timeStyle: 'short' })
const rupees = (p) => `₹${(p / 100).toLocaleString('en-IN')}`

export default function Queue({ api, role }) {
  const [queue, setQueue] = useState()
  const [stats, setStats] = useState()
  const [error, setError] = useState('')
  const latest = useRef(0)
  const delayId = useRef({})
  const load = useCallback(async () => {
    const mine = ++latest.current
    try {
      const data = await api('/queue')
      if (mine === latest.current) setQueue(data)
      if (role === 'clinic_owner') setStats(await api('/analytics'))
    } catch (e) { setError(e.message) }
  }, [api, role])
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
    <section className="mt-8">
      <h2 className="text-lg font-semibold">Live queue</h2>
      {error && <p role="alert" className="text-red-700">{error}</p>}
      {stats && <p>Collected {rupees(stats.collectedPaise)}, due at desk {rupees(stats.dueDeskPaise)}, refunded {rupees(stats.refundedPaise)}, no-shows {stats.noShow.missed}/{stats.noShow.eligible}</p>}
      {queue?.doctors.length === 0 && <p>You are not in a queue today.</p>}
      {queue?.doctors.map((d) => (
        <div key={d.doctorId} className="mt-3 rounded border p-3">
          <p className="font-medium">{d.doctorName}: now serving {d.currentToken ?? 'no one'}{d.delayMinutes > 0 && `, running ${d.delayMinutes} min late`}</p>
          {role !== 'patient' && <div className="my-2 flex gap-2"><button onClick={() => act(`/queue/${d.doctorId}/call-next`)}>Call next</button><button onClick={() => delay(d.doctorId)}>+15 min delay</button></div>}
          {d.mine?.map((m, i) => <p key={i}>{m.tokenNumber ? `Token ${m.tokenNumber}, ${m.peopleAhead ?? 0} ahead` : 'Not checked in'}{m.etaAt && `, expected ${time(m.etaAt)}`}</p>)}
          {d.rows?.map((r) => (
            <div key={r.id} className="flex items-center justify-between py-1">
              <span>{r.tokenNumber ?? '–'} {r.patientName} ({r.visit === 'none' ? 'not arrived' : r.visit.replace('_', ' ')}{r.etaAt && `, ${time(r.etaAt)}`})</span>
              {r.visit === 'none' && role !== 'doctor' && <button onClick={() => act(`/appointments/${r.id}/check-in`)}>Check in</button>}
              {r.visit === 'in_consultation' && <button onClick={() => act(`/appointments/${r.id}/complete`)}>Complete</button>}
            </div>
          ))}
        </div>
      ))}
    </section>
  )
}
