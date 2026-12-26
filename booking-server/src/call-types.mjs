/**
 * Kinds of call a visitor can book. `intro` is the default, and is assumed for bookings saved before types existed.
 * Length: `intro` uses MEETING_MINUTES, `audit` uses AUDIT_MINUTES.
 */
export const DEFAULT_CALL_TYPE = 'intro';

const LABELS = { intro: 'discovery call', audit: 'AI security audit' };

/** @param {unknown} value */
export function isCallType(value) {
  return typeof value === 'string' && Object.hasOwn(LABELS, value);
}

/** Unknown or missing values become the default type, so old records still load. @param {unknown} value */
export function callType(value) {
  return isCallType(value) ? /** @type {'intro' | 'audit'} */ (value) : DEFAULT_CALL_TYPE;
}

/** For use inside a sentence: "discovery call", "AI security audit". @param {unknown} type */
export function callLabel(type) {
  return LABELS[callType(type)];
}

/** For the start of a title: "Discovery call", "AI security audit". @param {unknown} type */
export function callTitle(type) {
  const label = callLabel(type);
  return label[0].toUpperCase() + label.slice(1);
}

/** The availability settings with the length of this type of call. @param {any} availability @param {unknown} type */
export function availabilityFor(availability, type) {
  return callType(type) === 'audit' ? { ...availability, meetingMinutes: availability.auditMinutes } : availability;
}
