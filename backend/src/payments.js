import crypto from 'node:crypto'
import { publish } from './queue.js'
import { config } from './config.js'
import { Appointment, AuditLog, WebhookEvent } from './models.js'
import { HttpError, requireRole } from './auth.js'

const mock = config.paymentsMode === 'mock'
const log = (a, action, meta) => AuditLog.create({ clinicId: a.clinicId, role: 'system', action, targetId: a._id, meta })
const sign = (raw) => crypto.createHmac('sha256', config.webhookSecret).update(raw).digest('hex')

async function razorpay(path, body, headers) {
  const res = await fetch(`https://api.razorpay.com/v1${path}`, {
    method: 'POST', body: JSON.stringify(body), signal: AbortSignal.timeout(3000),
    headers: { 'content-type': 'application/json', authorization: `Basic ${Buffer.from(`${config.keyId}:${config.keySecret}`).toString('base64')}`, ...headers }
  })
  if (!res.ok) throw new Error(`Razorpay returned ${res.status}`)
  return res.json()
}

export async function requestRefund(a) {
  if (a.paymentStatus !== 'refund_pending' || a.refundId) return
  // Same attempt, same key: a retry after a timeout cannot refund twice
  const key = `refund_${a._id}_${a.refundAttempt}`
  const id = mock ? `rfnd_mock_${a._id}_${a.refundAttempt}`
    : (await razorpay(`/payments/${a.razorpayPaymentId}/refund`, { amount: a.amountPaise }, { 'X-Refund-Idempotency': key })).id
  const saved = await Appointment.updateOne(
    { _id: a._id, paymentStatus: 'refund_pending', refundAttempt: a.refundAttempt, refundId: { $exists: false } }, { refundId: id })
  if (saved.modifiedCount) await log(a, 'refund.requested', { attempt: a.refundAttempt })
}

async function captured(p) {
  const found = await Appointment.findOne({ razorpayOrderId: p.order_id })
  if (!found) return
  if (p.amount !== found.amountPaise || p.currency !== 'INR') {
    await log(found, 'payment.amount_mismatch', { paymentId: p.id })
    return found
  }
  const paid = { razorpayPaymentId: p.id, paidAt: new Date() }
  const move = (filter, set) => Appointment.findOneAndUpdate(
    { _id: found._id, paymentStatus: 'unpaid', ...filter }, { ...paid, ...set }, { returnDocument: 'after' })
  const now = new Date()
  // Order matters: a booking only ever moves forward, so each later filter catches what changed meanwhile
  if (await move({ status: 'held', holdExpiresAt: { $gt: now } }, { status: 'confirmed', paymentStatus: 'paid', $unset: { holdExpiresAt: 1 } }) ||
      await move({ status: 'confirmed' }, { paymentStatus: 'paid' })) {
    await log(found, 'payment.captured')
  } else if (await move({ status: 'held', holdExpiresAt: { $lte: now } }, { status: 'expired', paymentStatus: 'refund_pending' })) {
    await log(found, 'booking.expired')
  } else {
    await move({ status: { $in: ['cancelled', 'expired'] } }, { paymentStatus: 'refund_pending' })
  }
  const latest = await Appointment.findById(found._id)
  if (latest.razorpayPaymentId === p.id) await requestRefund(latest)
  return latest
}

async function refundEvent(type, r) {
  const a = await Appointment.findOne({ refundId: r.id }) || await Appointment.findOne({ razorpayPaymentId: r.payment_id })
  if (!a) return
  const done = type === 'refund.processed'
  const changed = await Appointment.updateOne(done
    ? { _id: a._id, paymentStatus: { $in: ['refund_pending', 'refund_failed'] } }
    : { _id: a._id, paymentStatus: 'refund_pending', failedRefundIds: { $ne: r.id }, $or: [{ refundId: r.id }, { refundId: { $exists: false } }] },
  done ? { paymentStatus: 'refunded', refundId: r.id, refundedAt: new Date() }
    : { paymentStatus: 'refund_failed', $addToSet: { failedRefundIds: r.id } })
  if (changed.modifiedCount) await log(a, type)
  return a
}

