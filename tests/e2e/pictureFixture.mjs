import { LEGAL_VERSION } from '../../src/lib/legalVersion.ts'
// Shared fake records for the browser suite. The production router, profile,
// editor and inbox run in the browser; this replaces their service data.
export const origin = 'http://127.0.0.1:5173'
export const actors = { owner: 'sample', member: 'visitor', admin: 'moderator' }
export const profilePath = '/u/sample'
export const inboxPath = '/admin/content-reports'
export const profileReport = 'R-ABCDEFGH'

const report = (id, location) => ({
  id,
  path: 'content_reports/' + id,
  status: 'new',
  reason: 'other',
  location,
  details: 'Fictional report for browser checks.',
  contactEmail: '',
  uid: actors.member,
  pagePath: '/report-content',
  createdAt: '2026-12-30T12:00:00.000Z',
})

const makeReports = () => [
  report('ABCDEFGH', 'https://agentlemon.dev/u/sample (profile)'),
  report('ABCD2345', '/agents/sample-agent'),
  report('ABCD3456', 'https://agentlemon.web.app/skills/sample-skill'),
  report('ABCD4567', '/councils/sample-council'),
  report('ABCD5678', '/agents/admin-agent'),
  report('ABCD6789', 'https://agentlemon.dev.evil.example/u/sample'),
  report('ABCD789A', 'See /u/sample'),
  report('ABCD89AB', 'https://agentlemon.dev/settings'),
  report('ABCD9ABC', 'javascript:alert(1)'),
]

function authUser(uid) {
  const name =
    uid === actors.owner
      ? 'Sample profile'
      : uid === actors.admin
        ? 'Sample moderator'
        : 'Sample visitor'
  return {
    uid,
    displayName: name,
    email: uid + '@example.invalid',
    emailVerified: true,
    avatarUrl: null,
  }
}

const services = {
  '/src/auth/loadAuthService.ts': `
    const user = window.pictureTestUser;
    export async function loadAuthService() {
      return { service: { onAuthChange(cb) { cb(user); return () => {}; } },
        refreshUser: async () => user, emailConfirmed: async () => true };
    }
  `,
  '/src/lib/firebase.ts': `
    import { getFirebaseServices as original } from '/src/lib/firebase.ts?fixtureOriginal';
    export function getFirebaseServices() {
      return { ...original(), auth: { currentUser: window.pictureTestUser, authStateReady: async () => {} } };
    }
  `,
  '/src/services/profiles.ts': `
    const owner = { uid: "sample", handle: "sample", display_name: window.pictureTestProfileName, avatar_url: null };
    export const RESERVED_HANDLES = [];
    export const validHandle = () => true;
    export const getProfile = async uid => uid === owner.uid ? owner : null;
    export const getProfileByHandle = async handle => handle === owner.handle ? owner : null;
    export const getRelationship = async () => null;
  `,
  '/src/services/profileDetails.ts': `
    export const getProfileDetails = uid => window.pictureFixture('details', uid);
    export const saveProfileDetails = details => window.pictureFixture('save-details', details);
  `,
  '/src/services/follows.ts': `
    export const isAccountPrivate = async () => false;
    export const getFollow = async () => null;
    export const countFollowers = async () => 8;
    export const countFollowing = async () => 2;
    export const listFriends = async () => [];
  `,
  '/src/services/profileSaves.ts':
    'export const getProfileSaves = async () => null;',
  '/src/services/profileStacks.ts':
    'export const getProfileStacks = async () => [];',
  '/src/services/agents.ts': `
    export const isCurrentUserAdmin = async () => window.pictureTestUser?.uid === 'moderator';
    export const checkSessionAdmin = isCurrentUserAdmin;
    export const listMyAgents = async () => ({ items: [], cursor: null });
    export const reviewAgent = (id, status) => window.pictureFixture('review', 'agent', id, status);
  `,
  '/src/services/skills.ts': `
    export const listMySkills = async () => ({ items: [], cursor: null });
    export const reviewSkill = (id, status) => window.pictureFixture('review', 'skill', id, status);
  `,
  '/src/services/councilStore.ts': `
    export async function councilStore() {
      return { listMine: async () => ({ items: [], cursor: null }),
        review: (id, status, edit) => window.pictureFixture('review', 'council', id, status, edit) };
    }
  `,
  '/src/services/ratings.ts': `
    export * from '/src/services/ratings.ts?fixtureOriginal';
    export const deleteItemReports = (_db, kind, id) => window.pictureFixture('clear', kind, id);
    export const clearHold = (_db, kind, id) => window.pictureFixture('unhold', kind, id);
  `,
  '/src/services/contentReports.ts': `
    export * from '/src/services/contentReports.ts?fixtureOriginal';
    export function watchContentReports(receive) {
      const update = () => void window.pictureFixture('reports').then(receive);
      window.addEventListener('fixture-reports', update);
      update();
      return () => window.removeEventListener('fixture-reports', update);
    }
  `,
  '/src/services/pictures.ts': `
    export function watch(path, callback) {
      let closed = false;
      const receive = value => {
        if (!closed) callback(typeof value.at === 'number' ?
          { ...value, at: { toMillis: () => value.at } } : value);
      };
      const update = event => { if (path === event.detail.path) receive(event.detail.value); };
      window.addEventListener('fixture-picture', update);
      window.pictureFixture('record', path).then(receive);
      return () => { closed = true; window.removeEventListener('fixture-picture', update); };
    }
    const fromBytes = bytes => new Blob([new Uint8Array(bytes)], { type: 'image/jpeg' });
    export async function loadPicture(uid, kind, id) {
      return fromBytes(await window.pictureFixture('approved', uid, kind, id));
    }
    export async function loadWaitingPicture(uid, id) {
      return fromBytes(await window.pictureFixture('waiting', uid, id));
    }
    export async function sendPicture(uid, kind, blob, id) {
      const bytes = Array.from(new Uint8Array(await blob.arrayBuffer()));
      await window.pictureFixture('send', uid, kind, bytes, id);
      window.pictureTestSent = blob;
      window.pictureTestSentKind = kind;
      window.pictureTestSends = (window.pictureTestSends ?? 0) + 1;
    }
    export const cancelPicture = (uid, id) => window.pictureFixture('cancel', uid, id);
    export const removePicture = (uid, kind) => window.pictureFixture('remove', uid, kind);
    export const takeDown = (uid, kind, hash, locked) => window.pictureFixture('takedown', uid, kind, hash, locked);
  `,
}

