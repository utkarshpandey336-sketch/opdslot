import express from 'express'
import cors from 'cors'
import cookieParser from 'cookie-parser'
import { rateLimit } from 'express-rate-limit'
import bcrypt from 'bcrypt'
import validator from 'validator'
import mongoose from 'mongoose'
import { config } from './config.js'
import { Clinic, User, Doctor, AuditLog } from './models.js'
import { once, publish, closeUser, mountQueue } from './queue.js'
import { mountAnalytics } from './analytics.js'
import { webhook, mountPayments } from './payments.js'
import { mountAppointments } from './appointments.js'
import { HttpError, signIn, signOut, requireAuth, requireRole, requireTenant } from './auth.js'

export const app = express()
if (config.prod) app.set('trust proxy', 1)
app.use(cors({ origin: config.origin, credentials: true }))
app.post('/api/payments/webhook', express.raw({ type: 'application/json' }), webhook)
app.use(express.json({ limit: '20kb' }))
app.use(cookieParser())
app.use((req, res, next) => {
  const { origin } = req.headers
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && origin && origin !== config.origin) {
    throw new HttpError(403, 'Origin not allowed')
  }
  next()
})

const limit = rateLimit({ windowMs: 15 * 60000, limit: 30, message: { message: 'Too many attempts. Try again later.' } })

function str(value, field, min = 1) {
  if (typeof value !== 'string' || value.trim().length < min) throw new HttpError(400, `Invalid ${field}`)
  return value.trim()
}
function newAccount(body) {
  const email = str(body.email, 'email').toLowerCase()
  if (!validator.isEmail(email)) throw new HttpError(400, 'Invalid email')
  const password = str(body.password, 'password', 8)
  if (Buffer.byteLength(password) > 72) throw new HttpError(400, 'Password is too long')
  return { email, password, name: str(body.name, 'name') }
}
const createUser = async ({ password, ...data }) =>
  User.create({ ...data, passwordHash: await bcrypt.hash(password, 10) })
const publicUser = (u) => ({ id: u._id, name: u.name, email: u.email, role: u.role, clinicId: u.clinicId, active: u.active })
const audit = (req, action, targetId, meta) =>
  AuditLog.create({ clinicId: req.clinicId, actorId: req.user._id, role: req.user.role, action, targetId, meta })

async function paginate(req, model, filter, sort = { createdAt: -1, _id: -1 }, populate) {
  const page = Math.max(parseInt(req.query.page) || 1, 1)
  const size = Math.min(Math.max(parseInt(req.query.limit) || 20, 1), 50)
  const query = model.find(filter).sort(sort).skip((page - 1) * size).limit(size)
  if (populate) query.populate(populate)
  const [items, total] = await Promise.all([query, model.countDocuments(filter)])
  return { items, total, page, limit: size }
}

app.get('/api/health', (req, res) => res.json({ ok: true }))
app.get('/api/config', (req, res) => res.json({ demo: config.demo, payments: config.paymentsMode }))

app.post('/api/auth/register', limit, async (req, res) => {
  const body = req.body ?? {}
  const account = newAccount(body)
  const clinic = await Clinic.findOne({ slug: str(body.clinicSlug, 'clinic').toLowerCase() })
  if (!clinic) throw new HttpError(404, 'Clinic not found')
  const user = await createUser({ ...account, role: 'patient', clinicId: clinic._id })
  signIn(res, user)
  res.status(201).json({ user: publicUser(user) })
})

app.post('/api/auth/login', limit, async (req, res) => {
  const body = req.body ?? {}
  const email = str(body.email, 'email').toLowerCase()
  const password = str(body.password, 'password')
  const user = await User.findOne({ email }).select('+passwordHash')
  if (!user?.active || !(await bcrypt.compare(password, user.passwordHash))) {
    throw new HttpError(401, 'Wrong email or password')
  }
  signIn(res, user)
  res.json({ user: publicUser(user) })
})

const demoEmails = { clinic_owner: 'owner', receptionist: 'reception', doctor: 'doctor', patient: 'patient' }
app.post('/api/auth/demo', limit, async (req, res) => {
  if (!config.demo) throw new HttpError(404, 'Not found')
  const role = str((req.body ?? {}).role, 'role')
  if (!Object.hasOwn(demoEmails, role)) throw new HttpError(400, 'Invalid role')
  const user = await User.findOne({ email: `${demoEmails[role]}@sunrise.demo`, active: true })
  if (!user) throw new HttpError(404, 'Demo account is not seeded')
  signIn(res, user)
  res.json({ user: publicUser(user) })
})

app.post('/api/auth/logout', (req, res) => { signOut(res); res.status(204).end() })

// Public, read-only directory: every field is picked by name
const header = (c) => ({ slug: c.slug, name: c.name, city: c.city, address: c.address, tagline: c.tagline, hoursLabel: c.hoursLabel, accentColor: c.accentColor })
async function directory(clinicId) {
  const doctors = await Doctor.find({ clinicId }).sort({ createdAt: 1, _id: 1 }).limit(50).populate({ path: 'userId', select: 'name active' })
  return doctors.filter((d) => d.userId?.active).map((d) => ({
    _id: d._id, name: d.userId.name, specialty: d.specialty || d.speciality, qualification: d.qualification,
    experienceYears: d.experienceYears, bio: d.bio, room: d.room, photoUrl: d.photoUrl,
    consultationFeePaise: d.feePaise, slotMinutes: d.slotMinutes, available: d.available
  }))
}
app.get('/api/public/clinics', async (req, res) => {
  const clinics = await Clinic.find().sort({ createdAt: 1, _id: 1 }).limit(50)
  res.json({ items: await Promise.all(clinics.map(async (c) => {
    const list = await directory(c._id)
    const fees = list.map((d) => d.consultationFeePaise)
    return { ...header(c), doctorCount: list.length, specialties: [...new Set(list.map((d) => d.specialty))],
      feeMinPaise: fees.length ? Math.min(...fees) : null, feeMaxPaise: fees.length ? Math.max(...fees) : null }
  })) })
})
app.get('/api/public/clinics/:slug/doctors', async (req, res) => {
  const clinic = await Clinic.findOne({ slug: String(req.params.slug).toLowerCase() })
  if (!clinic) throw new HttpError(404, 'Clinic not found')
  res.json({ clinic: header(clinic), items: await directory(clinic._id) })
})

