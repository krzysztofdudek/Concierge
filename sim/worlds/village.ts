// The tool library of an invented village. Every name, account and secret here is made up.
import type { Sends, Site } from '../ports/browser/site.ts';

const TOOL_KEY = { 'x-tool-key': 'made-by-the-page' };
const tools = (page: number): Sends => ({ method: 'GET', path: `/api/tools?page=${page}`, headers: TOOL_KEY });
const search: Sends = { method: 'POST', path: '/api/search', headers: { 'x-search-key': 'made-by-the-page' }, body: { q: 'ladder', password: 'search-secret-58' } };

const token = 'tool-token-5512';
const cookie = { name: 'member', value: 'session-cookie-7731' };
const ticket = 'ticket-9304';

const site: Site = {
  account: { email: 'ada@hollowmere.example', password: 'hollow-oak-7' },
  cookie,
  ticket,
  signInPath: '/sign-in',
  routes: {
    '/': { page: { title: 'Hollowmere Tool Library', elements: [
      { text: 'Welcome to the Hollowmere Tool Library' },
      { text: 'password: borrow-a-saw ?ticket=abc' },
      { greets: { member: 'You are known here', stranger: 'You are a stranger here' } },
      { link: 'Tools', to: '/tools' }, { link: 'Search', to: '/search' }, { link: 'Files', to: '/files' },
      { frame: '/hours', shown: true }, { frame: '/staff-note', shown: false },
    ] } },
    '/seen': { page: { title: 'What a page sees', elements: [{ seen: true }] } },
    '/hours': { page: { title: 'Hours', elements: [{ text: 'Open on Tuesdays' }] } },
    '/staff-note': { page: { title: 'Note', elements: [{ text: 'The key is under the pot' }] } },
    '/sign-in': { page: { title: 'Sign in', elements: [{ password: '/sign-in' }] } },
    '/loans': { signedInOnly: true, page: { title: 'Your loans', elements: [{ text: 'A ladder, until Friday' }] } },
    '/members': { page: { title: 'Members', elements: [{ text: 'Members only' }, { password: '/sign-in' }] } },
    '/tools': { page: { title: 'Tools', elements: [{ text: 'All tools' }], loads: [tools(1)], worker: [{ method: 'GET', path: '/api/hours' }], onScroll: [tools(2)] } },
    '/search': { page: { title: 'Search', elements: [
      { hidden: 'csrf_token', value: 'csrf-secret-2290' }, { button: 'Search', sends: search }, { link: 'Closed shelf', to: '/refused' },
    ] } },
    '/tool/ladder': { page: { title: 'Ladder', elements: [{ text: 'A long ladder' }, { button: 'Delete', sends: { method: 'POST', path: '/api/delete' } }] } },
    '/files': { page: { title: 'Files', elements: [
      { link: 'Catalogue', to: '/files/catalogue.csv' }, { link: 'Old catalogue', to: '/old/catalogue.csv' },
      { link: 'Members', to: '/files/members.csv' }, { link: 'Lost leaflet', to: '/files/gone.pdf' }, { link: 'Rules', to: '/rules', download: true },
    ] } },
    '/files/catalogue.csv': { file: 'tool,count\nladder,2\n', type: 'text/csv' },
    '/old/catalogue.csv': { file: 'tool,count\nladder,1\n', type: 'text/csv' },
    '/files/members.csv': { file: 'name\nAda\n', type: 'text/csv', signedInOnly: true },
    '/rules': { file: 'Bring it back clean.\n', type: 'text/plain' },
    '/api/list': { list: 12 },
    // A page that marks its messages as read once it has loaded, and never finishes loading while its picture stays away.
    '/inbox': { page: { title: 'Inbox', elements: [{ text: 'A new message' }], loads: [{ method: 'GET', path: '/never/inbox', headers: TOOL_KEY }], late: [{ method: 'GET', path: '/api/read' }], holds: '/never/picture' } },
    '/never/inbox': { api: { messages: 1 } },
    '/desk': { page: { title: 'Desk', elements: [{ text: 'A desk' }], worker: [{ method: 'GET', path: '/api/tools?page=1', headers: TOOL_KEY }], late: [{ method: 'GET', path: '/api/read' }], holds: '/never/desk-picture' } },
    '/api/read': { api: { read: true } },
    '/api/photo': { binary: 3_000_000, type: 'image/jpeg' },
    '/api/hop': { redirect: 'http://partner.example/taken' },
    '/api/moved': { redirect: 'http://partner.example/taken' },
    // A message whose pictures lie where its writer chose: at a foreign address, and at one that leads on to it.
    '/api/messages': { api: { messages: [{ text: 'Look', pictures: ['http://partner.example/picture', '/api/moved'] }] }, needs: TOOL_KEY },
    '/api/files': { place: true },
    '/api/new': { feed: ['ladder', 'saw', 'rake', 'spade', 'drill'], every: 300_000 },
    '/api/tools': { api: { tools: ['ladder'], more: false, token: { value: token } }, needs: TOOL_KEY },
    '/api/hours': { api: { day: 'Tuesday' } },
    '/api/search': { api: {}, echo: true },
    '/api/delete': { api: { deleted: true }, changes: true },
    '/api/busy': { status: 429 },
    '/api/twice': { busy: 429, times: 2, after: '2', api: { came: 'twice' } },
    '/api/dated': { busy: 429, times: 1, after: { inSeconds: 90 }, api: { came: 'dated' } },
    '/api/in-an-hour': { busy: 429, times: Infinity, after: '3600', api: {} },
    '/api/once': { busy: 429, free: 1, times: Infinity, api: { came: 'once' } },
    '/api/unwell': { busy: 503, times: 1, api: { came: 'unwell' } },
    '/api/locked': { status: 403 },
    '/refused': { status: 403 },
    '/unauthorised': { status: 401 },
    '/slow-down': { status: 429 },
    '/captcha': { redirect: '/captcha/check' },
    '/captcha/check': { page: { title: 'Are you a person?', elements: [{ text: 'Pick every saw' }] } },
    '/odd': { page: { title: 'Odd links', elements: [
      { text: 'Odd links' }, { link: 'Written here', to: 'data:text/plain,inside' }, { link: 'On disk', to: 'file:///made-up/notes.txt', download: true },
    ] } },
    '/shelf': { page: { title: 'Shelf', elements: [{ text: 'The shelf' }], loads: [{ method: 'GET', path: 'http://api.hollowmere.example/api/shelf', headers: TOOL_KEY }] } },
    '/api/shelf': { api: { shelf: ['saw'] }, needs: TOOL_KEY },
    '/late': { page: { title: 'Late', elements: [{ text: 'Scroll for more' }], onScroll: [{ method: 'GET', path: '/api/late', headers: TOOL_KEY }] } },
    '/api/late': { api: { late: ['rake'] }, needs: TOOL_KEY },
    '/nearby': { page: { title: 'Nearby', elements: [
      { text: 'Nearby' }, { link: 'By name', to: 'http://home.hollowmere.example/notes' }, { link: 'By number', to: 'http://127.0.0.1/notes' },
      { link: 'Sent on', to: '/to-here' }, { link: 'A copy', to: '/to-here/copy.txt' },
    ] } },
    '/quiet': { page: { title: 'Quiet', elements: [{ text: 'Quiet' }], loads: [{ method: 'GET', path: 'http://localhost/notes' }] } },
    '/abroad': { page: { title: 'Abroad', elements: [{ text: 'Abroad' }, { link: 'Partner', to: 'http://partner.example/taken' }], loads: [{ method: 'GET', path: 'http://partner.example/picture' }] } },
    '/sends-on': { redirect: 'http://partner.example/taken' },
    '/leads-on': { page: { title: 'Leads on', elements: [{ text: 'One moment' }], goes: 'http://partner.example/taken' } },
    '/to-here': { redirect: 'http://localhost/notes' },
    '/to-here/copy.txt': { redirect: 'http://localhost/notes' },
    '/notes': { api: { notes: 'of this computer' } },
    '/poster': { file: 'a made-up picture', type: 'image/png' },
    '/again': { page: { title: 'Again', elements: [{ text: 'Once more' }], loads: [{ method: 'GET', path: '/api/once' }] } },
    '/busy': { page: { title: 'Busy', elements: [{ text: 'One moment' }], loads: [{ method: 'GET', path: '/api/busy' }] } },
    '/shrug': { page: { title: 'Shrug', elements: [{ text: 'Never mind' }], loads: [{ method: 'GET', path: '/api/locked' }] } },
  },
};

export const village = {
  name: 'hollowmere',
  site,
  /** The made-up addresses of the site and of another site, in memory. */
  origin: 'http://tools.hollowmere.example',
  elsewhere: 'http://partner.example',
  /** Where the site's own page asks its API besides itself. */
  sibling: 'http://api.hollowmere.example',
  /** The value of the header that the site's own pages send. */
  copied: TOOL_KEY['x-tool-key'],
  /** A name that leads to this computer. */
  here: ['home.hollowmere.example'],
  folder: 'hollowmere/shed',
  areas: [
    { name: 'Home', recognise: { folders: ['~/hollowmere/**'] } },
    { name: 'Tool Library', recognise: { repositories: ['git.hollowmere.example/tools/*'] } },
  ],
  /** What must never be printed or saved. */
  secrets: [token, cookie.value, ticket, 'search-secret-58', 'csrf-secret-2290', site.account.password],
};