async function handle(raw, signature, eventId) {
  if (!Buffer.isBuffer(raw)) throw new HttpError(400, 'Expected a raw JSON body')
  const expected = Buffer.from(sign(raw), 'hex')
  const given = Buffer.from(/^[0-9a-f]{64}$/i.test(signature ?? '') ? signature : '', 'hex')
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) throw new HttpError(400, 'Invalid signature')
  if (!eventId) throw new HttpError(400, 'Missing event id')
  let event
  try { event = JSON.parse(raw) } catch { throw new HttpError(400, 'Invalid JSON') }

  let record
  try {
    record = await WebhookEvent.create({ eventId, type: event.event })
  } catch (error) {
    if (error.code !== 11000) throw error
    record = await WebhookEvent.findOne({ eventId })
    if (record.processedAt) return
  }
  // A throw below leaves processedAt unset, so the retry runs again
  let a
  if (event.event === 'payment.captured') a = await captured(event.payload.payment.entity)
  if (['refund.processed', 'refund.failed'].includes(event.event)) a = await refundEvent(event.event, event.payload.refund.entity)
  await WebhookEvent.updateOne({ _id: record._id }, { processedAt: new Date(), clinicId: a?.clinicId, appointmentId: a?._id })
  if (a) publish(a.clinicId)
}

export async function webhook(req, res) {
  await handle(req.body, req.get('x-razorpay-signature'), req.get('x-razorpay-event-id'))
  res.json({ ok: true })
}

// Mock events go through the same signature check and handler as real ones
const emit = (event, kind, entity, eventId) => {
  const raw = Buffer.from(JSON.stringify({ event, payload: { [kind]: { entity } } }))
  return handle(raw, sign(raw), eventId)
}

export function mountPayments(api, { audit }) {
  const patient = requireRole('patient')
  const desk = requireRole('clinic_owner', 'receptionist')
  const mockOnly = (req, res, next) => {
    if (!mock || config.prod) throw new HttpError(404, 'Not found')
    next()
  }
  const find = async (req, extra) => {
    const a = await Appointment.findOne({ _id: req.params.id, clinicId: req.clinicId, ...extra })
    if (!a) throw new HttpError(404, 'Appointment not found')
    return a
  }

  api.post('/appointments/:id/order', patient, async (req, res) => {
    const scope = { _id: req.params.id, clinicId: req.clinicId, patientId: req.user._id }
    const payable = () => ({ ...scope, status: 'held', paymentStatus: 'unpaid', holdExpiresAt: { $gt: new Date() } })
    await find(req, { patientId: req.user._id })
    let a = await Appointment.findOne(payable())
    if (!a) throw new HttpError(409, 'This booking can no longer be paid')
    if (!a.razorpayOrderId) {
      const orderId = mock ? `order_mock_${crypto.randomUUID()}`
        : (await razorpay('/orders', { amount: a.amountPaise, currency: 'INR', receipt: String(a._id) })).id
      const won = await Appointment.findOneAndUpdate({ ...payable(), razorpayOrderId: { $exists: false } },
        { razorpayOrderId: orderId }, { returnDocument: 'after' })
      if (won) await audit(req, 'payment.order_created', a._id)
      a = won || await Appointment.findOne(payable())
      if (!a) throw new HttpError(409, 'This booking can no longer be paid')
    }
    res.json({ orderId: a.razorpayOrderId, amount: a.amountPaise, currency: 'INR', keyId: config.keyId, mode: config.paymentsMode })
  })

  api.post('/appointments/:id/mock-pay', mockOnly, patient, async (req, res) => {
    const a = await find(req, { patientId: req.user._id })
    if (!a.razorpayOrderId) throw new HttpError(409, 'Create an order first')
    await emit('payment.captured', 'payment', { id: `pay_mock_${a._id}`, order_id: a.razorpayOrderId, amount: a.amountPaise, currency: 'INR' }, `mock_pay_${a._id}`)
    res.json(await Appointment.findById(a._id))
  })

  api.post('/appointments/:id/mock-refund', mockOnly, desk, async (req, res) => {
    const a = await find(req)
    if (a.paymentStatus !== 'refund_pending' || !a.refundId) throw new HttpError(409, 'No refund in progress')
    await emit('refund.processed', 'refund', { id: a.refundId, payment_id: a.razorpayPaymentId }, `mock_${a.refundId}`)
    res.json(await Appointment.findById(a._id))
  })

  api.post('/appointments/:id/refund-retry', desk, async (req, res) => {
    let a = await Appointment.findOneAndUpdate(
      { _id: req.params.id, clinicId: req.clinicId, paymentStatus: 'refund_failed' },
      { paymentStatus: 'refund_pending', $inc: { refundAttempt: 1 }, $unset: { refundId: 1 } }, { returnDocument: 'after' })
    if (a) await audit(req, 'refund.retried', a._id)
    a ??= await find(req)
    if (a.paymentStatus !== 'refund_pending') throw new HttpError(409, 'No refund to retry')
    await requestRefund(a)
    res.json(await Appointment.findById(a._id))
  })
}
