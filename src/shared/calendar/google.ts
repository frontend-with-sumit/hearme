import { OAuth2Client } from "google-auth-library";
import { calendar, type calendar_v3 } from "@googleapis/calendar";
import type { PrismaClient } from "../../generated/prisma/client";
import { getDb } from "../db";
import { decryptField, type Envelope } from "../encryption";
import { getEnv } from "../env";
import { log } from "../logger";
import { providerErrorFromStatus } from "../provider-error";
import type { ProviderError } from "../provider-error";
import type { Result } from "../result";
import type {
  CalendarEvent,
  CalendarProvider,
  CreateEventInput,
} from "./calendar-provider";

/// Google Calendar implementation of CalendarProvider (spec 0004, AC-10, AC-14).
/// Takes a factory for the API client so tests can pass a fake; the factory
/// receives the decrypted refresh token and refreshes access tokens itself.

export const CALENDAR_SCOPE = "https://www.googleapis.com/auth/calendar.events";

/// The slice of the Calendar API this adapter uses.
export type CalendarApi = {
  events: {
    insert: (params: calendar_v3.Params$Resource$Events$Insert) => Promise<{
      data: calendar_v3.Schema$Event;
    }>;
    get: (params: calendar_v3.Params$Resource$Events$Get) => Promise<{
      data: calendar_v3.Schema$Event;
    }>;
  };
};

export type GoogleCalendarDeps = {
  db: PrismaClient;
  calendarFor: (refreshToken: string) => CalendarApi;
  now: () => Date;
};

type Failure = { status: number | undefined; message: string; code?: string };

function describe(error: unknown): Failure {
  const shaped = error as {
    code?: unknown;
    status?: unknown;
    message?: unknown;
    response?: { status?: unknown; data?: { error?: unknown } };
  };
  const rawStatus = shaped?.response?.status ?? shaped?.status ?? shaped?.code;
  const status = typeof rawStatus === "number" ? rawStatus : undefined;
  const data = shaped?.response?.data?.error;
  const message =
    typeof shaped?.message === "string"
      ? shaped.message
      : "Google request failed";
  const reason = (
    shaped?.response?.data as
      { error?: { errors?: { reason?: unknown }[] } } | undefined
  )?.error?.errors?.[0]?.reason;
  const invalidGrant =
    data === "invalid_grant" || message.includes("invalid_grant");
  // Google documents these 403 reasons as "retry with backoff".
  const throttled =
    reason === "rateLimitExceeded" ||
    reason === "userRateLimitExceeded" ||
    reason === "quotaExceeded";
  return {
    status: throttled ? 429 : status,
    message,
    code: invalidGrant
      ? "invalid_grant"
      : typeof rawStatus === "string"
        ? rawStatus
        : undefined,
  };
}

function meetLinkOf(event: calendar_v3.Schema$Event): string | undefined {
  return (
    event.hangoutLink ??
    event.conferenceData?.entryPoints?.find((p) => p.entryPointType === "video")
      ?.uri ??
    undefined
  );
}

