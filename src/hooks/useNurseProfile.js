import { useEffect, useState } from "react";
import { useUser } from "../context/userContext";
import ehealthHelper from "../helpers/ehealthHelper";

// One request per signed-in person.
let cache = { userId: null, promise: null };

/** The nursing rights of the signed-in person: { nurse: false } for doctors; null while loading. */
export default function useNurseProfile() {
  const { user } = useUser();
  const userId = user?.id || user?._id || null;
  const isDoctorAccount = user?.role === "doctor";
  const [profile, setProfile] = useState(null);

  useEffect(() => {
    if (!isDoctorAccount || !userId) return undefined;
    if (cache.userId !== userId || !cache.promise) {
      cache = { userId, promise: ehealthHelper.nurseProfile().then((res) => res?.data || { nurse: false }).catch(() => { cache.promise = null; return null; }) };
    }
    let alive = true;
    cache.promise.then((data) => alive && setProfile(data));
    return () => { alive = false; };
  }, [isDoctorAccount, userId]);

  return profile;
}
