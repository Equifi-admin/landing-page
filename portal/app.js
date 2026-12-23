import { createClient } from '@supabase/supabase-js';
import { config } from './config.js';
import { createSupabaseBackend, createAdminBackend, createPreviewBackend, withCache, AppError } from './core/index.js';
import { html, icon, toast } from './ui.js';
import * as account from './screens/account.js';
import { browse, offeringDetail } from './screens/investments.js';
import { home, portfolio, activity, profile } from './screens/dashboard.js';
import { phoneLogin } from './screens/phone.js';
import { connectBank } from './screens/banks.js';
import { listings, listingForm, users, userDetail } from './screens/admin.js';

// A screen has: title, load(ctx, id) for its data, render(ctx, data) for its
// markup, and mount(root, ctx, data) for its events. Only render and title are required.
const PUBLIC = {
  '/login': account.login,
  '/login-code': phoneLogin,
  '/create-account': account.createAccount,
  '/check-email': account.checkEmail,
  '/forgot-password': account.forgotPassword,
};
const PRIVATE = {
  '/home': home, '/browse': browse, '/portfolio': portfolio,
  '/activity': activity, '/profile': profile, '/profile/connect-bank': connectBank, '/new-password': account.newPassword,
};
// Shown only to admins. The database refuses these actions from anyone else.
const ADMIN = {
  '/admin/listings': listings, '/admin/listings/new': listingForm, '/admin/users': users,
};
const TABS = [['home', 'Home'], ['browse', 'Browse'], ['portfolio', 'Portfolio'], ['activity', 'Activity'], ['profile', 'Profile']]
  .map(([key, label]) => [`/${key}`, label, key]);
const ADMIN_TABS = [['/admin/listings', 'Listings', 'listings'], ['/admin/users', 'Users', 'users'], ['/home', 'My account', 'back']];

const screenArea = document.getElementById('screen');
const landing = { title: 'Investor portal', render: ((markup) => () => markup)(screenArea.innerHTML) };
const tabs = document.getElementById('tabs');
const headerLinks = document.getElementById('header-links');

// Links in Supabase emails come back as #access_token=...&type=recovery or
// #error_code=... Read them before the Supabase client clears the address.
const emailLink = new URLSearchParams(location.hash.startsWith('#/') ? '' : location.hash.slice(1));
const { backend, admin } = createBackends();

const ctx = { backend, admin, user: null, isAdmin: false, toast, go, reload: () => show({ keepScroll: true }), checkAdmin, enterApp, leaveApp };
let wanted = null; // the private page someone asked for before logging in
let latest = 0;
let adminCheck = Promise.resolve();
let drawn = null; // what drawFrame last showed

function createBackends() {
  if (!config.supabaseUrl) return { backend: withCache(createPreviewBackend(safeStorage())) };
  const client = createClient(config.supabaseUrl, config.supabaseKey);
  return {
    backend: withCache(createSupabaseBackend(client, { redirectTo: location.origin + location.pathname })),
    admin: createAdminBackend(client),
  };
}

/** Some browsers block localStorage. The preview then lasts until the page closes. */
function safeStorage() {
  try {
    localStorage.setItem('equifi-test', '1');
    localStorage.removeItem('equifi-test');
    return localStorage;
  } catch {
    const memory = new Map();
    return { getItem: (key) => memory.get(key) ?? null, setItem: (key, value) => { memory.set(key, value); } };
  }
}

function path() { return location.hash.startsWith('#/') ? location.hash.slice(1) : '/'; }
function go(to) {
  if (path() === to) show();
  else location.hash = to;
}
async function loadUser() {
  ctx.user = await backend.getUser();
  ctx.isAdmin = false;
  if (!ctx.user) return;
  // Runs alongside the page's own data. Only the admin pages wait for it.
  adminCheck = backend.isAdmin().then((isAdmin) => {
    ctx.isAdmin = isAdmin;
    if (isAdmin && drawn) drawFrame(...drawn);
  });
  adminCheck.catch(() => {}); // an admin page reports the problem; elsewhere the link just stays hidden
}
/** Waits until it is known whether this person is an admin. */
async function checkAdmin() {
  await adminCheck.catch(() => {}); // unknown counts as no
  return ctx.isAdmin;
}
async function enterApp() {
  await loadUser();
  const next = wanted || '/home';
  wanted = null;
  go(next);
}
function leaveApp() {
  ctx.user = null;
  ctx.isAdmin = false;
  wanted = null;
  go('/');
}

function find(current) {
  if (current === '/') return { screen: landing };
  if (PUBLIC[current]) return { screen: PUBLIC[current] };
  if (PRIVATE[current]) return { screen: PRIVATE[current], isPrivate: true };
  if (current.startsWith('/admin/') && (ctx.isAdmin || !ctx.user)) {
    if (ADMIN[current]) return { screen: ADMIN[current], isPrivate: true };
    const [, section, id] = current.match(/^\/admin\/(listings|users)\/([\w-]+)$/) || [];
    if (section) return { screen: section === 'listings' ? listingForm : userDetail, id, isPrivate: true };
  }
  const match = current.match(/^\/browse\/([\w-]+)$/);
  if (match) return { screen: offeringDetail, id: match[1], isPrivate: true };
  return { screen: { title: 'Page not found', render: () => html`<h1>Page not found</h1><p><a href="#/">Go to the start</a></p>` } };
}

