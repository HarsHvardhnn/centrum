import React from "react";

/** The message under a patient-card field. */
export default function FieldProblem({ text }) {
  return text ? <p role="alert" className="mt-1 text-sm text-red-600">{text}</p> : null;
}
