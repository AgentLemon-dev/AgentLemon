import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

// What made pages slide sideways on phones. tests/e2e/phone-width.mjs measures
// it in a browser; this keeps the fixes from being dropped in `npm test`.
const has = async (file: string, part: string) =>
  assert.ok((await readFile(file, 'utf8')).includes(part), `${file}: ${part}`)

test('the hidden Bookmark card takes no room on phones', async () => {
  await has('src/components/detail/SaveExplainer.tsx', 'top-full max-sm:hidden')
})

test('long usernames wrap and narrow rows fit a 320px phone', async () => {
  await has('src/components/settings/AccountSections.tsx', 'wrap-anywhere')
  await has('src/pages/ProfilePage.tsx', 'text-center wrap-anywhere')
  await has(
    'src/components/profile/SavedItems.tsx',
    'text-center wrap-anywhere',
  )
  await has('src/components/stacks/WorkCategories.tsx', 'px-3 sm:px-3.5')
  await has('src/components/nav/BottomTabs.tsx', 'flex min-w-0 flex-1')
})
