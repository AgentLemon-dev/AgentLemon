import { createRoot } from 'react-dom/client'
import { useState } from 'react'
import { RouterProvider } from '../../src/router/Router'
import { ThemeProvider } from '../../src/theme/ThemeProvider'
import { ProfileHero } from '../../src/components/profile/ProfileHero'
import { EditProfileDialog } from '../../src/components/profile/EditProfileDialog'
import { EMPTY_DETAILS } from '../../src/lib/profileDetails'
import '../../src/index.css'

function Fixture() {
  const [edit, set] = useState(true)
  return (
    <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
      <ProfileHero
        owner="sample"
        viewer="sample"
        name="Sample profile"
        handle="sample"
        details={EMPTY_DETAILS}
        googleUrl={null}
        itemCounts={[]}
        followCounts={[]}
        actions={<button onClick={() => set(true)}>Edit profile</button>}
      />
      {edit && (
        <EditProfileDialog
          uid="sample"
          initial={EMPTY_DETAILS}
          name="Sample profile"
          googleUrl={null}
          onClose={() => set(false)}
          onSaved={() => set(false)}
        />
      )}
    </main>
  )
}
createRoot(document.getElementById('root')!).render(
  <ThemeProvider>
    <RouterProvider>
      <Fixture />
    </RouterProvider>
  </ThemeProvider>,
)
