import 'dotenv/config'

const env = process.env
export const config = {
  port: env.PORT || 4000,
  mongoUri: env.MONGODB_URI || 'mongodb://127.0.0.1:27017/opdslot',
  jwtSecret: env.JWT_SECRET || '',
  origin: env.CLIENT_ORIGIN || 'http://localhost:5173',
  prod: env.NODE_ENV === 'production',
  demo: env.DEMO_MODE === 'true',
  seedPassword: env.SEED_PASSWORD || 'Demo@12345'
}
if (config.jwtSecret.length < 32) throw new Error('JWT_SECRET must be at least 32 characters')
if (config.prod && config.jwtSecret.startsWith('dev-only')) throw new Error('Set a real JWT_SECRET')
