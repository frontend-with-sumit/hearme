"use client";

import { useEffect } from "react";

import { SESSION_ERROR_ID, SESSION_FIELDSET_ID } from "./session-picker";

/// The small client script for step 1 (spec 0006, AC-2). When the visitor presses
/// "Choose a time" with no card chosen, it stops the submit, shows the message
/// the server already rendered (hidden), marks the card group invalid and moves
/// focus to the message. Without scripts none of this runs: the form submits and
/// the server renders the same message. It renders nothing itself.
export function NoChoiceGuard({
  formId,
  chooseMessage,
}: {
  formId: string;
  /// The "Please choose" text, because the message may be showing another text.
  chooseMessage: string;
}) {
  useEffect(() => {
    const form = document.getElementById(formId);
    const message = document.getElementById(SESSION_ERROR_ID);
    const fieldset = document.getElementById(SESSION_FIELDSET_ID);
    const text = message?.querySelector("[data-session-error-text]");
    if (!form || !message || !fieldset || !text) return;

    const chosen = () => form.querySelector('input[name="session"]:checked');
    const clear = () => {
      message.hidden = true;
      fieldset.removeAttribute("aria-invalid");
      fieldset.removeAttribute("aria-describedby");
    };
    const onSubmit = (event: Event) => {
      if (chosen()) return;
      event.preventDefault();
      text.textContent = chooseMessage;
      message.hidden = false;
      fieldset.setAttribute("aria-invalid", "true");
      fieldset.setAttribute("aria-describedby", SESSION_ERROR_ID);
      message.focus();
    };
    form.addEventListener("submit", onSubmit);
    form.addEventListener("change", clear);
    return () => {
      form.removeEventListener("submit", onSubmit);
      form.removeEventListener("change", clear);
    };
  }, [formId, chooseMessage]);

  return undefined;
}
