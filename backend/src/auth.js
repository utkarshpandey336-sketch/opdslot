import jwt from 'jsonwebtoken'
import { config } from './config.js'
import { User } from './models.js'

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status }
}

const cookie = { httpOnly: true, sameSite: 'lax', secure: config.prod, path: '/' }

export function signIn(res, user) {
  const token = jwt.sign({ sub: String(user._id), role: user.role, clinicId: String(user.clinicId) },
    config.jwtSecret, { expiresIn: '1d' })
  res.cookie('session', token, { ...cookie, maxAge: 86400000 })
}
export const signOut = (res) => res.clearCookie('session', cookie)

export async function requireAuth(req, res, next) {
  let claims
  try {
    claims = jwt.verify(req.cookies.session, config.jwtSecret, { algorithms: ['HS256'] })
  } catch {
    throw new HttpError(401, 'Please sign in')
  }
  const user = await User.findById(claims.sub)
  if (!user?.active || user.role !== claims.role) throw new HttpError(401, 'Please sign in')
  req.user = user
  next()
}

export const requireRole = (...roles) => (req, res, next) => {
  if (!roles.includes(req.user.role)) throw new HttpError(403, 'Not allowed for your role')
  next()
}

// The only source of tenant identity. Request body and query are never consulted.
export function requireTenant(req, res, next) {
  req.clinicId = req.user.clinicId
  next()
}
