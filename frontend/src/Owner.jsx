import { useEffect, useState } from 'react'

const rupees = (p) => `₹${(p / 100).toLocaleString('en-IN')}`

export function Overview({ api }) {
  const [s, setS] = useState()
  const [error, setError] = useState('')
  useEffect(() => { api('/analytics').then(setS).catch((e) => setError(e.message)) }, [api])
  if (error) return <p role="alert" className="error">{error}</p>
  if (!s) return <p className="muted">Loading analytics…</p>
  const cards = [['Collected online', rupees(s.collectedPaise)], ['Due at desk', rupees(s.dueDeskPaise)], ['Refunded', rupees(s.refundedPaise)],
    ['Refund pending', rupees(s.refundPendingPaise)], ['Refund failed', rupees(s.refundFailedPaise)], ['No-shows', `${s.noShow.missed} of ${s.noShow.eligible}`],
    ['Average wait', s.avgWaitMinutes === null ? 'No data' : `${Math.round(s.avgWaitMinutes)} min`]]
  return (
    <section>
      <h2>Overview</h2>
      <p className="muted mb-3">Appointments dated {s.from} to {s.to}</p>
      <div className="stats">{cards.map(([label, value]) => <div key={label} className="card"><p className="muted">{label}</p><p className="big">{value}</p></div>)}</div>
      <div className="card">
        <h2>Daily volume</h2>
        {s.daily.length === 0 && <p className="muted">No confirmed appointments yet.</p>}
        {s.daily.map((d) => <div key={d._id} className="row"><span>{d._id}</span><strong>{d.count}</strong></div>)}
      </div>
    </section>
  )
}

export function Team({ api, List, me }) {
  const [role, setRole] = useState('receptionist')
  const [asking, setAsking] = useState()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [version, setVersion] = useState(0)
  const send = async (path, method, body) => {
    setError(''); setBusy(true)
    try { await api(path, method, body); setVersion((v) => v + 1); return true }
    catch (e) { setError(e.message); return false }
    finally { setBusy(false) }
  }
  const create = async (e) => {
    e.preventDefault()
    const form = e.target
    const { fee, ...data } = Object.fromEntries(new FormData(form))
    if (await send('/staff', 'POST', { ...data, role, ...(role === 'doctor' && { feePaise: Math.round(Number(fee) * 100) }) })) form.reset()
  }
  return (
    <>
      <form className="card mb-3 flex flex-wrap gap-2" onSubmit={create}>
        <select aria-label="Role" value={role} onChange={(e) => setRole(e.target.value)}>
          <option value="receptionist">Receptionist</option><option value="doctor">Doctor</option><option value="clinic_owner">Owner</option>
        </select>
        <input name="name" required placeholder="Name" aria-label="Name" />
        <input name="email" type="email" required placeholder="Email" aria-label="Email" />
        <input name="password" type="password" required minLength="8" autoComplete="new-password" placeholder="Temporary password" aria-label="Temporary password" />
        {role === 'doctor' && <><input name="speciality" required placeholder="Speciality" aria-label="Speciality" /><input name="fee" type="number" min="0" step="0.01" required placeholder="Fee in ₹" aria-label="Fee in rupees" /></>}
        <button disabled={busy}>Add staff</button>
      </form>
      {error && <p role="alert" className="error">{error}</p>}
      <List key={version} title="Staff" path="/staff" empty="No staff yet." render={(u) => (
        <>
          <span>{u.name} <span className="muted">{u.email}</span> <span className="badge">{u.role.replace('clinic_', '')}</span></span>
          {!u.active ? <span className="badge warn">Deactivated</span>
            : u.id === me.id ? <span className="badge good">You</span>
              : asking === u.id
                ? <span className="flex gap-2"><button disabled={busy} onClick={() => send(`/staff/${u.id}/deactivate`, 'PATCH')}>Confirm deactivate</button><button onClick={() => setAsking()}>Keep</button></span>
                : <button onClick={() => setAsking(u.id)}>Deactivate</button>}
        </>
      )} />
    </>
  )
}
