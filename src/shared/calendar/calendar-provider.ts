import type { ProviderError } from "../provider-error";
import type { Result } from "../result";

/// The calendar boundary (spec 0001, 0004): the rest of the app talks to this
/// interface, never to Google directly. Returns a Result with a typed
/// retryable or terminal error; nothing throws across it.

export type CreateEventInput = {
  /// Derived from the booking id, so a retry can never create a second event.
  eventId: string;
  /// Also derived from the booking id, so a retry never makes a second Meet.
  meetRequestId: string;
  title: string;
  startsAt: Date;
  endsAt: Date;
};

export type CalendarEvent = { eventId: string; meetLink: string };

export type CalendarProvider = {
  /// Creates the event on the dedicated sessions calendar with a Meet link and
  /// no attendees. An id conflict fetches the existing event instead. A Meet
  /// request that is still pending counts as retryable; a cancelled existing
  /// event is terminal.
  createEvent(
    input: CreateEventInput,
  ): Promise<Result<CalendarEvent, ProviderError>>;
};
