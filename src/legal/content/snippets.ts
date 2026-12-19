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

  /// The consent checkbox on /book (AC-5, AC-6).
  consentLabel:
    "I am 18 or over, and I accept the Service terms and Privacy notice",
  consentReadIntro: "Read before you accept:",
  consentTermsLink: "Service terms",
  consentPrivacyLink: "Privacy notice",
  opensInNewTab: "(opens in a new tab)",
  consentRequiredError:
    "Please confirm you are 18 or over and accept the terms.",
  consentOutdatedError:
    "Our terms were updated. Please read and accept them again.",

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
