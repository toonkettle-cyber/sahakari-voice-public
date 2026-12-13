// Which society the app opens on. The choice is remembered on the device so the
// home-screen icon opens straight to login; a saved id that no longer exists is ignored.
export function resolveSociety(societies, savedId) {
  if (!Array.isArray(societies) || !savedId) return null;
  return societies.find((s) => s.societyId === savedId) || null;
}