const api = express.Router()
api.use(requireAuth, requireTenant)
const owner = requireRole('clinic_owner')
// Every successful write tells this clinic's screens to refetch
api.use((req, res, next) => {
  if (req.method !== 'GET') res.on('finish', () => res.statusCode < 300 && publish(req.clinicId))
  next()
})

api.get('/me', async (req, res) => {
  const clinic = await Clinic.findById(req.clinicId)
  res.json({ user: publicUser(req.user), clinic: { name: clinic.name, slug: clinic.slug } })
})

api.get('/doctors', async (req, res) => {
  res.json(await paginate(req, Doctor, { clinicId: req.clinicId }, { createdAt: 1, _id: 1 }, { path: 'userId', select: 'name' }))
})
api.get('/doctors/:id', async (req, res) => {
  const found = await Doctor.findOne({ _id: req.params.id, clinicId: req.clinicId }).populate('userId', 'name')
  if (!found) throw new HttpError(404, 'Doctor not found')
  res.json(found)
})
api.patch('/doctors/:id/availability', requireRole('clinic_owner', 'receptionist', 'doctor'), async (req, res) => {
  const { available } = req.body ?? {}
  if (typeof available !== 'boolean') throw new HttpError(400, 'available must be true or false')
  const filter = { _id: req.params.id, clinicId: req.clinicId }
  if (req.user.role === 'doctor') filter.userId = req.user._id
  const changed = await Doctor.findOneAndUpdate({ ...filter, available: !available }, { available }, { returnDocument: 'after' })
  if (changed) await audit(req, 'doctor.availability_changed', changed._id, { available })
  else if (!(await Doctor.exists(filter))) throw new HttpError(404, 'Doctor not found')
  res.json({ available })
})

api.get('/staff', owner, async (req, res) => {
  const page = await paginate(req, User, { clinicId: req.clinicId, role: { $ne: 'patient' } })
  res.json({ ...page, items: page.items.map(publicUser) })
})
api.post('/staff', owner, async (req, res) => {
  const body = req.body ?? {}
  const account = newAccount(body)
  const role = str(body.role, 'role')
  if (!['clinic_owner', 'receptionist', 'doctor'].includes(role)) throw new HttpError(400, 'Invalid staff role')
  let profile
  if (role === 'doctor') {
    profile = { speciality: str(body.speciality, 'speciality'), feePaise: body.feePaise }
    if (!Number.isInteger(profile.feePaise) || profile.feePaise < 0) throw new HttpError(400, 'Invalid feePaise')
  }
  const user = await createUser({ ...account, role, clinicId: req.clinicId })
  if (profile) {
    try {
      await Doctor.create({ ...profile, userId: user._id, clinicId: req.clinicId })
    } catch (error) {
      await user.deleteOne()
      throw error
    }
  }
  await audit(req, 'staff.created', user._id, { role })
  res.status(201).json({ user: publicUser(user) })
})
api.patch('/staff/:id/deactivate', owner, async (req, res) => {
  if (req.params.id.toLowerCase() === String(req.user._id)) throw new HttpError(400, 'You cannot deactivate yourself')
  const filter = { _id: req.params.id, clinicId: req.clinicId, role: { $in: ['clinic_owner', 'receptionist', 'doctor'] } }
  // Serialised per clinic so two owners cannot deactivate each other at once (single instance)
  await once(`deactivate:${req.clinicId}`, async () => {
    if (!(await User.exists({ _id: req.user._id, active: true }))) throw new HttpError(401, 'Please sign in')
    const user = await User.findOneAndUpdate({ ...filter, active: true }, { active: false }, { returnDocument: 'after' })
    if (user) {
      await Doctor.updateOne({ userId: user._id, clinicId: req.clinicId }, { available: false })
      closeUser(user._id)
      await audit(req, 'user.deactivated', user._id, { role: user.role })
    } else if (!(await User.exists(filter))) {
      throw new HttpError(404, 'Staff member not found')
    }
  })
  res.json({ active: false })
})

api.get('/audit', owner, async (req, res) => {
  res.json(await paginate(req, AuditLog, { clinicId: req.clinicId }, undefined, { path: 'actorId', select: 'name' }))
})

mountAppointments(api, { paginate, audit, str })
mountPayments(api, { audit })
mountQueue(api, { audit, str })
mountAnalytics(api)

app.use('/api', api)
app.use((req, res) => res.status(404).json({ message: 'Not found' }))

app.use((error, req, res, next) => {
  if (res.headersSent) return next(error)
  if (error.code === 11000) return res.status(409).json({ message: 'That record already exists' })
  if (error instanceof mongoose.Error.CastError) return res.status(404).json({ message: 'Not found' })
  if (error instanceof mongoose.Error.ValidationError) return res.status(400).json({ message: 'Invalid input' })
  const status = error.status || 500
  if (status >= 500) console.error(error)
  res.status(status).json({ message: status >= 500 ? 'Something went wrong' : error.message })
})
