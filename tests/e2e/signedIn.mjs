// The Terms tick is saved just after the sign-in box closes. Loading another
// page before that brings up the "Before you continue" question, which covers
// the page and fails the test at random. Wait until the browser has noted it,
// then drop the note, so that a second sign-in in the same window waits for its
// own and not for the first one's. The site reads the saved record again.
export async function termsSaved(page) {
  await page.waitForFunction(() =>
    Object.keys(localStorage).some((key) =>
      key.startsWith('agentlemon.terms-ok.'),
    ),
  )
  await page.evaluate(() => {
    for (const key of Object.keys(localStorage))
      if (key.startsWith('agentlemon.terms-ok.')) localStorage.removeItem(key)
  })
}
