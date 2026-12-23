import { config } from './config.js';
import { createSupabaseBackend, createPreviewBackend, AppError } from './core/index.js';
import { html, icon, toast } from './ui.js';
import * as account from './screens/account.js';
import { browse, offeringDetail } from './screens/investments.js';
import { home, portfolio, activity, profile } from './screens/dashboard.js';

// A screen has: title, load(ctx, id) for its data, render(ctx, data) for its
// markup, and mount(root, ctx, data) for its events. Only render and title are required.
const PUBLIC = {
  '/login': account.login,
  '/create-account': account.createAccount,
  '/check-email': account.checkEmail,
  '/forgot-password': account.forgotPassword,
};
const PRIVATE = {
  '/home': home, '/browse': browse, '/portfolio': portfolio,
  '/activity': activity, '/profile': profile, '/new-password': account.newPassword,
};
const TABS = [['home', 'Home'], ['browse', 'Browse'], ['portfolio', 'Portfolio'], ['activity', 'Activity'], ['profile', 'Profile']];

const screenArea = document.getElementById('screen');
const landing = { title: 'Investor portal', render: ((markup) => () => markup)(screenArea.innerHTML) };
const tabs = document.getElementById('tabs');
const headerLinks = document.getElementById('header-links');

// Links in Supabase emails come back as #access_token=...&type=recovery or
// #error_code=... Read them before the Supabase client clears the address.
const emailLink = new URLSearchParams(location.hash.startsWith('#/') ? '' : location.hash.slice(1));
const backend = createBackend();

const ctx = { backend, user: null, toast, go, reload: () => show({ keepScroll: true }), enterApp, leaveApp };
let wanted = null; // the private page someone asked for before logging in
let latest = 0;

function createBackend() {
  if (!config.supabaseUrl) return createPreviewBackend(safeStorage());
  const client = window.supabase.createClient(config.supabaseUrl, config.supabaseKey);
  return createSupabaseBackend(client, { redirectTo: location.origin + location.pathname });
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
async function enterApp() {
  ctx.user = await backend.getUser();
  const next = wanted || '/home';
  wanted = null;
  go(next);
}
function leaveApp() {
  ctx.user = null;
  wanted = null;
  go('/');
}

function find(current) {
  if (current === '/') return { screen: landing };
  if (PUBLIC[current]) return { screen: PUBLIC[current] };
  if (PRIVATE[current]) return { screen: PRIVATE[current], isPrivate: true };
  const match = current.match(/^\/browse\/([\w-]+)$/);
  if (match) return { screen: offeringDetail, id: match[1], isPrivate: true };
  return { screen: { title: 'Page not found', render: () => html`<h1>Page not found</h1><p><a href="#/">Go to the start</a></p>` } };
}

async function show({ keepScroll = false } = {}) {
  const turn = ++latest;
  const current = path();
  const { screen, id, isPrivate } = find(current);

  if (isPrivate && !ctx.user) {
    wanted = current === '/new-password' ? null : current;
    location.replace('#/login');
    return;
  }
  if (ctx.user && ['/login', '/create-account'].includes(current)) {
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
  document.title = `${screen.title} | EquiFi`;
  if (data !== null) screen.mount?.(root, ctx, data);
  root.querySelector('#retry')?.addEventListener('click', () => show());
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
  document.body.classList.toggle('in-app', Boolean(inApp));
  tabs.hidden = !inApp;
  tabs.innerHTML = html`${TABS.map(([key, label]) => html`<a href="#/${key}"
    ${current.split('/')[1] === key ? html`aria-current="page"` : ''}>${icon(key)}<span>${label}</span></a>`)}`;
  headerLinks.innerHTML = ctx.user
    ? html`${!inApp && html`<a href="#/home">Your account</a>`}<button type="button" class="link" data-sign-out>Log out</button>`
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

async function start() {
  document.getElementById('preview-bar').hidden = !backend.isPreview;
  try {
    ctx.user = await backend.getUser();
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
    show();
  });
  window.addEventListener('hashchange', () => show());
  await show();
}
start();
