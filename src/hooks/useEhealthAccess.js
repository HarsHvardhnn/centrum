import { useEffect, useState } from "react";
import { useUser } from "../context/userContext";
import ehealthAdminHelper from "../helpers/ehealthAdminHelper";

export const NO_ACCESS_HINT = "Brak dostępu do tej usługi. Włącza ją administrator w karcie konta lekarza (Dostęp do usług).";

// One request per signed-in doctor, shared by every component on the page.
let cache = { userId: null, promise: null, services: null, hasShares: false, hasPa: false };

function load(userId) {  // userId here is the person plus the sign-in
  if (cache.userId !== userId || !cache.promise) {
    cache = {
      userId,
      services: null,
      hasShares: false,
      hasPa: false,
      promise: ehealthAdminHelper
        .getMyProfile()
        .then((res) => {
          const list = (res?.data || res)?.services || [];
          cache.services = Object.fromEntries(list.map((s) => [s.service, Boolean(s.enabled)]));
          cache.hasShares = Boolean((res?.data || res)?.hasShares);
          cache.hasPa = Boolean((res?.data || res)?.pa?.allowed);
          return cache.services;
        })
        .catch(() => {
          cache.promise = null; // try again next time; until then nothing is blocked client-side (the server still enforces it)
          return null;
        }),
    };
  }
  return cache.promise;
}

/** Which e-health services the signed-in person may use. Administrators and reception are not limited here. */
export default function useEhealthAccess() {
  const { user } = useUser();
  // a fresh sign-in (new token) asks again: the answer of an earlier session is not trusted
  const userId = user?.id || user?._id ? `${user.id || user._id}:${localStorage.getItem("authToken") || ""}` : null;
  const isDoctor = user?.role === "doctor";
  const [services, setServices] = useState(isDoctor && cache.userId === userId ? cache.services : null);

  useEffect(() => {
    if (!isDoctor || !userId) return undefined;
    let alive = true;
    if (cache.userId !== userId) setServices(null); // never show the previous person's answer
    load(userId).then((s) => alive && setServices(s));
    return () => { alive = false; };
  }, [isDoctor, userId]);

  // services === null: not known (yet, or the request failed). Do not block then.
  const can = (service) => !isDoctor || !services || services[service] !== false;
  const hasAny = !isDoctor || !services || Object.values(services).some(Boolean);
  // the history page also opens for a person a colleague shared a document with
  const hasHistory = hasAny || (cache.userId === userId && cache.hasShares);
  // prescriptions for oneself and family: only where the administrator switched the option on
  const hasPa = isDoctor && cache.userId === userId && cache.hasPa;
  return { loaded: !isDoctor || services !== null, can, hasAny, hasHistory, hasPa };
}

export function resetEhealthAccessCache() {
  cache = { userId: null, promise: null, services: null, hasShares: false, hasPa: false };
}
