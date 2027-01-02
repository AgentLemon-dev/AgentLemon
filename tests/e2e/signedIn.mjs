// The Terms tick is saved just after the sign-in box closes. Loading another
// page before that brings up the "Before you continue" question, which covers
// the page and fails the test at random. Wait until the browser has noted it for
// the account that is signed in now: a second sign-in in the same window must
// not be satisfied by the first one's note.
export async function termsSaved(page) {
  // A loop of its own: waitForFunction takes a promise as "done" at once.
  for (let attempt = 0; attempt < 150; attempt += 1) {
    if (await page.evaluate(noted)) return
    await page.waitForTimeout(100)
  }
  throw new Error('The Terms record was not saved after signing in.')
}

/** Runs in the page: is the signed-in account's agreement noted yet? */
const noted = () =>
  new Promise((resolve) => {
    const open = indexedDB.open('firebaseLocalStorageDb')
    open.onerror = () => resolve(false)
    open.onsuccess = () => {
      const db = open.result
      const done = (value) => {
        db.close()
        resolve(value)
      }
      if (!db.objectStoreNames.contains('firebaseLocalStorage'))
        return done(false)
      const all = db
        .transaction('firebaseLocalStorage')
        .objectStore('firebaseLocalStorage')
        .getAll()
      all.onerror = () => done(false)
      all.onsuccess = () => {
        const user = all.result.find((row) =>
          String(row.fbase_key).startsWith('firebase:authUser:'),
        )
        done(
          !!user &&
            !!localStorage.getItem(`agentlemon.terms-ok.${user.value.uid}`),
        )
      }
    }
  })