/// Builds the CalendarProvider on top of the GoogleConnection singleton.
export function createGoogleCalendarProvider(
  deps: GoogleCalendarDeps,
): CalendarProvider {
  const { db } = deps;

  async function markNeedsReconnect(id: string, message: string) {
    await db.googleConnection.update({
      where: { id },
      data: {
        status: "NEEDS_RECONNECT",
        lastErrorAt: deps.now(),
        lastErrorMessage: message,
      },
    });
  }

  return {
    async createEvent(
      input: CreateEventInput,
    ): Promise<Result<CalendarEvent, ProviderError>> {
      let connection: Awaited<ReturnType<typeof db.googleConnection.findFirst>>;
      try {
        connection = await db.googleConnection.findFirst();
      } catch {
        // A database hiccup says nothing about Google, so a retry may succeed.
        return {
          ok: false,
          error: {
            kind: "RETRYABLE",
            message: "Could not read the Google connection",
            code: "connection_read_failed",
          },
        };
      }
      if (!connection || connection.status !== "CONNECTED") {
        return {
          ok: false,
          error: {
            kind: "TERMINAL",
            message: "Google Calendar is not connected",
            code: "not_connected",
          },
        };
      }

      let refreshToken: string;
      try {
        refreshToken = decryptField(
          connection.refreshToken as Envelope,
          connection.id,
          "refreshToken",
        );
      } catch {
        return {
          ok: false,
          error: {
            kind: "TERMINAL",
            message: "Stored Google token is unreadable",
          },
        };
      }

      let api: ReturnType<GoogleCalendarDeps["calendarFor"]>;
      try {
        api = deps.calendarFor(refreshToken);
      } catch {
        return {
          ok: false,
          error: {
            kind: "TERMINAL",
            message: "Could not build the Google Calendar client",
            code: "client_build_failed",
          },
        };
      }
      const params = { calendarId: connection.calendarId };
      try {
        const { data } = await api.events.insert({
          ...params,
          conferenceDataVersion: 1,
          requestBody: {
            id: input.eventId,
            summary: input.title,
            start: { dateTime: input.startsAt.toISOString() },
            end: { dateTime: input.endsAt.toISOString() },
            conferenceData: {
              createRequest: {
                requestId: input.meetRequestId,
                conferenceSolutionKey: { type: "hangoutsMeet" },
              },
            },
          },
        });
        return finish(data, input.eventId);
      } catch (error) {
        const failure = describe(error);
        if (failure.code === "invalid_grant") {
          // Never let a database error escape the provider boundary.
          await markNeedsReconnect(
            connection.id,
            "Google rejected the refresh token",
          ).catch(() => undefined);
          log.error("google connection needs reconnect", {});
          return {
            ok: false,
            error: {
              kind: "TERMINAL",
              message: failure.message,
              code: "invalid_grant",
            },
          };
        }
        if (failure.status === 409) {
          // The event already exists from an earlier attempt: use it.
          try {
            const { data } = await api.events.get({
              ...params,
              eventId: input.eventId,
            });
            if (data.status === "cancelled") {
              return {
                ok: false,
                error: {
                  kind: "TERMINAL",
                  message: "Calendar event was cancelled",
                  code: "cancelled",
                },
              };
            }
            return finish(data, input.eventId);
          } catch (getError) {
            const again = describe(getError);
            return {
              ok: false,
              error: providerErrorFromStatus(
                again.status,
                again.message,
                again.code,
              ),
            };
          }
        }
        return {
          ok: false,
          error: providerErrorFromStatus(
            failure.status,
            failure.message,
            failure.code,
          ),
        };
      }
    },
  };
}

function finish(
  event: calendar_v3.Schema$Event,
  eventId: string,
): Result<CalendarEvent, ProviderError> {
  const meetLink = meetLinkOf(event);
  if (!meetLink) {
    // Meet creation is asynchronous: "pending" with no link yet is worth retrying.
    return {
      ok: false,
      error: {
        kind: "RETRYABLE",
        message: "Meet link is not ready yet",
        code: "meet_pending",
      },
    };
  }
  return { ok: true, value: { eventId: event.id ?? eventId, meetLink } };
}

let cached: CalendarProvider | undefined;

/// The app's CalendarProvider, using GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.
export function getCalendarProvider(): CalendarProvider {
  if (!cached) {
    const env = getEnv();
    cached = createGoogleCalendarProvider({
      db: getDb(),
      now: () => new Date(),
      calendarFor: (refreshToken) => {
        const auth = new OAuth2Client(
          env.googleClientId,
          env.googleClientSecret,
        );
        auth.setCredentials({ refresh_token: refreshToken });
        return calendar({ version: "v3", auth }) as unknown as CalendarApi;
      },
    });
  }
  return cached;
}
