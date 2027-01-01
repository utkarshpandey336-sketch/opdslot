// Needs a running, seeded API. Creates its own doctor and patients, then removes them.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import mongoose from 'mongoose'
import jwt from 'jsonwebtoken'
import { config } from '../src/config.js'
import { Clinic, User, Doctor, Appointment, Counter, AuditLog } from '../src/models.js'
import { localParts, zonedDate } from '../src/time.js'

const API = process.env.API_URL || 'http://localhost:4000'
let passed = 0
const check = (label, actual, expected) => { assert.deepEqual(actual, expected, label); passed++; console.log(`PASS  ${label}`) }

await mongoose.connect(config.mongoUri)
const clinic = await Clinic.findOne({ slug: 'sunrise' })
const run = Date.now()
const users = await User.insertMany(Array.from({ length: 52 }, (_, i) => ({
  clinicId: clinic._id, name: `Load ${i}`, email: `load${run}-${i}@test.invalid`, passwordHash: 'x',
  role: i === 50 ? 'receptionist' : i === 51 ? 'doctor' : 'patient'
})))
const doctor = await Doctor.create({ clinicId: clinic._id, userId: users[51]._id, speciality: 'Test', feePaise: 100 })
const cookie = (u) => `session=${jwt.sign({ sub: String(u._id), role: u.role, clinicId: String(u.clinicId) }, config.jwtSecret, { expiresIn: '5m' })}`
const call = async (user, method, path, body) => {
  const res = await fetch(`${API}/api/appointments${path}`, { method, headers: { 'content-type': 'application/json', cookie: cookie(user) }, body: body && JSON.stringify(body) })
  return { status: res.status, body: await res.json() }
}
const tomorrow = localParts(new Date(run + 86400000), clinic.timezone).day
const slot = (minutes) => zonedDate(tomorrow, minutes, clinic.timezone).toISOString()
const book = (user, requestId = randomUUID(), slotStart = slot(600)) => call(user, 'POST', '', { doctorId: String(doctor._id), slotStart, requestId })
const desk = users[50]
const logs = (action, targetId) => AuditLog.countDocuments({ clinicId: clinic._id, action, targetId })
const expire = (id) => Appointment.updateOne({ _id: id }, { holdExpiresAt: new Date(Date.now() - 1000) })

try {
  const listed = await fetch(`${API}/api/doctors/${doctor._id}/slots?date=${tomorrow}`, { headers: { cookie: cookie(users[0]) } })
  check('slots route lists free slots', [listed.status, (await listed.json()).slots?.includes(slot(600))], [200, true])
  const ids = users.slice(0, 50).map(() => randomUUID())
  const results = await Promise.all(ids.map((id, i) => book(users[i], id)))
  check('50 parallel requests: one 201', results.filter((r) => r.status === 201).length, 1)
  check('50 parallel requests: 49 are 409', results.filter((r) => r.status === 409).length, 49)
  const w = results.findIndex((r) => r.status === 201)
  const first = results[w].body
  const [b, c] = users.slice(0, 50).filter((_, i) => i !== w)
  const again = await book(users[w], ids[w])
  check('retry with same requestId returns the original', [again.status, again.body._id], [200, first._id])
  check("another user cannot replay that requestId", (await book(b, ids[w])).status, 409)

  await expire(first._id)
  check('desk cannot confirm an expired hold', (await call(desk, 'PATCH', `/${first._id}/confirm`)).status, 409)
  const second = await book(b)
  check('expired hold can be rebooked', second.status, 201)
  check('old hold is marked expired', (await Appointment.findById(first._id)).status, 'expired')
  check('expiry audited once as system', (await AuditLog.find({ targetId: first._id, action: 'booking.expired' })).map((l) => [l.role, l.actorId]), [['system', undefined]])

  const confirmed = await call(desk, 'PATCH', `/${second.body._id}/confirm`)
  check('desk confirm keeps payment unpaid', [confirmed.body.status, confirmed.body.paymentStatus], ['confirmed', 'unpaid'])
  await expire(second.body._id)
  check('confirmed booking is never expired', (await book(c)).status, 409)

  check("another patient cannot cancel it", (await call(c, 'PATCH', `/${second.body._id}/cancel`)).status, 404)
  const cancels = await Promise.all([1, 2].map(() => call(b, 'PATCH', `/${second.body._id}/cancel`)))
  check('parallel double cancel: both 200', cancels.map((r) => r.status), [200, 200])
  check('cancel audited once', await logs('booking.cancelled', second.body._id), 1)
  const third = await book(c)
  check('cancelled slot can be rebooked', third.status, 201)
  await call(b, 'PATCH', `/${second.body._id}/cancel`)
  check('repeat cancel leaves the new booking alone', (await Appointment.findById(third.body._id)).status, 'held')

  const walk = (requestId) => call(desk, 'POST', '/walk-in', { doctorId: String(doctor._id), patientName: 'Walk In', requestId })
  const same = randomUUID()
  const twins = await Promise.all([walk(same), walk(same)])
  check('walk-in double submit creates one', [twins.map((r) => r.status).sort(), new Set(twins.map((r) => r.body._id)).size], [[200, 201], 1])
  const next = await walk(randomUUID())
  check('second walk-in gets the next token (no gap)', [next.status, next.body.tokenNumber], [201, twins[0].body.tokenNumber + 1])
  check('walk-in audited once', await logs('walkin.created', twins[0].body._id), 1)
  check('booking.created audited', await logs('booking.created', first._id), 1)

  check('off-grid slot rejected', (await book(c, randomUUID(), slot(607))).status, 400)
  check('03:00 IST rejected', (await book(c, randomUUID(), slot(180))).status, 400)
  check('20:00 UTC on 31 Dec is 1 Jan in IST', localParts(new Date('2026-12-31T20:00:00Z'), 'Asia/Kolkata').day, '2027-01-01')
  await Doctor.updateOne({ _id: doctor._id }, { available: false })
  check('unavailable doctor cannot be booked', (await book(c, randomUUID(), slot(660))).status, 409)
  console.log(`\n${passed} checks passed`)
} finally {
  await Promise.all([Appointment, Counter].map((M) => M.deleteMany({ doctorId: doctor._id })))
  await Doctor.deleteOne({ _id: doctor._id })
  await User.deleteMany({ _id: { $in: users.map((u) => u._id) } })
  await mongoose.disconnect()
}
