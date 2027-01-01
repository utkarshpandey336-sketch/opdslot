import { useEffect, useRef, useState } from 'react'
import { Avatar } from './Directory.jsx'

const when = (d) =>
  new Date(d).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })

const statusTone = (status) =>
  status === 'confirmed' ? 'good'
    : status === 'held' ? 'brand'
      : status === 'cancelled' || status === 'expired' ? 'danger'
        : ''

const payTone = (a) =>
  a.paymentStatus === 'paid' ? 'good'
    : a.paymentStatus === 'refunded' ? ''
      : a.paymentStatus === 'refund_failed' ? 'danger'
        : 'warn'

export default function Appointments({ api, List, role }) {
  const [doctors, setDoctors] = useState([])
  const [doctorId, setDoctorId] = useState('')
  const [error, setError] = useState('')
  const [version, setVersion] = useState(0)
  const ids = useRef({})
  const [mode, setMode] = useState()

  useEffect(() => { api('/config').then((c) => setMode(c.payments)).catch(() => {}) }, [api])
  useEffect(() => { api('/doctors?limit=50').then((d) => setDoctors(d.items)).catch(() => {}) }, [api])

  const desk = role === 'clinic_owner' || role === 'receptionist'
  const idFor = (key) => (ids.current[key] ??= crypto.randomUUID())

  const run = async (path, method, body) => {
    setError('')
    try { await api(path, method, body) }
    catch (e) { setError(e.message); return false }
    finally { setVersion((v) => v + 1) }
    return true
  }

  const pay = async (id) => {
    setError('')
    try {
      const order = await api(`/appointments/${id}/order`, 'POST')
      if (order.mode === 'mock') await api(`/appointments/${id}/mock-pay`, 'POST')
      else {
        if (!window.Razorpay) {
          await new Promise((resolve, reject) => {
            document.head.append(Object.assign(document.createElement('script'), {
              src: 'https://checkout.razorpay.com/v1/checkout.js',
              onload: resolve,
              onerror: () => reject(new Error('Could not load Razorpay'))
            }))
          })
        }
        new window.Razorpay({
          key: order.keyId,
          order_id: order.orderId,
          amount: order.amount,
          currency: order.currency,
          name: 'OPDSlot',
          handler: () => {
            setError('Payment received. Waiting for confirmation.')
            setTimeout(() => setVersion((v) => v + 1), 4000)
          }
        }).open()
      }
    } catch (e) { setError(e.message) }
    setVersion((v) => v + 1)
  }

  const label = (a) =>
    a.paymentStatus === 'paid' ? 'Paid online'
      : a.status === 'confirmed' && a.paymentStatus === 'unpaid' ? 'Due at desk'
        : a.status === 'held' ? 'Awaiting payment'
          : a.paymentStatus.replace('_', ' ')

  const nameOf = (a) => doctors.find((d) => d._id === a.doctorId)?.userId.name ?? 'Doctor'
  const photoOf = (a) => doctors.find((d) => d._id === a.doctorId)?.photoUrl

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
    <div className="animate-fade-up space-y-4">
      {desk && (
        <form className="card flex flex-col gap-3 sm:flex-row sm:items-end" onSubmit={walkIn}>
          <div className="flex-1">
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500">Doctor</label>
            <select aria-label="Doctor" required value={doctorId} onChange={(e) => setDoctorId(e.target.value)} className="w-full">
              <option value="">Choose a doctor</option>
              {doctors.map((d) => <option key={d._id} value={d._id}>{d.userId.name}</option>)}
            </select>
          </div>
          <div className="flex-1">
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500">Walk-in patient</label>
            <input name="patientName" required maxLength="80" placeholder="Patient full name" aria-label="Walk-in name" className="w-full" />
          </div>
          <button className="btn btn-primary py-2.5">Add walk-in</button>
        </form>
      )}

      {error && <p role="alert" className="error">{error}</p>}

      <List
        key={version}
        title={role === 'patient' ? 'My appointments' : 'Appointments'}
        path="/appointments"
        empty="No appointments yet."
        render={(a) => (
          <>
            <div className="flex flex-wrap items-center gap-3">
              <Avatar name={nameOf(a)} photoUrl={photoOf(a)} small />
              <div>
                <p className="text-sm font-semibold text-slate-900">
                  {role === 'patient' ? nameOf(a) : `${a.patientName} · ${nameOf(a)}`}
                </p>
                <p className="text-xs text-slate-500 tabular-nums">
                  {a.slotStart ? when(a.slotStart) : `Walk-in · Token #${a.tokenNumber}`}
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <span className={`badge capitalize ${statusTone(a.status)}`}>{a.status}</span>
                <span className={`badge capitalize ${payTone(a)}`}>{label(a)}</span>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {role === 'patient' && a.status === 'held' && (
                <button className="btn btn-primary btn-sm" onClick={() => pay(a._id)}>
                  {mode === 'mock' ? 'Pay (simulated)' : 'Pay now'}
                </button>
              )}
              {desk && ['refund_pending', 'refund_failed'].includes(a.paymentStatus) && (
                <button className="btn btn-amber btn-sm" onClick={() => run(`/appointments/${a._id}/refund-retry`, 'POST')}>Retry refund</button>
              )}
              {desk && mode === 'mock' && a.paymentStatus === 'refund_pending' && (
                <button className="btn btn-sm" onClick={() => run(`/appointments/${a._id}/mock-refund`, 'POST')}>Simulate refund</button>
              )}
              {desk && a.status === 'held' && (
                <button className="btn btn-emerald btn-sm" onClick={() => run(`/appointments/${a._id}/confirm`, 'PATCH')}>Confirm (due at desk)</button>
              )}
              {role !== 'doctor' && ['held', 'confirmed'].includes(a.status) && (
                <button className="btn btn-danger btn-sm" onClick={() => run(`/appointments/${a._id}/cancel`, 'PATCH')}>Cancel</button>
              )}
            </div>
          </>
        )}
      />
    </div>
  )
}