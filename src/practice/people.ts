// Ids hold only letters and digits, like real Firebase ids: following someone refuses
// any other id. scripts/practice-setup.sh creates the same six accounts.
export const practicePeople = [
  {
    id: 'practiceMemberOne',
    handle: 'practice-member-one',
    name: 'Member one',
    email: 'practice-member-one@example.com',
  },
  {
    id: 'practiceMemberTwo',
    handle: 'practice-member-two',
    name: 'Member two',
    email: 'practice-member-two@example.com',
  },
  {
    id: 'practiceSiteAdmin',
    handle: 'practice-site-admin',
    name: 'Site admin',
    email: 'practice-site-admin@example.com',
  },
  {
    id: 'practiceCompanyAdmin',
    handle: 'practice-company-admin',
    name: 'Company admin',
    email: 'practice-company-admin@example.com',
  },
  {
    id: 'practiceCompanyMember',
    handle: 'practice-company-member',
    name: 'Company member',
    email: 'practice-company-member@example.com',
  },
  {
    id: 'practiceBrandNew',
    handle: 'practice-brand-new',
    name: 'Brand new person',
    email: 'practice-brand-new@example.com',
  },
] as const
