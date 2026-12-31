import { useEffect, useRef, useState } from 'react'

const when = (d) => new Date(d).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })
const todayIst = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })

export default function Appointments({ api, List, role }) {
  const [doctors, setDoctors] = useState([])
  const [doctorId, setDoctorId] = useState('')
  const [date, setDate] = useState('')
  const [slots, setSlots] = useState()
  const [error, setError] = useState('')
  const [version, setVersion] = useState(0)
  const ids = useRef({})
  const [mode, setMode] = useState()
  useEffect(() => { api('/config').then((c) => setMode(c.payments)) }, [api])
  const desk = role === 'clinic_owner' || role === 'receptionist'
  const idFor = (key) => (ids.current[key] ??= crypto.randomUUID())
  useEffect(() => { api('/doctors?limit=50').then((d) => setDoctors(d.items)) }, [api])
  useEffect(() => {
    setSlots()
    if (role !== 'patient' || !doctorId || !date) return
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date)
    const year = match ? Number(match[1]) : 0
    if (year < 2024 || year > 2100) return
    let active = true
    const timer = setTimeout(() => {
      api(`/doctors/${doctorId}/slots?date=${date}`)
        .then((d) => { if (active) setSlots(d.slots) })
        .catch((e) => { if (active) setError(e.message) })
    }, 250)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [api, role, doctorId, date, version])
  const run = async (path, method, body) => {
    setError('')
    try { await api(path, method, body) } catch (e) { setError(e.message); return false } finally { setVersion((v) => v + 1) }
    return true
  }
  const pay = async (id) => {
    setError('')
    try {
      const order = await api(`/appointments/${id}/order`, 'POST')
      if (order.mode === 'mock') await api(`/appointments/${id}/mock-pay`, 'POST')
      else {
        if (!window.Razorpay) await new Promise((resolve, reject) => {
          document.head.append(Object.assign(document.createElement('script'), { src: 'https://checkout.razorpay.com/v1/checkout.js', onload: resolve, onerror: () => reject(new Error('Could not load Razorpay')) }))
        })
        new window.Razorpay({ key: order.keyId, order_id: order.orderId, amount: order.amount, currency: order.currency, name: 'OPDSlot',
          handler: () => { setError('Payment received. Waiting for confirmation.'); setTimeout(() => setVersion((v) => v + 1), 4000) } }).open()
      }
    } catch (e) { setError(e.message) }
    setVersion((v) => v + 1)
  }
  const label = (a) => a.paymentStatus === 'paid' ? 'Paid online'
    : a.status === 'confirmed' && a.paymentStatus === 'unpaid' ? 'Due at desk'
    : a.status === 'held' ? 'Awaiting payment' : a.paymentStatus.replace('_', ' ')
  const walkIn = async (e) => {
    e.preventDefault()
    const form = e.target
    const patientName = form.patientName.value
    const key = `${doctorId}:${patientName}`
    if (await run('/appointments/walk-in', 'POST', { doctorId, patientName, requestId: idFor(key) })) {
      delete ids.current[key]
      form.reset()
    }
  }
  return (
    <>
      {(desk || role === 'patient') && (
        <form className="card mb-3 flex flex-wrap items-center gap-2" onSubmit={desk ? walkIn : (e) => e.preventDefault()}>
          <select
            aria-label="Doctor"
            required
            value={doctorId}
            onChange={(e) => { setDoctorId(e.target.value); setError('') }}
            className="rounded border p-2"
          >
            <option value="">Choose a doctor</option>
            {doctors.map((d) => <option key={d._id} value={d._id}>{d.userId.name}</option>)}
          </select>
          {desk ? (
            <><input name="patientName" required maxLength="80" placeholder="Walk-in name" aria-label="Walk-in name" className="rounded border p-2" /><button>Add walk-in</button></>
          ) : (
            <input
              type="date"
              aria-label="Date"
              min={todayIst()}
              value={date}
              onChange={(e) => { setDate(e.target.value); setError('') }}
              className="rounded border p-2"
            />
          )}
        </form>
      )}
      <div className="mt-2 flex flex-wrap gap-2">
        {slots?.map((s) => <button key={s} onClick={() => run('/appointments', 'POST', { doctorId, slotStart: s, requestId: idFor(doctorId + s) })}>{when(s)}</button>)}
        {slots?.length === 0 && <p>No free slots on this date.</p>}
      </div>
      {error && <p role="alert" className="text-red-700">{error}</p>}
      <List key={version} title="Appointments" path="/appointments" empty="No appointments yet." render={(a) => (
        <>
          <span>{a.patientName}: {a.slotStart ? when(a.slotStart) : `walk-in token ${a.tokenNumber}`}  <span className="badge">{a.status}</span> <span className={`badge ${a.paymentStatus === 'paid' ? 'good' : 'warn'}`}>{label(a)}</span></span>
          <span className="flex gap-2">
            {role === 'patient' && a.status === 'held' && <button onClick={() => pay(a._id)}>{mode === 'mock' ? 'Pay (simulated)' : 'Pay'}</button>}
            {desk && ['refund_pending', 'refund_failed'].includes(a.paymentStatus) && <button onClick={() => run(`/appointments/${a._id}/refund-retry`, 'POST')}>Retry refund</button>}
            {desk && mode === 'mock' && a.paymentStatus === 'refund_pending' && <button onClick={() => run(`/appointments/${a._id}/mock-refund`, 'POST')}>Simulate refund</button>}
            {desk && a.status === 'held' && <button onClick={() => run(`/appointments/${a._id}/confirm`, 'PATCH')}>Confirm (pay at desk)</button>}
            {role !== 'doctor' && ['held', 'confirmed'].includes(a.status) && <button onClick={() => run(`/appointments/${a._id}/cancel`, 'PATCH')}>Cancel</button>}
          </span>
        </>
      )} />
    </>
  )
}