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
// Phase 4 renamed tokenNo
await mongoose.connection.collection('appointments').updateMany({ tokenNo: { $exists: true } }, { $rename: { tokenNo: 'tokenNumber' } })
const passwordHash = await bcrypt.hash(config.seedPassword, 10)
const upsert = (Model, filter, data) =>
  Model.findOneAndUpdate(filter, { $setOnInsert: data }, { upsert: true, returnDocument: 'after' })

for (const [slug, name] of [['sunrise', 'Sunrise Clinic'], ['lakeview', 'Lakeview Clinic']]) {
  const clinic = await upsert(Clinic, { slug }, { name })
  for (const [prefix, role, label] of [['owner', 'clinic_owner', 'Owner'], ['reception', 'receptionist', 'Reception'],
    ['doctor', 'doctor', 'Dr.'], ['patient', 'patient', 'Patient']]) {
    const email = `${prefix}@${slug}.demo`
    const user = await upsert(User, { email }, { name: `${label} ${name.split(' ')[0]}`, role, clinicId: clinic._id, passwordHash })
    if (role === 'doctor') {
      await upsert(Doctor, { userId: user._id }, { clinicId: clinic._id, speciality: 'General physician', feePaise: 50000 })
    }
  }
}
console.log('Seeded 2 clinics')
await mongoose.disconnect()
