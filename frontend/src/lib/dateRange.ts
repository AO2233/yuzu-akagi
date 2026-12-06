import { addDays, startOfDay } from 'date-fns'

// Local-day ranges for the History filter: `from` is the start of the first
// day, `to` the start of the day after the last (so the last day counts).

/** Days `first..last` (inclusive) as the filter stores them. */
export function toFilter(first: Date | null, last: Date | null): { from?: string; to?: string } {
  return {
    from: first ? startOfDay(first).toISOString() : undefined,
    to: last ? addDays(startOfDay(last), 1).toISOString() : undefined,
  }
}

/** The filter's range as the days it covers (inclusive). */
export function fromFilter(from?: string, to?: string): { first: Date | null; last: Date | null } {
  return {
    first: from ? startOfDay(new Date(from)) : null,
    last: to ? startOfDay(new Date(new Date(to).getTime() - 1)) : null,
  }
}
