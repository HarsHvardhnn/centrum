import { useEffect, useState } from "react";
import { PRINTED_EVENT } from "../helpers/ehealthHelper";

/** The time a document was printed in this window, or "" - updated the moment it is printed. */
export default function usePrintedAt(documentId) {
  const [at, setAt] = useState("");
  useEffect(() => {
    const onPrinted = (event) => { if (String(event.detail?.id) === String(documentId)) setAt(event.detail.at); };
    window.addEventListener(PRINTED_EVENT, onPrinted);
    return () => window.removeEventListener(PRINTED_EVENT, onPrinted);
  }, [documentId]);
  return at;
}
