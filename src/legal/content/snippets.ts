/// Every phrase a visitor reads that is not the body of a legal document
/// (spec 0005, AC-1): form labels and errors, banners, footer labels, and the
/// shared positioning lines. Screens quote these by name and never type their
/// own copy, so a change here is a change to the consent text (AC-8).
///
/// This file is exempt from the word rule test (AC-10) because it holds the
/// list of words to avoid. The positioning lines below are first drafts for the
/// listener to rewrite; they are not reviewed legal text.

import type { Placeholder } from "./types";

/// Words the service never uses about itself. The word rule test reads this
/// list, so adding a word here also bans it from the user facing source.
export const WORDS_TO_AVOID = [
  "therapy",
  "therapies",
  "therapist",
  "therapists",
  "therapeutic",
  "counselling",
  "counseling",
  "counsellor",
  "counsellors",
  "counselor",
  "counselors",
  "treatment",
  "treatments",
  "diagnosis",
  "diagnoses",
  "diagnose",
  "diagnosed",
  "diagnosing",
  "clinical",
  "patient",
  "patients",
  "cure",
  "cures",
  "cured",
] as const;

/// Words that describe the service honestly.
export const WORDS_TO_USE = [
  "conversation",
  "listener",
  "session",
  "support",
  "private",
] as const;

