/**
 * Removes a person's profile records. The privacy setting goes last, and only
 * once everything it protects is gone, so a run that stops in between never
 * leaves a private bio or stack open.
 */
export async function wipeProfileRecords(
  remove: (collection: string) => Promise<boolean>,
): Promise<void> {
  let clear = true
  for (const name of [
    'profile_details',
    'profile_about',
    'profile_saves',
    'liked',
    'profile_stacks',
  ])
    clear = (await remove(name)) && clear
  if (clear) await remove('account_privacy')
}