function firestoreFixture(original) {
  return `
    export * from ${JSON.stringify(original)};
    import { getDocFromServer as read, updateDoc as update, setDoc as set,
      deleteDoc as remove } from ${JSON.stringify(original)};
    export async function getDocFromServer(ref) {
      if (!/^(agents|skills|councils|content_reports)\\//.test(ref.path)) return read(ref);
      const value = await window.pictureFixture('read', ref.path);
      return { exists: () => !!value, get: field => value?.[field], data: () => value };
    }
    export function updateDoc(ref, value) {
      if (!ref.path.startsWith('content_reports/')) return update(ref, value);
      return window.pictureFixture('mark', ref.path, value.status);
    }
    export function setDoc(ref, value, options) {
      if (!/^(pulled_items|removed_items)\\//.test(ref.path)) return set(ref, value, options);
      return window.pictureFixture('write', ref.path);
    }
    export function deleteDoc(ref) {
      if (!ref.path.startsWith('review_requests/')) return remove(ref);
      return window.pictureFixture('delete', ref.path);
    }
  `
}

export function pictureFixture({
  initialDetails,
  displayName = 'Sample profile',
  googleUrl = null,
} = {}) {
  const reports = makeReports()
  const pages = new Set()
  const records = new Map([
    ['config/pictures', { enabled: true }],
    ['admins/moderator', {}],
  ])
  const images = new Map()
  const waiting = new Map()
  const calls = []
  const jobPath = 'picture_jobs/sample'
  let next = 0
  let failTakeDown = false
  let details = {
    bio: 'I build tools for field notes and small research projects.',
    links: ['https://example.invalid/field-notes'],
    banner: 'theme',
    avatar: 'wave',
    ...initialDetails,
  }
  let approvedDelay = 0
  let lastTicketTime = 0
  const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

  async function broadcast(event, detail) {
    await Promise.all(
      Array.from(pages)
        .filter((page) => !page.isClosed())
        .map((page) =>
          page.evaluate(
            ({ event, detail }) =>
              window.dispatchEvent(new CustomEvent(event, { detail })),
            { event, detail },
          ),
        ),
    )
  }

  async function put(path, value) {
    records.set(path, value)
    await broadcast('fixture-picture', { path, value })
  }

  async function seed(kind, bytes) {
    const id = String(++next)
    images.set(id, bytes)
    await put('picture_images/sample_' + kind, { id, hash: id })
  }

  async function verdict(state) {
    const job = records.get(jobPath)
    if (state === 'approved') await seed(job.kind, waiting.get(job.id))
    await put(jobPath, { state, kind: job.kind, at: job.at })
    waiting.delete(job.id)
  }

  async function reviewCall(uid, action, ...args) {
    if (uid !== actors.admin) throw new Error('Admin only')
    const [path, value] = args
    if (action === 'reports') return reports
    if (action === 'read') {
      if (path.startsWith('content_reports/'))
        return reports.find((report) => report.path === path)
      return {
        owner_uid: path === 'agents/admin-agent' ? actors.admin : actors.owner,
        version: '1.0.0',
      }
    }
    if (action === 'mark') {
      reports.find((report) => report.path === path).status = value
      await broadcast('fixture-reports')
    }
  }

  async function request(uid, action, ...args) {
    // Keep the log small even when Send transfers the generated JPEG.
    calls.push({
      uid,
      action,
      args: args.slice(0, action === 'send' ? 2 : args.length),
    })
    const [owner, kind, id] = args
    switch (action) {
      case 'details':
        return owner === actors.owner
          ? details
          : { bio: '', links: [], banner: 'theme', avatar: 'google' }
      case 'save-details':
        if (uid !== actors.owner) throw new Error('Owner only')
        details = owner
        return details
      case 'record':
        if (
          owner.startsWith('picture_jobs/') &&
          owner !== 'picture_jobs/' + uid
        )
          throw new Error('Owner only')
        return records.get(owner) ?? { missing: true }
      case 'approved': {
        if (approvedDelay) await delay(approvedDelay)
        const image = records.get('picture_images/' + owner + '_' + kind)
        if (
          !uid ||
          image?.id !== id ||
          records.has('picture_bans/' + image.hash)
        )
          throw new Error('Picture unavailable')
        return images.get(id)
      }
      case 'waiting':
        if (uid !== owner || !waiting.has(kind))
          throw new Error('Waiting picture unavailable')
        return waiting.get(kind)
      case 'send': {
        if (uid !== owner || records.get(jobPath)?.state === 'pending')
          throw new Error(
            'One picture can be checked at a time. Try again when this one finishes.',
          )
        const ticket = args[3] ?? String(++next).padStart(32, '0')
        lastTicketTime = Math.max(Date.now(), lastTicketTime + 1)
        waiting.set(ticket, id)
        await put(jobPath, {
          id: ticket,
          kind,
          state: 'pending',
          at: lastTicketTime,
        })
        break
      }
      case 'cancel':
        if (uid !== owner) throw new Error('Owner only')
        if (records.get(jobPath)?.id === kind) await verdict('cancelled')
        break
      case 'remove': {
        if (uid !== owner) throw new Error('Owner only')
        const path = 'picture_images/' + owner + '_' + kind
        const image = records.get(path)
        if (image?.id) await put(path, { ...image, removed: true })
        const job = records.get(jobPath)
        if (job?.kind === kind && job.state === 'pending')
          await verdict('cancelled')
        await put(path, { missing: true })
        break
      }
      case 'takedown': {
        if (uid !== actors.admin || failTakeDown)
          throw new Error('Could not take down')
        const image = records.get('picture_images/' + owner + '_' + kind)
        if (image?.hash !== id || records.has('picture_bans/' + id))
          throw new Error('Image changed')
        await put('picture_bans/' + id, { locked: args[3] })
        break
      }
      default:
        return reviewCall(uid, action, ...args)
    }
  }

  return {
    calls,
    reports,
    delayApproved(ms) {
      approvedDelay = ms
    },
    seed,
    verdict,
    failTakeDown: (fail) => {
      failTakeDown = fail
    },
    async timeout() {
      const job = records.get(jobPath)
      await put(jobPath, { ...job, at: Date.now() - 21 * 60_000 })
    },
    async prepare(page, uid, theme) {
      pages.add(page)
      await page.exposeBinding('pictureFixture', (_source, action, ...args) =>
        request(uid, action, ...args),
      )
      await page.addInitScript(
        ({ user, theme, displayName, legalVersion }) => {
          window.pictureTestUser = user
          window.pictureTestProfileName = displayName
          if (user) localStorage.setItem('agentlemon:signed-in', '1')
          localStorage.setItem(
            'agentlemon.theme',
            theme === 'light' ? 't6' : 't5',
          )
          localStorage.setItem('agentlemon.firstVisit.seen', '1')
          localStorage.setItem(
            'agentlemon.cookieChoice',
            '{"v":1,"choice":"deny"}',
          )
          if (user)
            localStorage.setItem(
              'agentlemon.terms-ok.' + user.uid,
              legalVersion,
            )
        },
        {
          user: uid
            ? {
                ...authUser(uid),
                ...(uid === actors.owner && { avatarUrl: googleUrl }),
              }
            : null,
          theme,
          displayName,
          legalVersion: LEGAL_VERSION,
        },
      )
      await page.routeWebSocket('ws://127.0.0.1:5173/**', () => {})
      await page.route('**/*', async (route) => {
        const url = new URL(route.request().url())
        if (url.origin !== origin) return route.abort()
        if (url.searchParams.has('fixtureOriginal')) return route.continue()
        if (url.pathname.endsWith('/firebase_firestore.js')) {
          url.searchParams.set('fixtureOriginal', '')
          return route.fulfill({
            contentType: 'text/javascript',
            body: firestoreFixture(url.pathname + url.search),
          })
        }
        if (url.pathname === '/catalog.json') return route.fulfill({ json: [] })
        const body = services[url.pathname]
        if (body) {
          url.searchParams.set('fixtureOriginal', '')
          const original = body.includes('fixtureOriginal')
            ? ''
            : `export * from ${JSON.stringify(url.pathname + url.search)};\n`
          return route.fulfill({
            contentType: 'text/javascript',
            body: original + body,
          })
        }
        return route.continue()
      })
    },
  }
}
