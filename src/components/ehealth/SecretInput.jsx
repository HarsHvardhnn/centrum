import React, { useLayoutEffect, useRef, useState } from "react";
import { Eye, EyeOff } from "lucide-react";

const DOT = "•";

/** The secret after an edit of the masked text: dots stand for the characters already typed. */
export function unmask(previous, shown, caret) {
  const chars = Array.from(shown);
  const first = chars.findIndex((c) => c !== DOT);
  if (first === -1) {
    // Only deleting: the cursor tells where the characters were removed.
    const removed = previous.length - chars.length;
    if (removed <= 0) return previous;
    const at = Math.min(caret ?? chars.length, chars.length);
    return previous.slice(0, at) + previous.slice(at + removed);
  }
  let last = chars.length - 1;
  while (chars[last] === DOT) last -= 1;
  const after = chars.length - 1 - last;
  return previous.slice(0, first) + chars.slice(first, last + 1).join("") + previous.slice(previous.length - after);
}

/**
 * A certificate or eWUŚ password. It is an ordinary text field that shows dots, so that no browser or password
 * manager recognises it: nothing is suggested and nothing offers to save it.
 */
export default function SecretInput({ value: given, onChange, reveal = true, className = "", disabled = false, placeholder = "Wpisz hasło", ...rest }) {
  const [show, setShow] = useState(false);
  const input = useRef(null);
  const value = given || "";
  const caretAfter = useRef(null);
  // React rewrites the field with dots; the cursor goes back before the next key is handled.
  useLayoutEffect(() => {
    if (caretAfter.current === null) return;
    input.current?.setSelectionRange(caretAfter.current, caretAfter.current);
    caretAfter.current = null;
  });
  const change = (event) => {
    const caret = event.target.selectionStart;
    const next = show ? event.target.value : unmask(value, event.target.value, caret);
    if (!show) caretAfter.current = caret;
    onChange(next);
  };
  return (
    <span className="relative block">
      <input
        {...rest}
        ref={input}
        type="text"
        inputMode="text"
        // Not "one-time-code": Safari then offers the code of the last SMS (e.g. the patient's access code) for this field.
        autoComplete="off"
        name="cm7-secret-field"
        aria-autocomplete="none"
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
        data-secret="true"
        data-1p-ignore="true"
        data-lpignore="true"
        data-bwignore="true"
        data-form-type="other"
        disabled={disabled}
        placeholder={placeholder}
        value={show ? value : DOT.repeat(value.length)}
        onChange={change}
        onCopy={(e) => !show && e.preventDefault()}
        onCut={(e) => !show && e.preventDefault()}
        className={`${className} ${reveal && value ? "pr-11" : ""}`}
      />
      {/* The eye works only for text typed now: a saved secret is never shown, so with an empty field there is nothing to reveal. */}
      {reveal && value && (
        <button type="button" onClick={() => setShow((v) => !v)} aria-label={show ? "Ukryj hasło" : "Pokaż hasło"} className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-slate-500">
          {show ? <EyeOff size={18} /> : <Eye size={18} />}
        </button>
      )}
    </span>
  );
}
