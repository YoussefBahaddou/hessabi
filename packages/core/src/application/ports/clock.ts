/**
 * Clock port. Types only: no runtime code, no dependency.
 *
 * Domain code never reads the system time: it receives `now` as a parameter. Use cases
 * that need the time ask a `Clock`, so that tests run on a fixed instant.
 */
export interface Clock {
  now(): Date;
}
