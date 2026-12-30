/**
 * Which listed items are public again. The list locks saved copies; it does not
 * say whether an item is still down, and it has one date for all of them. So the
 * item's own record decides. Only items in the catalog are looked up: nothing
 * else can be shown, which keeps the reads to a handful.
 */
export async function restoredKeys(
  listed: ReadonlySet<string>,
  catalog: ReadonlySet<string>,
  isPublic: (key: string) => Promise<boolean>,
): Promise<ReadonlySet<string>> {
  const keys = [...listed].filter((key) => catalog.has(key))
  // A record that cannot be read is treated as still down.
  const open = await Promise.all(
    keys.map((key) => isPublic(key).catch(() => false)),
  )
  return new Set(keys.filter((_, index) => open[index]))
}
