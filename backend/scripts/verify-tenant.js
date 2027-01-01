// Needs a running API and seeded database. Uses real HTTP, like a browser would.
import assert from 'node:assert/strict'

const API = process.env.API_URL || 'http://localhost:4000'
const password = process.env.SEED_PASSWORD || 'Demo@12345'
let passed = 0
const check = (label, actual, expected) => {
  assert.deepEqual(actual, expected, label)
  passed++
  console.log(`PASS  ${label}`)
}
async function call(cookie, method, path, body) {
  const res = await fetch(API + path, {
    method,
    headers: { 'content-type': 'application/json', ...(cookie && { cookie }) },
    body: body && JSON.stringify(body)
  })
  return { status: res.status, body: await res.json().catch(() => null), cookie: res.headers.get('set-cookie')?.split(';')[0] }
}
async function login(who) {
  const res = await call(null, 'POST', '/api/auth/login', { email: `${who}.demo`, password })
  assert.equal(res.status, 200, `login ${who}: ${res.status}`)
  return res.cookie
}

const [aOwner, aDesk, aDoctor, aPatient, bOwner] = await Promise.all(
  ['owner@sunrise', 'reception@sunrise', 'doctor@sunrise', 'patient@sunrise', 'owner@lakeview'].map(login))
const snapshot = async () => ({
  staff: (await call(bOwner, 'GET', '/api/staff?limit=50')).body.items,
  doctors: (await call(bOwner, 'GET', '/api/doctors?limit=50')).body.items,
  audit: (await call(bOwner, 'GET', '/api/audit')).body.total
})
const before = await snapshot()
const bClinic = (await call(bOwner, 'GET', '/api/me')).body.user.clinicId
const aClinic = (await call(aOwner, 'GET', '/api/me')).body.user.clinicId
const bDoctor = before.doctors[0]._id
const bStaff = before.staff.find((u) => u.role === 'receptionist').id
const spoof = `clinicId=${bClinic}`

for (const [role, cookie] of [['owner', aOwner], ['receptionist', aDesk], ['doctor', aDoctor], ['patient', aPatient]]) {
  check(`A ${role} cannot read B's doctor`, (await call(cookie, 'GET', `/api/doctors/${bDoctor}?${spoof}`)).status, 404)
  const list = (await call(cookie, 'GET', `/api/doctors?${spoof}`)).body.items
  check(`A ${role} list ignores ?clinicId=B`, list.every((d) => d.clinicId === aClinic), true)
}
for (const [role, cookie] of [['owner', aOwner], ['receptionist', aDesk], ['doctor', aDoctor]]) {
  const res = await call(cookie, 'PATCH', `/api/doctors/${bDoctor}/availability?${spoof}`, { available: false, clinicId: bClinic })
  check(`A ${role} cannot change B's doctor`, res.status, 404)
}
check("A owner cannot deactivate B's staff", (await call(aOwner, 'PATCH', `/api/staff/${bStaff}/deactivate`, { clinicId: bClinic })).status, 404)
const staffList = (await call(aOwner, 'GET', `/api/staff?${spoof}`)).body.items
check('A staff list ignores ?clinicId=B', staffList.every((u) => u.clinicId === aClinic), true)
check('patient cannot change availability', (await call(aPatient, 'PATCH', `/api/doctors/${bDoctor}/availability`, { available: false })).status, 403)
check('receptionist cannot list staff', (await call(aDesk, 'GET', '/api/staff')).status, 403)
check('doctor cannot read audit log', (await call(aDoctor, 'GET', '/api/audit')).status, 403)
check('no cookie gets 401', (await call(null, 'GET', '/api/doctors')).status, 401)
check('operator-injection login rejected', (await call(null, 'POST', '/api/auth/login', { email: { $ne: null }, password })).status, 400)

