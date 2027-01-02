// The Terms tick is saved just after the sign-in box closes. Loading another
// page before that brings up the "Before you continue" question, which covers
// the page and fails the test at random. Wait until the browser has noted it.
export const termsSaved = (page) =>
  page.waitForFunction(() =>
    Object.keys(localStorage).some((key) =>
      key.startsWith('agentlemon.terms-ok.'),
    ),
  )
