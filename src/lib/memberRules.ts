/**
 * What a company can switch off for everyone on its email domain
 * (docs/ENTERPRISE.md, "Member rules"). `firestore.rules` holds the same list
 * and decides; tests/member-rules.test.ts keeps the two in step. Pure, so the
 * startup bundle can import it.
 */
export const MEMBER_FEATURES = [
  {
    id: 'browse',
    group: 'Public site',
    name: 'Browse and download public items',
    help: 'See, copy and download agents, skills and councils that anyone can find. Works while someone is signed in with their company account.',
  },
  {
    id: 'save',
    group: 'Public site',
    name: 'Save and create items',
    help: 'Save copies of public items and make or edit private ones.',
  },
  {
    id: 'public',
    group: 'Sharing',
    name: 'Publish publicly',
    help: 'Share agents, skills, councils and stacks with everyone.',
  },
  {
    id: 'friends',
    group: 'Sharing',
    name: 'Share with friends',
    help: 'Share items with people they follow who follow them back.',
  },
  {
    id: 'comment',
    group: 'Community',
    name: 'Comment',
    help: 'Write comments on agents and skills.',
  },
  {
    id: 'vote',
    group: 'Community',
    name: 'Vote',
    help: 'Give a thumbs up or thumbs down.',
  },
  {
    id: 'follow',
    group: 'Community',
    name: 'Follow people',
    help: 'Follow other accounts.',
  },
  {
    id: 'rooms_open',
    group: 'Community',
    name: 'Open rooms',
    help: 'See the chat rooms and read messages. Turning this off blocks Rooms completely, posting included.',
  },
  {
    id: 'rooms',
    group: 'Community',
    name: 'Post in rooms',
    help: 'Write messages in the chat rooms.',
  },
  {
    id: 'profile',
    group: 'Account',
    name: 'Edit their profile',
    help: 'Change their username, name, picture, bio and links.',
  },
  {
    id: 'stacks',
    group: 'Account',
    name: 'Use stacks',
    help: 'Choose which AI app covers which of their items.',
  },
  {
    id: 'connector',
    group: 'Account',
    name: 'Connect AI apps',
    help: 'Use their account through the MCP connector (AI connection). Turning this off also cuts off apps that are already connected.',
  },
  {
    id: 'library_add',
    group: 'Company library',
    name: 'Add to the company library',
    help: 'Upload agents and skills for the team. Members can only ever edit or delete what they uploaded.',
  },
  {
    id: 'library_download',
    group: 'Company library',
    name: 'Download from the company library',
    help: 'Download the team’s agents and skills. While this is off, members still see what is in the library.',
  },
] as const

export type MemberFeature = (typeof MEMBER_FEATURES)[number]['id']

export const isMemberFeature = (value: unknown): value is MemberFeature =>
  MEMBER_FEATURES.some(({ id }) => id === value)

export const COMPANY_OFF_TEXT =
  'Your company has this turned off. Please contact your administrator.'