async function show({ keepScroll = false } = {}) {
  const turn = ++latest;
  const current = path();
  if (current.startsWith('/admin/') && ctx.user) {
    backend.clearCache(); // changes made here should show up in the investor pages
    try {
      await adminCheck;
    } catch {
      adminCheck = backend.isAdmin().then((isAdmin) => { ctx.isAdmin = isAdmin; });
      await adminCheck.catch((error) => toast(error.message));
    }
    if (turn !== latest) return;
  }
  const { screen, id, isPrivate } = find(current);

  if (isPrivate && !ctx.user) {
    wanted = current === '/new-password' ? null : current;
    location.replace('#/login');
    return;
  }
  if (ctx.user && ['/login', '/login-code', '/create-account'].includes(current)) {
    location.replace('#/home');
    return;
  }

  let data;
  let output;
  try {
    if (screen.load) {
      screenArea.setAttribute('aria-busy', 'true');
      data = await screen.load(ctx, id);
    }
    output = screen.render(ctx, data);
  } catch (error) {
    if (turn !== latest) return;
    if (error instanceof AppError && error.code === 'not_signed_in') {
      ctx.user = null;
      ctx.isAdmin = false;
      show();
      return;
    }
    if (!(error instanceof AppError)) console.error(error);
    output = html`<h1>We couldn’t load this page</h1><p>${error instanceof AppError ? error.message : 'Something went wrong.'}</p>
      <p><button type="button" class="btn" id="retry">Try again</button></p>`;
    data = null;
  }
  if (turn !== latest) return; // someone has already moved on to another page

  drawFrame(current, isPrivate && current !== '/new-password');
  // A fresh element each time, so listeners from the last screen can't linger.
  const root = document.createElement('div');
  root.innerHTML = output;
  screenArea.replaceChildren(root);
  screenArea.removeAttribute('aria-busy');
  document.documentElement.classList.remove('starting');
  document.title = `${screen.title} | EquiFi`;
  if (data !== null) screen.mount?.(root, ctx, data);
  root.querySelector('#retry')?.addEventListener('click', () => { backend.clearCache(); show(); });
  if (!keepScroll) {
    window.scrollTo(0, 0);
    const heading = root.querySelector('h1');
    if (started && heading) {
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
    }
  }
  started = true;
}
let started = false;

function drawFrame(current, inApp) {
  drawn = [current, inApp];
  document.body.classList.toggle('in-app', Boolean(inApp));
  tabs.hidden = !inApp;
  const inAdmin = current.startsWith('/admin/');
  tabs.classList.toggle('admin', inAdmin);
  tabs.innerHTML = html`${(inAdmin ? ADMIN_TABS : TABS).map(([to, label, image]) => html`<a href="#${to}"
    ${current === to || current.startsWith(`${to}/`) ? html`aria-current="page"` : ''}>${icon(image)}<span>${label}</span></a>`)}`;
  headerLinks.innerHTML = ctx.user
    ? html`${!inApp && html`<a href="#/home">Your account</a>`}${inApp && ctx.isAdmin && !inAdmin && html`<a href="#/admin/listings">Admin</a>`}<button type="button" class="link" data-sign-out>Log out</button>`
    : html`<a href="#/login">Log in</a><a class="btn small-btn" href="#/create-account">Create account</a>`;
}

document.addEventListener('click', async (event) => {
  const reveal = event.target.closest('[data-reveal]');
  if (reveal) {
    const input = document.getElementById(reveal.dataset.reveal);
    const visible = input.type === 'password';
    input.type = visible ? 'text' : 'password';
    reveal.textContent = visible ? 'Hide' : 'Show';
    reveal.setAttribute('aria-pressed', visible);
  }
  if (event.target.closest('[data-sign-out]')) {
    try {
      await backend.signOut();
      leaveApp();
    } catch (error) {
      toast(error.message);
    }
  }
});

// Looks for a newer version of the portal at most every five minutes.
const version = (text) => text.match(/app\.js\?v=(\w+)/)?.[1];
const runningVersion = version(import.meta.url);
let updateReady = false;
let lastCheck = Date.now();
async function checkForUpdate() {
  if (!runningVersion || updateReady || Date.now() - lastCheck < 5 * 60 * 1000) return;
  lastCheck = Date.now();
  try {
    // Skips the browser's stored copy and replaces it, so the reload gets the new page.
    const response = await fetch(location.pathname + location.search, { cache: 'no-cache' });
    const newest = response.ok && version(await response.text());
    updateReady = Boolean(newest) && newest !== runningVersion;
  } catch { /* offline: try again later */ }
}

async function start() {
  document.getElementById('preview-bar').hidden = !backend.isPreview;
  try {
    await loadUser();
  } catch (error) {
    toast(error.message);
  }
  if (emailLink.has('error_code') || emailLink.has('error')) {
    toast(new AppError('link_expired').message);
    history.replaceState(null, '', '#/login');
  } else if (emailLink.get('type') === 'recovery' && ctx.user) {
    history.replaceState(null, '', '#/new-password');
  } else if (emailLink.has('access_token')) {
    history.replaceState(null, '', ctx.user ? '#/home' : '#/login');
  }
  // Signing out in another tab should sign this one out too.
  backend.onUserChange((user) => {
    if (user || !ctx.user) return;
    ctx.user = null;
    ctx.isAdmin = false;
    show();
  });
  window.addEventListener('hashchange', () => {
    // Changing page is a safe moment to switch: nothing is half typed.
    if (updateReady) location.reload();
    else show();
    checkForUpdate();
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) checkForUpdate(); });
  await show();
}
start();
