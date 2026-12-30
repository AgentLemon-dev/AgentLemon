/**
 * Saving a copy at a new web address. The record is linked before the copy is
 * made, so it can never exist unrecorded, and put back if nothing was made.
 * An item already there is never linked.
 */
export interface NewAddressOps<Entry> {
  /** Is one of my own items at the new address? */
  mine(): Promise<boolean>
  /** Link the new address. Returns the record it had before. */
  link(): Promise<Entry | undefined>
  restore(previous: Entry | undefined): Promise<void>
  taken: string
}

export async function createAtAddress<Entry, Made>(
  ops: NewAddressOps<Entry>,
  create: () => Promise<Made>,
): Promise<Made> {
  if (await ops.mine()) throw new Error(ops.taken)
  const previous = await ops.link()
  try {
    return await create()
  } catch (error) {
    // A write can land and still report an error: keep the link then.
    if (!(await ops.mine().catch(() => true)))
      await ops.restore(previous).catch(() => {})
    throw error
  }
}
