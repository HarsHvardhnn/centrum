/** API address without trailing slashes: "https://host/" + "/auth/logout" must not become "https://host//auth/logout". */
export const API_BASE = String(import.meta.env.VITE_REACT_APP_API_BASE_URL || "https://backend.centrummedyczne7.pl").replace(/\/+$/, "");
