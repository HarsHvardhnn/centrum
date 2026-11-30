/** After a session ended by itself, the same person comes back to the page they were working on. */
const KEY = "cm7_return";
const SIGN_IN = /^\/(logowanie|login|zapomniane-haslo|forgot-password)?\/?$/;

const idOf = (user) => String(user?.id || user?._id || "");

export function rememberPlace() {
  try {
    const path = `${window.location.pathname}${window.location.search}`;
    if (SIGN_IN.test(window.location.pathname)) return;
    const user = JSON.parse(localStorage.getItem("user") || "null");
    if (idOf(user)) sessionStorage.setItem(KEY, JSON.stringify({ path, user: idOf(user) }));
  } catch {
    /* storage not available: the sign-in goes to the start page as before */
  }
}

/** The remembered page for this user, once; otherwise `fallback`. */
export function placeAfterLogin(user, fallback) {
  try {
    const saved = JSON.parse(sessionStorage.getItem(KEY) || "null");
    sessionStorage.removeItem(KEY);
    if (saved?.user === idOf(user) && String(saved.path).startsWith("/")) return saved.path;
  } catch {
    /* ignore */
  }
  return fallback;
}
