/**
 * The pages and reader questions `reader-questions.integration.test.ts` runs
 * against the PostgreSQL engine: a small copy of a real documentation set's
 * shape. Bodies say what the page is about, in the page's own ruled words, so a
 * question that only matches through another name has to match through
 * `aliases`.
 */

export interface FixturePage {
  readonly title: string
  readonly headings: readonly string[]
  readonly body: string
  readonly properties: Readonly<Record<string, readonly string[]>>
  readonly aliases?: readonly string[]
}

export interface ReaderQuestion {
  readonly question: string
  readonly answer: string
}

const guide = (area: string) => ({
  kind: ['guide'],
  area: [area],
  state: ['current'],
  audience: ['engineering'],
})
const decision = (area: string, state = 'current') => ({
  kind: ['decision'],
  area: [area],
  state: [state],
  audience: ['engineering'],
})
const concept = (area: string) => ({
  kind: ['concept'],
  area: [area],
  state: ['current'],
  audience: ['engineering'],
})
const design = (area: string) => ({
  kind: ['design'],
  area: [area],
  state: ['current'],
  audience: ['engineering', 'product'],
})

export const PAGES: readonly FixturePage[] = [
  {
    title: 'Add a channel',
    headings: ['Describe the platform', 'Register the channel'],
    body: 'Steps for connecting a new booking platform: write its descriptor, register it and run the conformance suite.',
    properties: guide('channels'),
  },
  {
    title: 'Add a platform mock',
    headings: ['Record the exchanges', 'Wire the mock'],
    body: 'A simulated platform lets tests run without the real one. Record its exchanges and serve them from the mock kit.',
    properties: guide('testing'),
  },
  {
    title: 'Add a tenant table',
    headings: ['Tenant id and row level security'],
    body: 'Every table that holds a customer’s data carries a tenant id and a row level security policy. Add the migration, then the policy.',
    properties: guide('database'),
  },
  {
    title: 'Add an API route',
    headings: ['Declare the capability', 'Write the handler'],
    body: 'A route with no declared capability does not start. Declare it, validate the input and return the right status.',
    properties: guide('api'),
  },
  {
    title: 'Add an outbound send',
    headings: ['Mark the slice dirty', 'Describe the request'],
    body: 'Anything sent to a platform goes out through the transport stack. Mark the slice dirty and let the reconciler decide what to send.',
    properties: guide('channels'),
  },
  {
    title: 'Handle a platform delivery',
    headings: ['Persist before answering'],
    body: 'When a platform calls us, the gateway keeps the delivery in the durable log before it answers 200.',
    properties: guide('channels'),
  },
  {
    title: 'Choosing your pricing model',
    headings: ['Per night', 'Per stay', 'Owner pricing'],
    body: 'The pricing models a property can use and how to pick between them for a hotel or a holiday home.',
    properties: { ...guide('pricing'), audience: ['support', 'engineering'] },
  },
  {
    title: 'Credential keys',
    headings: ['Rotation', 'Where keys live'],
    body: 'Platform credentials are sealed under a key. Rotate the key in steps so nothing is unreadable at any point.',
    properties: { ...guide('security'), kind: ['runbook'] },
  },
  {
    title: 'Bookings made by hand',
    headings: ['Selling a room or a stay', 'Who may do it'],
    body: 'A booking entered by a person rather than arriving from a platform. It takes the nights like any other booking.',
    properties: design('bookings'),
    aliases: ['manual booking', 'hand booking'],
  },
  {
    title: 'Moving a guest',
    headings: ['To another property', 'Bringing a booking in over a block'],
    body: 'A guest can be moved to another property when the first is no longer available. A booking can take over nights a block holds.',
    properties: design('bookings'),
    aliases: ['takeover', 'brought in', 'taking over a block'],
  },
  {
    title: 'Moving to Harbor',
    headings: ['Listings from another manager', 'Existing bookings'],
    body: 'How an owner’s listings and the bookings they already have come across from another manager.',
    properties: design('onboarding'),
  },
  {
    title: 'Every night taken is an occupancy row',
    headings: ['The exclusion constraint', 'Overbooking'],
    body: 'No overlapping confirmed stays: a double booking is rejected by the database and starts the overbooking workflow.',
    properties: decision('bookings'),
    aliases: ['double booking', 'overbooking'],
  },
  {
    title: 'Pricing rules live in the tenant database',
    headings: ['Append only', 'Supersede, never update'],
    body: 'A pricing rule is never changed in place. A new rule supersedes the old one so any quote can be reproduced.',
    properties: decision('pricing', 'superseded'),
  },
  {
    title: 'Level-triggered reconciliation',
    headings: ['Desired and applied state'],
    body: 'The system compares desired state with applied state and closes the gap, rather than reacting to events.',
    properties: decision('channels'),
    aliases: ['reconciler', 'why not events'],
  },
  {
    title: 'Slices and fingerprints',
    headings: ['What a slice is', 'Fingerprinting by inputs'],
    body: 'A slice is the part of a listing sent to a platform in one request, identified by a hash of its inputs.',
    properties: concept('channels'),
  },
  {
    title: 'The loop',
    headings: ['Compare, then send'],
    body: 'How the engine decides what to send to Airbnb: it compares the state the peer should have with what it last accepted.',
    properties: concept('channels'),
  },
  {
    title: 'One API, JSON:API',
    headings: ['Dated versions', 'The version header'],
    body: 'The API follows JSON:API exactly and is versioned by a dated header pinned to each credential.',
    properties: decision('api'),
  },
  {
    title: 'Money across currencies',
    headings: ['Home currency', 'Rate date and source'],
    body: 'Amounts in different currencies are never added together, and no rate is ever invented.',
    properties: decision('finance'),
  },
  {
    title: 'Keeping data apart',
    headings: ['Tenants', 'Row level security'],
    body: 'One customer’s records are separated from another’s by a tenant id on every row and a policy the database enforces.',
    properties: concept('security'),
    aliases: ['tenant isolation', 'data isolation'],
  },
  {
    title: 'Search',
    headings: ['Who may see a result'],
    body: 'Search hides what a caller may not read: the permission check runs inside the query, before ranking.',
    properties: concept('search'),
  },
  {
    title: 'Credentials to platforms',
    headings: ['Storage', 'Refresh'],
    body: 'Channel credentials are owned by a binding, sealed at rest and refreshed before they expire.',
    properties: decision('security'),
  },
  {
    title: 'Our own sign-in and enterprise SSO',
    headings: ['Sessions', 'A company’s identity provider'],
    body: 'People sign in with a password or a passkey. A company can use its own identity provider through single sign-on.',
    properties: decision('security'),
    aliases: ['login', 'SSO', 'single sign-on'],
  },
  {
    title: 'Channels stories',
    headings: ['Disabling a channel', 'Closed nights'],
    body: 'What happens to nights a channel keeps closed when the connection is disabled: pausing keeps them closed, disabling asks what to do.',
    properties: {
      kind: ['story'],
      area: ['channels'],
      state: ['current'],
      audience: ['support', 'product'],
    },
  },
  {
    title: 'Glossary',
    headings: ['A guest’s payments', 'Tenants and accounts', 'Sites and channels'],
    body: 'Words the product uses. A deposit is the first payment of a stay; a bond is held separately. A tenant is an account. A channel is a site a property is listed on.',
    properties: {
      kind: ['reference'],
      area: ['product'],
      state: ['current'],
      audience: ['everyone'],
    },
    aliases: ['deposit', 'bond', 'tenant', 'account', 'site'],
  },
]

