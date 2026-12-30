// Mock mode. Needs a running, seeded API. Creates its own records and removes them.
import assert from 'node:assert/strict'
import { createHmac, randomUUID } from 'node:crypto'
import mongoose from 'mongoose'
import jwt from 'jsonwebtoken'
import { config } from '../src/config.js'
import { Clinic, User, Doctor, Appointment, AuditLog, WebhookEvent } from '../src/models.js'
import { localParts, zonedDate } from '../src/time.js'

const API = process.env.API_URL || 'http://localhost:4000'
const run = `vp${Date.now()}`
let passed = 0
const check = (label, actual, expected) => { assert.deepEqual(actual, expected, label); passed++; console.log(`PASS  ${label}`) }

await mongoose.connect(config.mongoUri)
const [clinic, otherClinic] = await Promise.all(['sunrise', 'lakeview'].map((slug) => Clinic.findOne({ slug })))
const users = []
const user = async (role = 'patient', c = clinic) => {
  const u = await User.create({ clinicId: c._id, role, name: 'Verify', email: `${run}-${users.length}@test.invalid`, passwordHash: 'x' })
  users.push(u._id)
  return u
}
const doctor = await Doctor.create({ clinicId: clinic._id, userId: (await user('doctor'))._id, speciality: 'Test', feePaise: 100 })
const desk = await user('receptionist')
const call = async (u, method, path, body) => {
  const token = jwt.sign({ sub: String(u._id), role: u.role, clinicId: String(u.clinicId) }, config.jwtSecret, { expiresIn: '5m' })
  const res = await fetch(`${API}/api/appointments${path}`, { method, headers: { 'content-type': 'application/json', cookie: `session=${token}` }, body: body && JSON.stringify(body) })
  return { status: res.status, body: await res.json() }
}
const hook = async (event, kind, entity, { eventId = `${run}-${randomUUID()}`, signature } = {}) => {
  const raw = JSON.stringify({ event, payload: { [kind]: { entity } } })
  const headers = { 'content-type': 'application/json', 'x-razorpay-signature': signature ?? createHmac('sha256', config.webhookSecret).update(raw).digest('hex') }
  if (eventId) headers['x-razorpay-event-id'] = eventId
  return (await fetch(`${API}/api/payments/webhook`, { method: 'POST', headers, body: raw })).status
}
const day = localParts(new Date(Date.now() + 86400000), clinic.timezone).day
let n = 0
const book = (u) => call(u, 'POST', '', { doctorId: String(doctor._id), slotStart: zonedDate(day, 540 + 15 * n++, clinic.timezone).toISOString() })
const ordered = async () => {
  const u = await user()
  const id = (await book(u)).body._id
  const { orderId } = (await call(u, 'POST', `/${id}/order`)).body
  return { u, id, payment: { id: `pay_${run}_${id}`, order_id: orderId, amount: 100, currency: 'INR' } }
}
const get = (id) => Appointment.findById(id)
const state = async (id) => { const a = await get(id); return [a.status, a.paymentStatus] }
const logs = (id, action) => AuditLog.countDocuments({ targetId: id, action })
const pay = (x, options) => hook('payment.captured', 'payment', x.payment, options)
const past = (id) => Appointment.updateOne({ _id: id }, { holdExpiresAt: new Date(Date.now() - 1000) })
const refund = async (type, x, id) => hook(type, 'refund', { id: id ?? (await get(x.id)).refundId, payment_id: x.payment.id })

