"use client";

import { useEffect } from "react";

/// The small client script behind "nothing chosen" on step 1 (spec 0006, AC-2)
/// and step 2 (spec 0007, AC-6). When the visitor presses the submit button with
/// no radio chosen, it stops the submit, shows the message the server already
/// rendered (hidden), marks the radio group invalid and moves focus to the
/// message. Without scripts none of this runs: the form submits and the server
/// renders the same message. It renders nothing itself.
export function NoChoiceGuard({
  formId,
  messageId,
  fieldsetId,
  inputName,
  chooseMessage,
}: {
  formId: string;
  /// The alert element, rendered always and hidden until needed. It holds a
  /// child marked `data-choice-error-text` for the words.
  messageId: string;
  fieldsetId: string;
  /// The `name` of the radio inputs.
  inputName: string;
  /// The "Please choose" text, because the message may be showing another text.
  chooseMessage: string;
}) {
  useEffect(() => {
    const form = document.getElementById(formId);
    const message = document.getElementById(messageId);
    const fieldset = document.getElementById(fieldsetId);
    const text = message?.querySelector("[data-choice-error-text]");
    if (!form || !message || !fieldset || !text) return;

    // Radios may sit outside the form element and point at it with `form=`.
    const chosen = () =>
      document.querySelector(`input[name="${inputName}"]:checked`);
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
      fieldset.setAttribute("aria-describedby", messageId);
      message.focus();
    };
    form.addEventListener("submit", onSubmit);
    fieldset.addEventListener("change", clear);
    return () => {
      form.removeEventListener("submit", onSubmit);
      fieldset.removeEventListener("change", clear);
    };
  }, [formId, messageId, fieldsetId, inputName, chooseMessage]);

  return undefined;
}
