import 'dotenv/config'

const env = process.env
export const config = {
  port: env.PORT || 4000,
  mongoUri: env.MONGODB_URI || 'mongodb://127.0.0.1:27017/opdslot',
  jwtSecret: env.JWT_SECRET || '',
  origin: env.CLIENT_ORIGIN || 'http://localhost:5173',
  prod: env.NODE_ENV === 'production',
  paymentsMode: env.PAYMENTS_MODE || 'mock',
  keyId: env.RAZORPAY_KEY_ID,
  keySecret: env.RAZORPAY_KEY_SECRET,
  webhookSecret: env.RAZORPAY_WEBHOOK_SECRET || ((env.PAYMENTS_MODE || 'mock') === 'mock' ? 'mock-webhook-secret' : ''),
  demo: env.DEMO_MODE === 'true',
  seedPassword: env.SEED_PASSWORD || 'Demo@12345'
}
if (config.jwtSecret.length < 32) throw new Error('JWT_SECRET must be at least 32 characters')
if (config.prod && config.jwtSecret.startsWith('dev-only')) throw new Error('Set a real JWT_SECRET')
if (!['mock', 'razorpay'].includes(config.paymentsMode)) throw new Error('PAYMENTS_MODE must be mock or razorpay')
if (config.prod && config.paymentsMode === 'mock') throw new Error('Mock payments are not allowed in production')
if (config.paymentsMode === 'razorpay' && !(config.keyId && config.keySecret && config.webhookSecret)) throw new Error('Razorpay keys are missing')
