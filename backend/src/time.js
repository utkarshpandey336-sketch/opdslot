export function localParts(date, timeZone) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit'
  }).formatToParts(date).map((x) => [x.type, x.value]))
  return { day: `${p.year}-${p.month}-${p.day}`, minutes: Number(p.hour) * 60 + Number(p.minute) }
}
export const toMinutes = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3))
// UTC instant for a wall-clock minute of a day in the given zone
export function zonedDate(day, minutes, timeZone) {
  const guess = Date.parse(`${day}T00:00:00Z`) + minutes * 60000
  const seen = localParts(new Date(guess), timeZone)
  const offset = Date.parse(`${seen.day}T00:00:00Z`) + seen.minutes * 60000 - guess
  return new Date(guess - offset)
}
