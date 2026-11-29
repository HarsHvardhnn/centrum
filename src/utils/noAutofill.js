/**
 * The browser must not remember or suggest patient data ("Zapisać adres?"), so every form field gets an
 * autocomplete value it does not recognise. Sign-in fields keep theirs, so password managers still work.
 */
const KEEP = /^(username|email|current-password|new-password|one-time-code)$/i;
const OFF = "cm7-off";

function apply(root) {
  const fields = root.matches?.("input, textarea, select, form") ? [root] : [];
  fields.push(...(root.querySelectorAll?.("input, textarea, select, form") || []));
  for (const field of fields) {
    if (field.type === "password" || KEEP.test(field.getAttribute("autocomplete") || "")) continue;
    // The sign-in and password-reset forms are left alone.
    if (field.closest("form")?.querySelector('input[type="password"]')) continue;
    if (field.getAttribute("autocomplete") !== OFF) field.setAttribute("autocomplete", OFF);
  }
}

export function disablePatientAutofill() {
  apply(document.body);
  new MutationObserver((changes) => {
    for (const change of changes) {
      change.addedNodes.forEach((node) => node.nodeType === 1 && apply(node));
    }
  }).observe(document.body, { childList: true, subtree: true });
}
