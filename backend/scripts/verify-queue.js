// Needs a running API. Builds two throwaway clinics, so counts are exact and reruns are safe.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import mongoose from 'mongoose'
import jwt from 'jsonwebtoken'
import { config } from '../src/config.js'
import { Clinic, User, Doctor, Appointment, Counter, AuditLog, QueueState } from '../src/models.js'
import { localParts } from '../src/time.js'

const API = process.env.API_URL || 'http://localhost:4000'
const run = `vq${Date.now()}`
let passed = 0, n = 0
const check = (label, actual, expected) => { assert.deepEqual(actual, expected, label); passed++; console.log(`PASS  ${label}`) }
await mongoose.connect(config.mongoUri)
const [A, B] = await Clinic.create([{ name: 'A', slug: `${run}a` }, { name: 'B', slug: `${run}b` }])
const user = (role, clinic = A) => User.create({ clinicId: clinic._id, role, name: `Secret${n}`, email: `${run}-${n++}@test.invalid`, passwordHash: 'x' })
const [owner, desk, desk2, doc1, doc2, patient, other, bOwner] = await Promise.all(
  ['clinic_owner', 'receptionist', 'receptionist', 'doctor', 'doctor', 'patient', 'patient'].map((r) => user(r)).concat(user('clinic_owner', B)))
