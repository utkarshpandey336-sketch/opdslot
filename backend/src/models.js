import mongoose from 'mongoose'
const { Schema, model } = mongoose
const ref = (name) => ({ type: Schema.Types.ObjectId, ref: name, required: true })
const text = { type: String, required: true, trim: true }
const opts = { timestamps: true }

export const ROLES = ['clinic_owner', 'receptionist', 'doctor', 'patient']

export const Clinic = model('Clinic', new Schema({
  name: text,
  slug: { ...text, lowercase: true, unique: true },
  timezone: { type: String, default: 'Asia/Kolkata' },
  city: String,
  address: String,
  tagline: String,
  hoursLabel: { type: String, default: '09:00 – 17:00 IST' },
  accentColor: String
}, opts))

const user = new Schema({
  clinicId: ref('Clinic'),
  name: text,
  email: { ...text, lowercase: true, unique: true },
  passwordHash: { type: String, required: true, select: false },
  role: { type: String, enum: ROLES, required: true },
  active: { type: Boolean, default: true }
}, opts)
user.index({ clinicId: 1, role: 1 })
export const User = model('User', user)

const doctor = new Schema({
  clinicId: ref('Clinic'),
  userId: { ...ref('User'), unique: true },
  speciality: text,
  specialty: String,
  qualification: String,
  experienceYears: Number,
  bio: String,
  room: String,
  photoUrl: { type: String, default: '' },
  feePaise: { type: Number, required: true, min: 0, validate: Number.isInteger },
  slotMinutes: { type: Number, default: 15, min: 5 },
  available: { type: Boolean, default: true },
  workingHours: { start: { type: String, default: '09:00' }, end: { type: String, default: '17:00' } }
}, opts)
doctor.index({ clinicId: 1 })
export const Doctor = model('Doctor', doctor)

const audit = new Schema({
  clinicId: ref('Clinic'),
  actorId: { type: Schema.Types.ObjectId, ref: 'User' },
  role: String,
  action: String,
  targetId: Schema.Types.ObjectId,
  meta: Object
}, { timestamps: { createdAt: true, updatedAt: false } })
audit.index({ clinicId: 1, createdAt: -1 })
export const AuditLog = model('AuditLog', audit)

const appt = new Schema({
  clinicId: ref('Clinic'),
  doctorId: ref('Doctor'),
  createdBy: ref('User'),
  patientId: { type: Schema.Types.ObjectId, ref: 'User' },
  patientName: { ...text, maxlength: 80 },
  type: { type: String, enum: ['scheduled', 'walk_in'], required: true },
  slotStart: Date,
  status: { type: String, enum: ['held', 'confirmed', 'cancelled', 'expired'], required: true },
  holdExpiresAt: Date,
  cancelledAt: Date,
  amountPaise: { type: Number, required: true },
  paymentStatus: { type: String, enum: ['unpaid', 'paid', 'refund_pending', 'refunded', 'refund_failed'], default: 'unpaid' },
  visit: { type: String, enum: ['none', 'waiting', 'in_consultation', 'done'], default: 'none' },
  queueDay: String,
  tokenNumber: Number,
  requestId: { type: String, maxlength: 64 },
  holdNo: Number,
  razorpayOrderId: String,
  razorpayPaymentId: String,
  refundId: String,
  failedRefundIds: { type: [String], default: undefined },
  refundAttempt: { type: Number, default: 0 },
  paidAt: Date,
  slotEnd: Date,
  checkedInAt: Date,
  calledAt: Date,
  completedAt: Date,
  refundedAt: Date
}, opts)
appt.index({ clinicId: 1, patientId: 1, holdNo: 1 },
  { unique: true, partialFilterExpression: { status: 'held', patientId: { $type: 'objectId' }, holdNo: { $type: 'number' } } })
for (const field of ['razorpayOrderId', 'razorpayPaymentId']) {
  appt.index({ [field]: 1 }, { unique: true, partialFilterExpression: { [field]: { $type: 'string' } } })
}
appt.index({ clinicId: 1, doctorId: 1, slotStart: 1 },
  { unique: true, partialFilterExpression: { status: { $in: ['held', 'confirmed'] }, slotStart: { $type: 'date' } } })
appt.index({ clinicId: 1, requestId: 1 }, { unique: true, partialFilterExpression: { requestId: { $type: 'string' } } })
appt.index({ clinicId: 1, patientId: 1, createdAt: -1 })
appt.index({ clinicId: 1, createdAt: -1 })
appt.index({ clinicId: 1, doctorId: 1, queueDay: 1, visit: 1, tokenNumber: 1 })
appt.index({ clinicId: 1, doctorId: 1, queueDay: 1, tokenNumber: 1 }, { unique: true, partialFilterExpression: { tokenNumber: { $type: 'number' } } })
appt.index({ clinicId: 1, doctorId: 1, queueDay: 1 }, { unique: true, partialFilterExpression: { visit: 'in_consultation' } })
appt.index({ clinicId: 1, queueDay: 1 })
export const Appointment = model('Appointment', appt)

const counter = new Schema({ clinicId: ref('Clinic'), doctorId: ref('Doctor'), queueDay: String, seq: Number })
counter.index({ clinicId: 1, doctorId: 1, queueDay: 1 }, { unique: true })
export const Counter = model('Counter', counter)

export const WebhookEvent = model('WebhookEvent', new Schema({
  eventId: { type: String, required: true, unique: true },
  type: String,
  clinicId: Schema.Types.ObjectId,
  appointmentId: Schema.Types.ObjectId,
  processedAt: Date
}, opts))

const queueState = new Schema({ clinicId: ref('Clinic'), doctorId: ref('Doctor'), queueDay: String, delayMinutes: { type: Number, default: 0 }, requestIds: [String] })
queueState.index({ clinicId: 1, doctorId: 1, queueDay: 1 }, { unique: true })
export const QueueState = model('QueueState', queueState)

export const initIndexes = () => Promise.all([Clinic, User, Doctor, AuditLog, Appointment, Counter, WebhookEvent, QueueState].map((m) => m.init()))