try {
  const fresh = await user()
  const id = (await book(fresh)).body._id
  check('unpaid booking has no razorpayOrderId field', 'razorpayOrderId' in (await Appointment.collection.findOne({ _id: new mongoose.Types.ObjectId(id) })), false)
  const orders = await Promise.all([1, 2].map(() => call(fresh, 'POST', `/${id}/order`)))
  check('parallel Pay clicks get one order', [orders.map((o) => o.status), new Set(orders.map((o) => o.body.orderId)).size], [[200, 200], 1])
  for (const [who, u] of [['another patient', await user()], ["another clinic's patient", await user('patient', otherClinic)]]) {
    check(`${who} cannot create an order`, (await call(u, 'POST', `/${id}/order`)).status, 404)
    check(`${who} cannot mock-pay`, (await call(u, 'POST', `/${id}/mock-pay`)).status, 404)
  }

  const a = await ordered()
  for (const [name, signature] of [['missing', ''], ['short', 'abcd'], ['wrong', '0'.repeat(64)]]) {
    check(`${name} signature gets 400`, await pay(a, { signature }), 400)
  }
  check('missing event id gets 400', await pay(a, { eventId: '' }), 400)
  check('rejected calls changed nothing', await state(a.id), ['held', 'unpaid'])
  await hook('payment.captured', 'payment', { ...a.payment, amount: 1 })
  check('wrong amount does not confirm', await state(a.id), ['held', 'unpaid'])
  await hook('payment.captured', 'payment', { ...a.payment, currency: 'USD' })
  check('wrong currency does not confirm', await state(a.id), ['held', 'unpaid'])

  const eventId = `${run}-same`
  check('twin deliveries both get 200', await Promise.all([pay(a, { eventId }), pay(a, { eventId })]), [200, 200])
  check('payment confirms the hold', await state(a.id), ['confirmed', 'paid'])
  check('replay gets 200', await pay(a, { eventId }), 200)
  await WebhookEvent.updateOne({ eventId }, { $unset: { processedAt: 1 } })
  check('redelivery after a simulated crash gets 200', await pay(a, { eventId }), 200)
  check('capture audited once', await logs(a.id, 'payment.captured'), 1)

  await call(a.u, 'PATCH', `/${a.id}/cancel`)
  check('cancelling a paid booking starts a refund', await state(a.id), ['cancelled', 'refund_pending'])
  const oldRefund = (await get(a.id)).refundId
  await refund('refund.failed', a)
  check('refund.failed is recorded', await state(a.id), ['cancelled', 'refund_failed'])
  await call(desk, 'POST', `/${a.id}/refund-retry`)
  await call(desk, 'POST', `/${a.id}/refund-retry`)
  check('manual retry raises the attempt once', (await get(a.id)).refundAttempt, 1)
  await refund('refund.failed', a, oldRefund)
  check('old refund.failed cannot clobber the retry', await state(a.id), ['cancelled', 'refund_pending'])
  await refund('refund.processed', a)
  check('refund.processed is final', await state(a.id), ['cancelled', 'refunded'])
  await refund('refund.failed', a)
  check('late failure cannot downgrade refunded', await state(a.id), ['cancelled', 'refunded'])

  const cancelled = await ordered()
  await call(cancelled.u, 'PATCH', `/${cancelled.id}/cancel`)
  await pay(cancelled)
  check('cancel then pay: never revived', await state(cancelled.id), ['cancelled', 'refund_pending'])
  const late = await ordered()
  await past(late.id)
  await pay(late)
  check('past expiry but still held: refunded, not confirmed', await state(late.id), ['expired', 'refund_pending'])
  const swept = await ordered()
  await Appointment.updateOne({ _id: swept.id }, { status: 'expired' })
  await pay(swept)
  check('expired then pay: never revived', await state(swept.id), ['expired', 'refund_pending'])
  const atDesk = await ordered()
  await call(desk, 'PATCH', `/${atDesk.id}/confirm`)
  await pay(atDesk)
  check('desk-confirmed booking paid online shows paid', await state(atDesk.id), ['confirmed', 'paid'])

  const hoarder = await user()
  const holds = await Promise.all([1, 2, 3, 4, 5].map(() => book(hoarder)))
  check('five parallel holds: two 201, three 409', holds.map((h) => h.status).sort(), [201, 201, 409, 409, 409])
  await Appointment.updateMany({ patientId: hoarder._id }, { holdExpiresAt: new Date(Date.now() - 1000) })
  check('stale holds free the cap', (await book(hoarder)).status, 201)
  check('each stale hold is audited', await AuditLog.countDocuments({ action: 'booking.expired', 'meta.triggeredBy': hoarder._id }), 2)
  console.log(`\n${passed} checks passed`)
} finally {
  await Appointment.deleteMany({ doctorId: doctor._id })
  await Doctor.deleteOne({ _id: doctor._id })
  await User.deleteMany({ _id: { $in: users } })
  await WebhookEvent.deleteMany({ eventId: new RegExp(`^${run}`) })
  await mongoose.disconnect()
}
