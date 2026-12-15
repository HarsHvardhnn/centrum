// Grey person placeholder, inline so it can never be a missing file.
export const DEFAULT_AVATAR =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80"><rect width="80" height="80" fill="#f3f4f6"/><circle cx="40" cy="30" r="14" fill="#cbd5e1"/><path d="M12 80c0-17 12-28 28-28s28 11 28 28z" fill="#cbd5e1"/></svg>'
  );

/** onError handler: swap a dead photo URL for the placeholder once. */
export const onAvatarError = (event) => {
  const img = event.currentTarget;
  if (img.dataset.fallback) return;
  img.dataset.fallback = "1";
  img.src = DEFAULT_AVATAR;
};
