import { Clinic, User, Doctor, Appointment, Counter, QueueState } from './models.js'
import { HttpError, requireRole } from './auth.js'
import { localParts } from './time.js'

// Streams and locks live in this process: correct for ONE backend instance only
const streams = new Map()
const inflight = new Map()
export async function once(key, fn) {
  while (inflight.has(key)) await inflight.get(key).catch(() => {})
  const run = fn()
  inflight.set(key, run)
  try { return await run } finally { inflight.delete(key) }
}
export const publish = (clinicId) => streams.get(String(clinicId))?.forEach((c) => c.res.write('event: queue\ndata: {}\n\n'))
export const closeUser = (userId) => streams.forEach((set) => set.forEach((c) => c.userId === String(userId) && c.res.end()))
export const nextToken = async (clinicId, doctorId, queueDay) =>
  (await Counter.findOneAndUpdate({ clinicId, doctorId, queueDay }, { $inc: { seq: 1 } }, { upsert: true, returnDocument: 'after' })).seq

const today = async (clinicId) => localParts(new Date(), (await Clinic.findById(clinicId)).timezone).day
const later = (from, minutes) => new Date(new Date(from).getTime() + minutes * 60000)
const noOverride = (req) => { if (req.query.clinicId !== undefined) throw new HttpError(400, 'clinicId is not accepted') }

async function view(req, doctor, day) {
  const scope = { clinicId: req.clinicId, doctorId: doctor._id, queueDay: day }
  const [list, state, recent] = await Promise.all([
    Appointment.find({ ...scope, status: 'confirmed' }).sort({ tokenNumber: 1, slotStart: 1 }).limit(200),
    QueueState.findOne(scope),
    Appointment.find({ ...scope, visit: 'done' }).sort({ completedAt: -1 }).limit(5)
  ])
  const spent = recent.map((a) => (a.completedAt - a.calledAt) / 60000).filter((m) => m > 0)
  const average = spent.length ? spent.reduce((x, y) => x + y) / spent.length : doctor.slotMinutes
  const delay = state?.delayMinutes ?? 0
  const current = list.find((a) => a.visit === 'in_consultation')
  const remaining = current ? Math.max(0, average - (Date.now() - current.calledAt) / 60000) : 0
  let ahead = 0
  const rows = list.filter((a) => a.visit !== 'done').map((a) => {
    const row = { id: a._id, patientId: a.patientId, patientName: a.patientName, type: a.type, tokenNumber: a.tokenNumber, visit: a.visit, slotStart: a.slotStart }
    if (a.visit === 'waiting') {
      row.peopleAhead = ahead + (current ? 1 : 0)
      row.etaAt = later(Date.now(), remaining + ahead++ * average + delay)
    } else if (a.visit === 'none' && a.slotStart) row.etaAt = later(a.slotStart, delay)
    return row
  })
  const base = { doctorId: doctor._id, doctorName: doctor.userId.name, delayMinutes: delay, currentToken: current?.tokenNumber ?? null }
  if (req.user.role !== 'patient') return { ...base, rows }
  // Patients: their own progress only, with no names or ids of anyone
  const mine = rows.filter((r) => r.patientId?.equals(req.user._id))
    .map(({ tokenNumber, visit, peopleAhead, etaAt }) => ({ tokenNumber, visit, peopleAhead, etaAt }))
  return mine.length ? { ...base, mine } : null
}

