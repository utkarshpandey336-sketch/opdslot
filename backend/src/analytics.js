import mongoose from 'mongoose'
import { Appointment } from './models.js'
import { HttpError, requireRole } from './auth.js'

const isDay = (d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d)) && new Date(d).toISOString().startsWith(d)

export function mountAnalytics(api) {
  api.get('/analytics', requireRole('clinic_owner'), async (req, res) => {
    const ago = (days) => new Date(Date.now() - days * 86400000).toISOString().slice(0, 10)
    const { from = ago(30), to = ago(-30) } = req.query
    if (!isDay(from) || !isDay(to) || from > to || Date.parse(to) - Date.parse(from) > 92 * 86400000) {
      throw new HttpError(400, 'Use from and to as YYYY-MM-DD, at most 92 days apart')
    }
    const slotEnd = { $ifNull: ['$slotEnd', { $dateAdd: { startDate: '$slotStart', unit: 'minute', amount: 15 } }] }
    const [r] = await Appointment.aggregate([
      { $match: { clinicId: new mongoose.Types.ObjectId(String(req.clinicId)), queueDay: { $gte: from, $lte: to } } },
      { $facet: {
        money: [{ $match: { paymentStatus: { $ne: 'unpaid' } } }, { $group: { _id: '$paymentStatus', paise: { $sum: '$amountPaise' }, count: { $sum: 1 } } }],
        // Includes unpaid walk-ins
        dueDesk: [{ $match: { status: 'confirmed', paymentStatus: 'unpaid' } }, { $group: { _id: null, paise: { $sum: '$amountPaise' } } }],
        daily: [{ $match: { status: 'confirmed' } }, { $group: { _id: '$queueDay', count: { $sum: 1 } } }, { $sort: { _id: 1 } }],
        noShow: [{ $match: { type: 'scheduled', status: 'confirmed', $expr: { $lt: [slotEnd, '$$NOW'] } } },
          { $group: { _id: null, eligible: { $sum: 1 }, missed: { $sum: { $cond: [{ $eq: ['$visit', 'none'] }, 1, 0] } } } }],
        wait: [{ $match: { type: 'scheduled', calledAt: { $type: 'date' } } },
          { $group: { _id: null, minutes: { $avg: { $max: [0, { $divide: [{ $subtract: ['$calledAt', '$slotStart'] }, 60000] }] } } } }]
      } }
    ])
    const money = Object.fromEntries(r.money.map((m) => [m._id, m.paise]))
    res.json({
      from, to,
      collectedPaise: money.paid ?? 0, refundedPaise: money.refunded ?? 0,
      refundPendingPaise: money.refund_pending ?? 0, refundFailedPaise: money.refund_failed ?? 0,
      dueDeskPaise: r.dueDesk[0]?.paise ?? 0, daily: r.daily,
      noShow: { eligible: r.noShow[0]?.eligible ?? 0, missed: r.noShow[0]?.missed ?? 0 },
      avgWaitMinutes: r.wait[0]?.minutes ?? null
    })
  })
}
