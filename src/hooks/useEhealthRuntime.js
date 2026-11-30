import { useEffect, useState } from "react";
import ehealthHelper from "../helpers/ehealthHelper";

// Several screens ask at once; the answer changes only when the administrator saves the settings.
const FRESH_MS = 15 * 1000;
let asked = null;
let askedAt = 0;

function load() {
  if (!asked || Date.now() - askedAt > FRESH_MS) {
    askedAt = Date.now();
    asked = ehealthHelper.runtime().then((res) => res?.data || null).catch(() => null);
  }
  return asked;
}

/**
 * The e-health environment. On production doctors see nothing meant for testing; `checkOnly` is the
 * administrator's switch under which documents are verified and never sent.
 */
export default function useEhealthRuntime() {
  const [runtime, setRuntime] = useState(null);
  useEffect(() => {
    let alive = true;
    load().then((data) => alive && setRuntime(data));
    return () => { alive = false; };
  }, []);
  return {
    runtime,
    production: /prod/i.test(runtime?.environment || ""),
    checkOnly: Boolean(runtime) && !runtime.liveSendEnabled,
  };
}