export function mountQueue(api, { audit, str }) {
  const desk = requireRole('clinic_owner', 'receptionist')
  const staff = requireRole('clinic_owner', 'receptionist', 'doctor')
  async function ownDoctor(req, id) {
    const doctor = await Doctor.findOne({ _id: id, clinicId: req.clinicId })
    if (!doctor) throw new HttpError(404, 'Doctor not found')
    if (req.user.role === 'doctor' && !doctor.userId.equals(req.user._id)) throw new HttpError(403, 'Not your queue')
    return doctor
  }

  api.get('/queue', async (req, res) => {
    noOverride(req)
    const filter = { clinicId: req.clinicId, ...(req.user.role === 'doctor' && { userId: req.user._id }) }
    const doctors = await Doctor.find(filter).limit(50).populate('userId', 'name')
    const day = await today(req.clinicId)
    res.json({ day, doctors: (await Promise.all(doctors.map((d) => view(req, d, day)))).filter(Boolean) })
  })

  api.get('/queue/stream', (req, res) => {
    noOverride(req)
    res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' })
    res.flushHeaders()
    res.write('retry: 3000\n: connected\n\n')
    const key = String(req.clinicId)
    const client = { res, userId: String(req.user._id) }
    const set = streams.get(key) ?? streams.set(key, new Set()).get(key)
    set.add(client)
    const beat = setInterval(async () => {
      if (await User.exists({ _id: client.userId, active: true }).catch(() => true)) res.write(': ping\n\n')
      else res.end()
    }, 15000)
    res.on('close', () => {
      clearInterval(beat)
      set.delete(client)
      if (!set.size && streams.get(key) === set) streams.delete(key)
    })
  })

  // Lock is in memory and only prevents skipped numbers. The conditional update and unique index are the real guard.
  api.post('/appointments/:id/check-in', desk, async (req, res) => {
    const scope = { _id: req.params.id, clinicId: req.clinicId }
    const result = await once(`checkin:${req.params.id}`, async () => {
      const a = await Appointment.findOne(scope)
      if (!a) throw new HttpError(404, 'Appointment not found')
      if (a.status === 'confirmed' && a.visit !== 'none') return a
      if (a.status !== 'confirmed' || a.queueDay !== await today(req.clinicId)) throw new HttpError(409, "Only today's confirmed bookings can check in")
      const tokenNumber = await nextToken(req.clinicId, a.doctorId, a.queueDay)
      const done = await Appointment.findOneAndUpdate({ ...scope, status: 'confirmed', visit: 'none' },
        { visit: 'waiting', tokenNumber, checkedInAt: new Date() }, { returnDocument: 'after' })
      if (!done) throw new HttpError(409, 'Booking changed, refresh and retry')
      await audit(req, 'visit.checked_in', done._id, { tokenNumber })
      return done
    })
    res.json(result)
  })

  api.post('/queue/:doctorId/call-next', staff, async (req, res) => {
    const doctor = await ownDoctor(req, req.params.doctorId)
    let next
    try {
      next = await Appointment.findOneAndUpdate(
        { clinicId: req.clinicId, doctorId: doctor._id, queueDay: await today(req.clinicId), status: 'confirmed', visit: 'waiting' },
        { visit: 'in_consultation', calledAt: new Date() }, { sort: { tokenNumber: 1 }, returnDocument: 'after' })
    } catch (error) {
      if (error.code === 11000) throw new HttpError(409, 'Finish the current patient first')
      throw error
    }
    if (!next) throw new HttpError(404, 'No one is waiting')
    await audit(req, 'visit.called', next._id, { tokenNumber: next.tokenNumber })
    res.json(next)
  })

  api.post('/appointments/:id/complete', staff, async (req, res) => {
    const scope = { _id: req.params.id, clinicId: req.clinicId }
    const a = await Appointment.findOne(scope)
    if (!a) throw new HttpError(404, 'Appointment not found')
    await ownDoctor(req, a.doctorId)
    const done = await Appointment.findOneAndUpdate({ ...scope, visit: 'in_consultation' }, { visit: 'done', completedAt: new Date() }, { returnDocument: 'after' })
    if (done) await audit(req, 'visit.completed', done._id)
    const latest = done ?? await Appointment.findOne(scope)
    if (latest.visit !== 'done') throw new HttpError(409, 'Patient is not in consultation')
    res.json(latest)
  })

  api.post('/queue/:doctorId/delay', staff, async (req, res) => {
    const doctor = await ownDoctor(req, req.params.doctorId)
    const requestId = str(req.body?.requestId, 'requestId')
    if (requestId.length > 64 || (req.body.minutes ?? 15) !== 15) throw new HttpError(400, 'Delay is fixed at 15 minutes')
    const scope = { clinicId: req.clinicId, doctorId: doctor._id, queueDay: await today(req.clinicId) }
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const state = await QueueState.findOneAndUpdate({ ...scope, requestIds: { $ne: requestId }, delayMinutes: { $lt: 120 } },
          { $inc: { delayMinutes: 15 }, $push: { requestIds: requestId } }, { upsert: true, returnDocument: 'after' })
        await audit(req, 'queue.delayed', doctor._id, { minutes: 15 })
        return res.json({ delayMinutes: state.delayMinutes })
      } catch (error) {
        if (error.code !== 11000) throw error
        // Replay, cap reached, or a parallel first insert
        const state = await QueueState.findOne(scope)
        if (state?.requestIds.includes(requestId)) return res.json({ delayMinutes: state.delayMinutes })
        if (state?.delayMinutes >= 120) throw new HttpError(409, 'Delay limit is 120 minutes')
      }
    }
    throw new HttpError(409, 'Busy, try again')
  })
}