export const snippets = {
  /// What HearMe is and is not (draft).
  isFraming: [
    "A private, paid one to one conversation with a listener.",
    "A calm place to be heard, over Google Meet.",
  ],
  isntFraming: [
    "Not therapy, counselling or medical advice.",
    "Not an emergency service.",
  ],
  wordsToUse: WORDS_TO_USE,
  wordsToAvoid: WORDS_TO_AVOID,
  /// The age line (draft).
  ageLine: "HearMe is for people aged 18 and over.",
  /// The data promise (draft). The numbers live in settings.ts.
  dataPromise:
    "We keep only what we need to run your session, and we delete it on a schedule.",

  /// The crisis block, shared by the page, the form page and the email.
  notEmergency: "HearMe is not an emergency service.",
  crisisHelpIntro:
    "If you are in immediate danger, or may harm yourself, please contact your local emergency number or one of these helplines now.",
  helplinePlaceholder: "Helpline details to be added",
  crisisNoticeTitle: "If you need help right now",
  helplineCheckedOn: "checked on",
  /// Introduces the Terms link in the confirmation email.
  termsLinkIntro: "Service terms:",

  /// The two consent boxes on step 3 (spec 0008, AC-3). Figma wording, draft
  /// copy until a person reviews it.
  consentAgeLabel: "I'm 18 or over.",
  consentTermsLabel:
    "I understand this is a supportive conversation, not therapy, diagnosis, or medical, legal, financial or emergency help, and that any decisions are my own. I've read the {terms} and {privacy}.",
  consentTermsLink: "service terms",
  consentPrivacyLink: "privacy notice",
  opensInNewTab: "(opens in a new tab)",
  consentAgeRequiredError: "Please confirm you are 18 or over.",
  consentTermsRequiredError:
    "Please confirm you have read and understood the terms.",
  consentOutdatedError:
    "Our terms were updated. Please read and accept them again.",

  /// Booking step 3, "your details" (spec 0008, AC-1, AC-2, AC-11). Figma
  /// wording, draft copy. `{tokens}` are filled in at render by `fillTokens`.
  detailsStepHeading: "Just two things.",
  detailsSummary: "{when} · {minutes} min",
  detailsSummaryIst: "{when} IST",
  nameLabel: "What should she call you?",
  nameHelp:
    "A first name or nickname is fine. It doesn't have to be your real name.",
  nameRequiredError: "Enter the name you would like to be called",
  nameTooLongError: "Use {max} characters or fewer",
  emailLabel: "Email",
  emailHelp:
    "For your confirmation, Meet link and one reminder. Never shared, no newsletters.",
  emailInvalidError: "Enter a valid email address",
  emailTooLongError: "Use {max} characters or fewer",
  phoneDisclosure: "Add a phone number (optional)",
  phoneLabel: "Phone number",
  phoneInvalidError:
    "Enter a phone number with 7 to 15 digits, like +91 98765 43210",
  noteLabel:
    "Is there anything you'd like her to know before the conversation? (Optional)",
  noteWarning:
    "A line is plenty. Please don't include passwords, bank or card details, medical records or other highly sensitive information. You can tell her on the call. Deleted 7 days after your session.",
  noteCounter: "{count} / {max}",
  noteTooLongError: "Use {max} characters or fewer",
  requiredWord: "Required",
  optionalWord: "Optional",
  detailsErrorSummary: "Please check the highlighted fields.",
  detailsSubmit: "Continue to payment",
  rateLimitedError:
    "We're getting a lot of requests. Please wait a few minutes and try again.",
  holdLimitError:
    "We can't hold a time for you right now. Please try again in a few minutes.",
  paidBookingHeading: "This booking is already paid for.",
  paidBookingLink: "See your booking",
  payRetryMessage:
    "We could not start the payment. Your time is still held, so please try again in a moment.",
  payRetryButton: "Try again",
  payNeedsScripts: "Payment needs JavaScript. Please turn it on and reload.",

  /// Booking step 4, "payment" (spec 0009, AC-13). Figma wording, draft copy
  /// until a person reviews it, including the GST rows. `{tokens}` are filled in
  /// at render.
  payStepHeading: "Last step.",
  payHoldTimer:
    "We're holding {time} for you for {remaining} more. If you don't finish, it's released and you're not charged.",
  payHoldTimerSr:
    "We're holding {time} for you. If you don't finish, it's released and you're not charged.",
  payHoldTimerStatic:
    "We're holding {time} for you until {until} IST. If you don't finish, it's released and you're not charged.",
  paySessionRow: "Session",
  payWhenRow: "When",
  payForRow: "For",
  payPriceRow: "Price",
  payGstRow: "GST ({rate}%)",
  payTotalRow: "Total",
  paySecureNote:
    "You'll pay on Razorpay's secure checkout: UPI, card or netbanking. Your payment details go straight to them. We never see or store them.",
  payButton: "Pay {amount}",
  payButtonLoading: "Opening payment",
  payRefundLine: "Full refund if you cancel {hours} hours or more before.",
  payClosedMessage: "There isn't enough time left to pay safely.",
  payPickAnotherTime: "Pick another time",
  payScriptFailed:
    "Payment couldn't load. Check your connection and try again.",
  payFailedMessage:
    "That payment didn't go through. You can try again before the time runs out.",
  payAnnounceTwoMinutes: "About 2 minutes left to pay.",
  payAnnounceCutoff:
    "1 minute left. There isn't enough time left to pay safely.",
  payAnnounceEnded: "The hold has ended.",

  /// Booking step 1, "choose a session" (spec 0006, AC-8). Figma wording, draft
  /// copy until a person reviews it. Plain strings: `{tokens}` are filled in at
  /// render by `fillTokens` (src/booking/fill-tokens.ts), never here, because the
  /// fingerprint cannot hold a function.
  bookStepQuestion: "How long would you like to talk?",
  bookStepHint:
    "You can't pick wrong. If you're unsure, 60 minutes means you won't feel rushed.",
  bookBackLabel: "Back",
  bookProgressShort: "{step}/{total}",
  bookProgressLabel: "Step {step} of {total}",
  sessionLength: "{minutes} minutes",
  beforeYouBookLabel: "Before you book",
  whatThisIs:
    "What this is: a private conversation, a listening ear and a general perspective. You make your own decisions.",
  whatItIsnt:
    "What it isn't: therapy, counselling, diagnosis, or medical, legal, investment or emergency help.",
  plainTermsLink: "Read the service terms in plain words",
  tickMeet: "On Google Meet. Camera optional. Never recorded.",
  tickAge: "18+ only. No account needed.",
  tickRefund: "Full refund if you cancel {hours}h or more before.",
  chooseTimeButton: "Choose a time",
  /// Step 2 placeholder heading (it was the page heading before spec 0006).
  bookStepTimeHeading: "Book a session",
  chooseSessionError: "Please choose how long you would like to talk.",
  sessionUnavailableError:
    "That session is not available. Please choose again.",
  chooseAgainLink: "Choose a session again",
  bookingClosed: "Booking is not open right now. Please check back soon.",
  /// Shown on the form when the chosen time is no longer open (spec 0007, AC-8).
  slotTakenError: "That time was just taken. Please choose another.",

  /// Booking step 2, "date and time" (spec 0007, AC-11). Figma wording, draft
  /// copy until a person reviews it. `{tokens}` are filled in at render.
  stepTwoHeading: "When suits you?",
  stepTwoTitle: "Choose a date and time",
  monthPreviousLabel: "Previous month",
  monthNextLabel: "Next month",
  dayAvailableLabel: "{date}, times available",
  dayUnavailableLabel: "{date}, not available",
  sessionLengthShort: "{minutes} min",
  timesGroupHint: "Start times",
  zoneIst: "India Standard Time (IST)",
  zoneChange: "Change",
  zoneSelectLabel: "Your time zone",
  zoneUpdate: "Update",
  continueButton: "Continue",
  stepTwoNote:
    "Only open times are shown. Nothing from her calendar is visible to you.",
  chooseTimeAlert: "Please choose a time.",
  slotGoneAlert: "That time is no longer available. Please choose another.",
  noTimesOpen:
    "No times are open in the next {days} days. Please check back soon.",
  changeTimeLink: "Change time",

  /// The legal pages (AC-2).
  draftBanner: "Draft, not yet reviewed",
  toBeWritten: "To be written",
  lastUpdatedLabel: "Last updated",

  /// The footer (AC-4).
  footerLegalNavLabel: "Legal",
  footerTerms: "Terms",
  footerPrivacy: "Privacy",
  footerRefunds: "Refunds",
  footerUrgentHelp: "Need urgent help?",
} as const;

export const placeholder = (note: string): Placeholder => ({
  kind: "placeholder",
  note,
});