const [d1] = await Doctor.create([doc1, doc2].map((u) => ({ clinicId: A._id, userId: u._id, speciality: 'T', feePaise: 100 })))
const today = localParts(new Date(), A.timezone).day
const appt = (extra) => Appointment.create({
  clinicId: A._id, doctorId: d1._id, createdBy: desk._id, patientId: other._id, patientName: other.name, type: 'scheduled',
  status: 'confirmed', queueDay: today, amountPaise: 100, slotStart: new Date(Date.now() + 60000 * ++n), ...extra
})
const headers = (u) => ({ 'content-type': 'application/json', cookie: `session=${jwt.sign({ sub: String(u._id), role: u.role, clinicId: String(u.clinicId) }, config.jwtSecret, { expiresIn: '5m' })}` })
const call = async (u, method, path, body) => {
  const res = await fetch(`${API}/api${path}`, { method, headers: headers(u), body: body && JSON.stringify(body) })
  return { status: res.status, body: await res.json() }
}
const open = async (u) => {
  const abort = new AbortController()
  const res = await fetch(`${API}/api/queue/stream`, { headers: headers(u), signal: abort.signal })
  const s = { text: '', closed: false, headers: res.headers, stop: () => abort.abort(), events: () => s.text.split('event: queue').length - 1 }
  ;(async () => { try { for await (const chunk of res.body) s.text += Buffer.from(chunk) } catch {} s.closed = true })()
  await sleep(200)
  return s
}
const walk = async () => (await call(desk, 'POST', '/appointments/walk-in', { doctorId: String(d1._id), patientName: 'Walk', requestId: randomUUID() })).body
const checkIn = (a, u = desk) => call(u, 'POST', `/appointments/${a._id}/check-in`)
const next = (u = doc1) => call(u, 'POST', `/queue/${d1._id}/call-next`)
const complete = (id, u = doc1) => call(u, 'POST', `/appointments/${id}/complete`)
const cancel = (id) => call(desk, 'PATCH', `/appointments/${id}/cancel`)
const rows = async () => (await call(desk, 'GET', '/queue')).body.doctors.find((d) => d.doctorId === String(d1._id)).rows
const streams = []
try {
  const [s1, s2, s3, future] = [await appt(), await appt({ patientId: patient._id, patientName: patient.name }), await appt(), await appt()]
  const a = await open(desk), b = await open(bOwner)
  streams.push(a, b)
  check('stream headers', ['content-type', 'cache-control', 'x-accel-buffering'].map((h) => a.headers.get(h).split(';')[0]), ['text/event-stream', 'no-cache, no-transform', 'no'])
  check('initial comment arrives at once', a.text.includes(': connected'), true)
  const w1 = await walk()
  check('walk-in starts waiting with token 1', [w1.visit, w1.tokenNumber], ['waiting', 1])
  const twins = await Promise.all([checkIn(s1), checkIn(s1)])
  check('parallel check-in gives one token', twins.map((r) => r.body.tokenNumber), [2, 2])
  const w2 = await walk()
  const s2in = await checkIn(s2)
  check('walk-ins and check-ins share the sequence', [w2.tokenNumber, s2in.body.tokenNumber], [3, 4])
  const mixed = await Promise.all([checkIn(s3), walk()])
  check('parallel check-in and walk-in get distinct tokens', [mixed[0].body.tokenNumber, mixed[1].tokenNumber].sort(), [5, 6])
  await sleep(200)
  check('clinic A receives events', a.events() > 0, true)
  check('clinic B receives none', b.events(), 0)
  check('?clinicId rejected on both routes', [(await call(desk, 'GET', `/queue?clinicId=${B._id}`)).status, (await call(desk, 'GET', `/queue/stream?clinicId=${B._id}`)).status], [400, 400])
  check('doctor cannot check in', (await checkIn(future, doc1)).status, 403)
  check("tomorrow's booking cannot check in", (await checkIn(await appt({ queueDay: '2099-01-01' }))).status, 409)
  check('waiting patient cannot be completed', (await complete(s1._id)).status, 409)
  check("doctor B cannot call doctor A's queue", (await next(doc2)).status, 403)
  const calls = await Promise.all([next(), next()])
  check('parallel Call Next: one wins', calls.map((r) => r.status).sort(), [200, 409])
  const first = calls.find((r) => r.status === 200).body
  check('token 1 (walk-in) is called first', first.tokenNumber, 1)
  check("doctor B cannot complete doctor A's patient", (await complete(first._id, doc2)).status, 403)
  check('in consultation cannot be cancelled', (await cancel(first._id)).status, 409)
  check('complete, and repeat is harmless', [(await complete(first._id)).status, (await complete(first._id)).status], [200, 200])
  check('done cannot be cancelled', (await cancel(first._id)).status, 409)
  const second = (await next()).body
  check('token 2 (scheduled) is next', second.tokenNumber, 2)
  await complete(second._id)
  await cancel(w2._id)
  const third = (await next()).body
  check('cancelled waiting token is skipped', third.tokenNumber, 4)

  await Appointment.updateOne({ _id: third._id }, { calledAt: new Date(Date.now() - 7200000) })
  const before = await rows()
  check('overrunning consultation never gives a past ETA', before.filter((r) => r.visit === 'waiting').every((r) => new Date(r.etaAt) > Date.now() - 2000), true)
  const body = { requestId: randomUUID() }
  const delays = await Promise.all([1, 2].map(() => call(desk, 'POST', `/queue/${d1._id}/delay`, body)))
  check('same delay requestId twice adds 15 once', delays.map((r) => [r.status, r.body.delayMinutes]), [[200, 15], [200, 15]])
  check('delay audited once', await AuditLog.countDocuments({ clinicId: A._id, action: 'queue.delayed' }), 1)
  a.stop()
  const again = await open(desk)
  streams.push(again)
  const after = await rows()
  const shift = (visit) => {
    const x = before.find((r) => r.visit === visit), y = after.find((r) => r.id === x.id)
    return Math.round((new Date(y.etaAt) - new Date(x.etaAt)) / 60000)
  }
  check('after reconnect, delay persists and ETAs shift by 15', [shift('waiting'), shift('none')], [15, 15])

  const mine = await call(patient, 'GET', '/queue')
  const leak = JSON.stringify(mine.body)
  check('patient sees own token', mine.body.doctors[0].mine[0].tokenNumber, 4)
  check('patient payload has no other PII', [other.name, String(other._id), other.email, 'patientName', 'patientId'].filter((x) => leak.includes(x)), [])
  const d2Stream = await open(desk2)
  streams.push(d2Stream)
  await call(owner, 'PATCH', `/staff/${desk2._id}/deactivate`)
  await sleep(300)
  check('deactivated user stream is closed', d2Stream.closed, true)

  const day = localParts(new Date(Date.now() - 10 * 86400000), A.timezone).day
  const slot = (m) => new Date(Date.now() - 10 * 86400000 + m * 60000)
  const past = (m, extra) => appt({ queueDay: day, slotStart: slot(m), ...extra })
  await past(0, { paymentStatus: 'paid', amountPaise: 500, visit: 'done', calledAt: slot(10) })
  await past(30, { paymentStatus: 'paid', visit: 'done', calledAt: slot(50) })
  await past(60, { amountPaise: 200 })
  await past(90, { status: 'cancelled', paymentStatus: 'refunded', amountPaise: 300 })
  await past(120, { clinicId: B._id, paymentStatus: 'paid', amountPaise: 999 })
  const r = (await call(owner, 'GET', `/analytics?from=${day}&to=${day}`)).body
  check('collected counts paid only, A only', r.collectedPaise, 600)
  check('refunded and desk due are separate', [r.refundedPaise, r.dueDeskPaise], [300, 200])
  check('no-show and average wait', [r.noShow, Math.round(r.avgWaitMinutes)], [{ eligible: 3, missed: 1 }, 15])
  check('non-owner gets 403', (await call(desk, 'GET', '/analytics')).status, 403)
  for (const q of ['from=junk', 'from=2026-02-30&to=2026-03-01', 'from=2026-03-02&to=2026-03-01', 'from=2025-01-01&to=2026-01-01']) {
    check(`invalid range gets 400 (${q})`, (await call(owner, 'GET', `/analytics?${q}`)).status, 400)
  }
  console.log(`\n${passed} checks passed`)
} finally {
  streams.forEach((s) => s.stop())
  const scope = { clinicId: { $in: [A._id, B._id] } }
  await Promise.all([User, Doctor, Appointment, Counter, AuditLog, QueueState].map((M) => M.deleteMany(scope)))
  await Clinic.deleteMany({ _id: { $in: [A._id, B._id] } })
  await mongoose.disconnect()
}
