/// The numbers that more than one place quotes, defined once (spec 0005, AC-9).
/// The refund page, the privacy page and the cancellation policy row all read
/// these, so what a visitor is told is what the system enforces.

/// Hours before a session up to which a client gets a full refund.
export const REFUND_WINDOW_HOURS = 24;

/// Days a client's contact details are kept (spec 0002).
export const CONTACT_RETENTION_DAYS = 90;

/// Days a client's optional note is kept (spec 0002).
export const NOTE_RETENTION_DAYS = 7;

/// The version of the legal text a booking accepted: `YYYY-MM-DD`, or
/// `YYYY-MM-DD-N` for a second change on the same day. Bump it, and add an entry
/// to `consent-history.json`, with every change to the text (AC-8).
export const CONSENT_VERSION = "2026-12-20-2";
