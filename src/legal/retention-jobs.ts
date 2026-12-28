/// Whether the job that erases a note 7 days after its session is registered
/// (item 17, retention jobs). Step 3 tells visitors "Deleted 7 days after your
/// session" (spec 0008, AC-11), so the launch guard refuses live payments until
/// this is true. Flip it in the change that registers the Inngest function.
export const NOTE_ERASURE_JOB_REGISTERED = false;