// Appointment isolation, within a clinic and across clinics
const other = await call(null, 'POST', '/api/auth/register', { name: 'Other', email: `p${Date.now()}@sunrise.demo`, password, clinicSlug: 'sunrise', role: 'clinic_owner', clinicId: bClinic })
check('sign-up forces role patient', other.body.user.role, 'patient')
check('sign-up ignores a spoofed clinicId', other.body.user.clinicId, aClinic)
const selfId = (await call(aOwner, 'GET', '/api/me')).body.user.id
check('owner cannot deactivate themselves', (await call(aOwner, 'PATCH', `/api/staff/${selfId}/deactivate`)).status, 400)
const aDoc = (await call(aDoctor, 'GET', '/api/doctors')).body.items[0]
const day = new Date(Date.now() + (30 + Math.random() * 300) * 86400000).toISOString().slice(0, 10)
const booked = await call(aPatient, 'POST', '/api/appointments', { doctorId: aDoc._id, slotStart: `${day}T10:00:00+05:30` })
check('A patient books a slot', booked.status, 201)
const appt = `/api/appointments/${booked.body._id}`
check("another A patient cannot cancel it", (await call(other.cookie, 'PATCH', `${appt}/cancel`)).status, 404)
check("another A patient cannot see it", (await call(other.cookie, 'GET', '/api/appointments')).body.total, 0)
check("B owner cannot cancel it", (await call(bOwner, 'PATCH', `${appt}/cancel`)).status, 404)
check("B owner cannot confirm it", (await call(bOwner, 'PATCH', `${appt}/confirm`)).status, 404)
check('B list does not include it', (await call(bOwner, 'GET', '/api/appointments?limit=50')).body.items.some((x) => x._id === booked.body._id), false)
check('owning patient can cancel', (await call(aPatient, 'PATCH', `${appt}/cancel`)).status, 200)

const pub = await call(null, 'GET', '/api/public/clinics/lakeview/doctors')
check('public directory needs no login', pub.status, 200)
check('public directory exposes no private fields', /@|userId|clinicId|passwordHash/.test(JSON.stringify([pub.body, (await call(null, 'GET', '/api/public/clinics')).body])), false)
check("A patient cannot list B's slots", (await call(aPatient, 'GET', `/api/doctors/${bDoctor}/slots?date=${day}`)).status, 404)
check("A patient cannot book B's doctor", (await call(aPatient, 'POST', '/api/appointments', { doctorId: bDoctor, slotStart: `${day}T11:00:00+05:30` })).status, 404)

// Allowed mutations, each carrying a spoofed clinicId
const email = `temp-${Date.now()}@sunrise.demo`
const account = { name: 'Temp Desk', email, password, role: 'receptionist', clinicId: bClinic }
const created = await call(aOwner, 'POST', `/api/staff?${spoof}`, account)
check('A owner creates staff', created.status, 201)
check('body clinicId=B is ignored on create', created.body.user.clinicId, aClinic)
check('duplicate create returns 409', (await call(aOwner, 'POST', '/api/staff', account)).status, 409)
const tempCookie = await login(email.replace('.demo', ''))
const id = created.body.user.id
check('A owner deactivates that user', (await call(aOwner, 'PATCH', `/api/staff/${id}/deactivate`)).status, 200)
check('deactivated session is rejected', (await call(tempCookie, 'GET', '/api/me')).status, 401)
const doctor = (await call(aDoctor, 'GET', '/api/doctors')).body.items[0]
const path = `/api/doctors/${doctor._id}/availability`
check('A doctor changes own availability', (await call(aDoctor, 'PATCH', path, { available: !doctor.available, clinicId: bClinic })).status, 200)
await call(aDoctor, 'PATCH', path, { available: doctor.available })

const logs = (await call(aOwner, 'GET', `/api/audit?limit=50&${spoof}`)).body.items
for (const [action, target] of [['staff.created', id], ['user.deactivated', id], ['doctor.availability_changed', doctor._id]]) {
  check(`audit has ${action} under clinic A`, logs.some((l) => l.action === action && l.targetId === target && l.clinicId === aClinic), true)
}
check("B's staff, doctors and audit log are unchanged", await snapshot(), before)
console.log(`\n${passed} checks passed`)