export const QUESTIONS: readonly ReaderQuestion[] = [
  { question: 'How do I add a channel?', answer: 'Add a channel' },
  { question: 'How do I add a mock of a platform for tests?', answer: 'Add a platform mock' },
  {
    question: 'How do I add a table that holds a customer’s data?',
    answer: 'Add a tenant table',
  },
  { question: 'How do I add an API route?', answer: 'Add an API route' },
  { question: 'How do I send something out to a platform?', answer: 'Add an outbound send' },
  {
    question: 'How do I handle a call a platform makes to us?',
    answer: 'Handle a platform delivery',
  },
  { question: 'How do I choose between pricing models?', answer: 'Choosing your pricing model' },
  { question: 'How do I rotate a credential key?', answer: 'Credential keys' },
  { question: 'How do I sell a room or a stay by hand?', answer: 'Bookings made by hand' },
  { question: 'How do I move a guest to another property?', answer: 'Moving a guest' },
  {
    question: 'How do an owner’s listings move over from another manager?',
    answer: 'Moving to Harbor',
  },
  {
    question: 'What happens when two guests are double booked?',
    answer: 'Every night taken is an occupancy row',
  },
  {
    question: 'Why is a pricing rule never updated in place?',
    answer: 'Pricing rules live in the tenant database',
  },
  {
    question: 'Why does Harbor compare state instead of reacting to events?',
    answer: 'Level-triggered reconciliation',
  },
  { question: 'What is a slice, and why is it fingerprinted?', answer: 'Slices and fingerprints' },
  { question: 'How does Harbor decide what to send to Airbnb?', answer: 'The loop' },
  {
    question: 'Why is the API JSON:API with a dated version header?',
    answer: 'One API, JSON:API',
  },
  {
    question: 'Why are amounts in different currencies never added up?',
    answer: 'Money across currencies',
  },
  {
    question: 'How is one customer’s data kept apart from another’s?',
    answer: 'Keeping data apart',
  },
  { question: 'How does search hide what a caller may not see?', answer: 'Search' },
  {
    question: 'How are channel credentials stored and refreshed?',
    answer: 'Credentials to platforms',
  },
  {
    question: 'How does sign-in work, and how does a company’s SSO fit?',
    answer: 'Our own sign-in and enterprise SSO',
  },
  {
    question: 'What happens to closed nights when a channel is disabled?',
    answer: 'Channels stories',
  },
  {
    question: 'How does a takeover work, when a booking is brought in over a block?',
    answer: 'Moving a guest',
  },
  { question: 'Where is a manual booking made?', answer: 'Bookings made by hand' },
  { question: 'Is a deposit the same as a bond?', answer: 'Glossary' },
  { question: 'Is a tenant an account, and is a site a channel?', answer: 'Glossary' },
]
