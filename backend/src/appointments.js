import { Clinic, Doctor, Appointment, Counter, AuditLog } from './models.js'
import { HttpError, requireRole } from './auth.js'
import { requestRefund } from './payments.js'
import { localParts, toMinutes, zonedDate } from './time.js'

const HOLD_MS = 10 * 60000
const desk = requireRole('clinic_owner', 'receptionist')
const inflight = new Map()
// One instance only: serialises identical walk-in submits so none burns a token
async function once(key, fn) {
  while (inflight.has(key)) await inflight.get(key).catch(() => {})
  const run = fn()
  inflight.set(key, run)
  try { return await run } finally { inflight.delete(key) }
}

export function mountAppointments(api, { paginate, audit, str }) {
  async function bookableDoctor(req, id) {
    const doctor = await Doctor.findOne({ _id: id, clinicId: req.clinicId })
    if (!doctor) throw new HttpError(404, 'Doctor not found')
    if (doctor.available !== true) throw new HttpError(409, 'Doctor is not available')
    const { timezone } = await Clinic.findById(req.clinicId)
    return { doctor, timezone }
  }
  const onGrid = (doctor, minutes) => {
    const start = toMinutes(doctor.workingHours.start)
    return minutes >= start && minutes + doctor.slotMinutes <= toMinutes(doctor.workingHours.end) &&
      (minutes - start) % doctor.slotMinutes === 0
  }
  // Returns the caller's earlier identical request, or nothing
  async function replay(req, want) {
    if (!want.requestId) return
    const found = await Appointment.findOne({ clinicId: req.clinicId, requestId: want.requestId })
    if (!found) return
    const same = found.createdBy.equals(req.user._id) && found.type === want.type &&
      String(found.doctorId) === want.doctorId && found.slotStart?.getTime() === want.slotStart?.getTime()
    if (!same) throw new HttpError(409, 'requestId already used')
    return found
  }
  async function insert(req, data) {
    try {
      return { status: 201, doc: await Appointment.create({ ...data, clinicId: req.clinicId, createdBy: req.user._id }) }
    } catch (error) {
      if (error.code !== 11000) throw error
      const earlierTwin = await replay(req, data)
      if (earlierTwin) return { status: 200, doc: earlierTwin }
      if (error.keyPattern?.holdNo) return null
      // A parallel twin can trip the slot index first, so look up requestId before judging
      throw new HttpError(409, error.keyPattern?.slotStart ? 'That slot is already booked' : 'Duplicate request')
    }
  }

  api.get('/doctors/:id/slots', async (req, res) => {
    const day = str(req.query.date, 'date')
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(day))) throw new HttpError(400, 'Invalid date')
    const { doctor, timezone } = await bookableDoctor(req, req.params.id)
    const all = []
    for (let m = toMinutes(doctor.workingHours.start); m < 1440; m += doctor.slotMinutes) {
      if (onGrid(doctor, m)) all.push(zonedDate(day, m, timezone))
    }
    const taken = await Appointment.find({
      clinicId: req.clinicId, doctorId: doctor._id, slotStart: { $in: all },
      $or: [{ status: 'confirmed' }, { status: 'held', holdExpiresAt: { $gt: new Date() } }]
    }).select('slotStart')
    const busy = new Set(taken.map((a) => a.slotStart.getTime()))
    res.json({ slots: all.filter((s) => s > new Date() && !busy.has(s.getTime())) })
  })

  api.post('/appointments', requireRole('patient'), async (req, res) => {
    const body = req.body ?? {}
    const doctorId = str(body.doctorId, 'doctorId')
    const raw = str(body.slotStart, 'slotStart')
    const slotStart = new Date(raw)
    if (!/(Z|[+-]\d\d:\d\d)$/.test(raw) || Number.isNaN(slotStart.getTime())) throw new HttpError(400, 'Invalid slotStart')
    const requestId = body.requestId === undefined ? undefined : str(body.requestId, 'requestId')
    const want = { type: 'scheduled', doctorId, slotStart, requestId }
    const earlier = await replay(req, want)
    if (earlier) return res.json(earlier)
    const { doctor, timezone } = await bookableDoctor(req, doctorId)
    const { day, minutes } = localParts(slotStart, timezone)
    if (slotStart <= new Date() || slotStart.getTime() % 60000 || !onGrid(doctor, minutes)) {
      throw new HttpError(400, 'Not a bookable slot')
    }
    // Free this slot, then every stale hold of the caller. Each real expiry is logged once.
    for (const stale of [{ doctorId, slotStart }, { patientId: req.user._id }]) {
      let expired
      while ((expired = await Appointment.findOneAndUpdate(
        { clinicId: req.clinicId, ...stale, status: 'held', holdExpiresAt: { $lte: new Date() } }, { status: 'expired' }))) {
        await AuditLog.create({ clinicId: req.clinicId, role: 'system', action: 'booking.expired', targetId: expired._id, meta: { triggeredBy: req.user._id } })
      }
    }
    let result
    for (const holdNo of [1, 2]) {
      result = await insert(req, {
        ...want, holdNo, patientId: req.user._id, patientName: req.user.name, queueDay: day,
        status: 'held', holdExpiresAt: new Date(Date.now() + HOLD_MS), amountPaise: doctor.feePaise
      })
      if (result) break
    }
    if (!result) throw new HttpError(409, 'You already have 2 unpaid holds')
    const { status, doc } = result
    if (status === 201) await audit(req, 'booking.created', doc._id)
    res.status(status).json(doc)
  })

  api.post('/appointments/walk-in', desk, async (req, res) => {
    const body = req.body ?? {}
    const want = { type: 'walk_in', doctorId: str(body.doctorId, 'doctorId'), requestId: str(body.requestId, 'requestId') }
    const patientName = str(body.patientName, 'patientName')
    if (patientName.length > 80 || want.requestId.length > 64) throw new HttpError(400, 'Input is too long')
    const { status, doc } = await once(`${req.clinicId}:${want.requestId}`, async () => {
      const earlier = await replay(req, want)
      if (earlier) return { status: 200, doc: earlier }
      const { doctor, timezone } = await bookableDoctor(req, want.doctorId)
      const queueDay = localParts(new Date(), timezone).day
      const counter = await Counter.findOneAndUpdate(
        { clinicId: req.clinicId, doctorId: doctor._id, queueDay },
        { $inc: { seq: 1 } }, { upsert: true, returnDocument: 'after' })
      return insert(req, { ...want, patientName, queueDay, tokenNo: counter.seq, status: 'confirmed', visit: 'waiting', amountPaise: doctor.feePaise })
    })
    if (status === 201) await audit(req, 'walkin.created', doc._id)
    res.status(status).json(doc)
  })

  api.patch('/appointments/:id/confirm', desk, async (req, res) => {
    const scope = { _id: req.params.id, clinicId: req.clinicId }
    const doc = await Appointment.findOneAndUpdate(
      { ...scope, status: 'held', holdExpiresAt: { $gt: new Date() } },
      { status: 'confirmed', $unset: { holdExpiresAt: 1 } }, { returnDocument: 'after' })
    if (doc) { await audit(req, 'booking.confirmed', doc._id); return res.json(doc) }
    const found = await Appointment.findOne(scope)
    if (!found) throw new HttpError(404, 'Appointment not found')
    if (found.status !== 'confirmed') throw new HttpError(409, 'Hold has expired or was cancelled')
    res.json(found)
  })

  api.patch('/appointments/:id/cancel', requireRole('patient', 'clinic_owner', 'receptionist'), async (req, res) => {
    const scope = { _id: req.params.id, clinicId: req.clinicId }
    if (req.user.role === 'patient') scope.patientId = req.user._id
    const doc = await Appointment.findOneAndUpdate(
      { ...scope, status: { $in: ['held', 'confirmed'] }, visit: { $nin: ['in_consultation', 'done'] } },
      [{ $set: { status: 'cancelled', cancelledAt: '$$NOW', paymentStatus: { $cond: [{ $eq: ['$paymentStatus', 'paid'] }, 'refund_pending', '$paymentStatus'] } } }],
      { returnDocument: 'after', updatePipeline: true })
    if (doc) {
      await audit(req, 'booking.cancelled', doc._id)
      // On failure it stays refund_pending, and the desk can retry
      await requestRefund(doc).catch((e) => console.error('Refund request failed:', e.message))
      return res.json(await Appointment.findById(doc._id))
    }
    const found = await Appointment.findOne(scope)
    if (!found) throw new HttpError(404, 'Appointment not found')
    if (found.status !== 'cancelled') throw new HttpError(409, 'This appointment can no longer be cancelled')
    res.json(found)
  })

  api.get('/appointments', async (req, res) => {
    const filter = { clinicId: req.clinicId }
    if (req.user.role === 'patient') filter.patientId = req.user._id
    if (req.user.role === 'doctor') filter.doctorId = (await Doctor.findOne({ clinicId: req.clinicId, userId: req.user._id }))?._id ?? null
    const page = await paginate(req, Appointment, filter)
    const now = new Date()
    res.json({ ...page, items: page.items.map((a) => ({ ...a.toObject(), ...(a.status === 'held' && a.holdExpiresAt <= now && { status: 'expired' }) })) })
  })
}
