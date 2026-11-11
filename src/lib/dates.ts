export const NO_DEADLINE = 'No deadline stated'
export const NO_OWNER = 'Not stated'

export function startOfLocalDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate())
}

export function addDays(date: Date, days: number): Date {
  const next = new Date(date.getFullYear(), date.getMonth(), date.getDate())
  next.setDate(next.getDate() + days)
  return next
}

/** Soonest future weekday. If today is that weekday, the result is seven days ahead. */
export function comingWeekday(from: Date, weekday: number): Date {
  const day = startOfLocalDay(from)
  const delta = (weekday - day.getDay() + 7) % 7
  return addDays(day, delta === 0 ? 7 : delta)
}

export function formatLongDate(date: Date): string {
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })
}

export function localIsoDate(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function weekdayName(date: Date): string {
  return date.toLocaleDateString('en-GB', { weekday: 'long' })
}

export function meetingDateFacts(date: Date): string {
  const today = startOfLocalDay(date)
  const friday = comingWeekday(today, 5)
  const tomorrow = addDays(today, 1)
  return [
    `The meeting date is ${weekdayName(today)} ${formatLongDate(today)} (${localIsoDate(today)}).`,
    `End of day, EOD, today, and "by tonight" all mean ${formatLongDate(today)} (end of day).`,
    `Tomorrow means ${formatLongDate(tomorrow)}.`,
    `"Next Friday" and "this Friday" mean the soonest Friday after the meeting date: ${formatLongDate(friday)}.`,
    `If the speaker says "Friday next week" or "the Friday after", that is ${formatLongDate(addDays(friday, 7))}.`,
    'If no deadline was stated, the deadline field must be exactly "No deadline stated". Do not invent a date.',
    'If no owner was named, the owner field must be exactly "Not stated".',
  ].join(' ')
}
