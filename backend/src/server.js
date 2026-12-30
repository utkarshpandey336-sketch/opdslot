import mongoose from 'mongoose'
import { config } from './config.js'
import { initIndexes } from './models.js'
import { app } from './app.js'

await mongoose.connect(config.mongoUri)
await initIndexes()
app.listen(config.port, () => console.log(`OPDSlot API on ${config.port}`))
