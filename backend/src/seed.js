import mongoose from 'mongoose'
import bcrypt from 'bcrypt'
import { config } from './config.js'
import { Clinic, User, Doctor, initIndexes } from './models.js'

if (config.prod && process.env.ALLOW_PROD_SEED !== 'true') {
  console.error('Refusing to seed in production. Set ALLOW_PROD_SEED=true to override.')
  process.exit(1)
}
await mongoose.connect(config.mongoUri)
await initIndexes()
await mongoose.connection.collection('appointments').updateMany({ tokenNo: { $exists: true } }, { $rename: { tokenNo: 'tokenNumber' } })
const passwordHash = await bcrypt.hash(config.seedPassword, 10)
// $set refreshes showcase data; $setOnInsert never overwrites passwords, roles or availability
const upsert = (Model, filter, $set, $setOnInsert = {}) =>
  Model.findOneAndUpdate(filter, { $set, $setOnInsert }, { upsert: true, returnDocument: 'after' })

// [name, specialty, qualification, years, fee in rupees, optional photo path]. The first is the demo doctor.
const clinics = [
  ['sunrise', 'Sunrise Clinic', 'Lucknow', 'Gomti Nagar', 'Everyday care, without the long wait', '#0f766e', [
    ['Dr. Ananya Sharma', 'General Medicine', 'MBBS, MD', 9, 500], ['Dr. Rohit Verma', 'Dermatology', 'MBBS, MD', 7, 700],
    ['Dr. Priya Nair', 'Pediatrics', 'MBBS, DCH', 11, 600], ['Dr. Arjun Mehta', 'Orthopedics', 'MBBS, MS', 13, 800],
    ['Dr. Kavita Rao', 'Gynecology', 'MBBS, MS', 15, 900], ['Dr. Sameer Khan', 'ENT', 'MBBS, MS', 6, 500], ['Dr. Neha Gupta', 'Cardiology', 'MBBS, MD, DM', 12, 1200]]],
  ['lakeview', 'Lakeview Clinic', 'Udaipur', 'Fateh Sagar Road', 'Family medicine by the lake', '#047857', [
    ['Dr. Vikram Singh', 'General Medicine', 'MBBS, MD', 10, 400], ['Dr. Meera Iyer', 'Gynecology', 'MBBS, MS', 14, 800],
    ['Dr. Aditya Joshi', 'Pediatrics', 'MBBS, MD', 8, 600], ['Dr. Sneha Kulkarni', 'Dermatology', 'MBBS, DDVL', 5, 500],
    ['Dr. Imran Qureshi', 'Orthopedics', 'MBBS, MS', 9, 700], ['Dr. Pooja Bhatt', 'ENT', 'MBBS, MS', 7, 500]]],
  ['apex-care', 'Apex Multispeciality', 'Jaipur', 'Malviya Nagar', 'Specialists under one roof', '#0e7490', [
    ['Dr. Rajesh Agarwal', 'Cardiology', 'MBBS, MD, DM', 18, 1200], ['Dr. Shreya Banerjee', 'General Medicine', 'MBBS, MD', 8, 600],
    ['Dr. Karan Malhotra', 'Orthopedics', 'MBBS, MS', 12, 900], ['Dr. Divya Menon', 'Dermatology', 'MBBS, MD', 9, 800],
    ['Dr. Suresh Pillai', 'ENT', 'MBBS, MS', 16, 700], ['Dr. Ritu Saxena', 'Gynecology', 'MBBS, MD', 13, 1000], ['Dr. Nikhil Desai', 'Pediatrics', 'MBBS, MD', 6, 600]]]
]
for (const [slug, name, city, address, tagline, accentColor, doctors] of clinics) {
  const clinic = await upsert(Clinic, { slug }, { city, address, tagline, accentColor }, { name })
  const account = (email, data, role) => upsert(User, { email }, data, { role, clinicId: clinic._id, passwordHash })
  const short = name.split(' ')[0]
  for (const [prefix, role, label] of [['owner', 'clinic_owner', 'Owner'], ['reception', 'receptionist', 'Reception'], ['patient', 'patient', 'Patient']]) {
    await account(`${prefix}@${slug}.demo`, { name: `${label} ${short}` }, role)
  }
  for (const [i, [doctorName, specialty, qualification, experienceYears, fee, photo]] of doctors.entries()) {
    const user = await account(i === 0 ? `doctor@${slug}.demo` : `doctor${i + 1}@${slug}.demo`, { name: doctorName }, 'doctor')
    await upsert(Doctor, { userId: user._id }, {
      specialty, speciality: specialty, qualification, experienceYears, feePaise: fee * 100, room: `OPD-${101 + i}`,
      bio: `${specialty} consultant with ${experienceYears} years of outpatient practice.`, ...(photo && { photoUrl: photo })
    }, { clinicId: clinic._id })
  }
}
console.log('Seeded 3 clinics')
await mongoose.disconnect()
