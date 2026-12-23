import { html, bindForm, field, confirmDialog } from '../ui.js';
import { formatCents, formatDate, summarize, buildActivity, canReserve, validateProfile, validatePassword,
  PASSWORD_MIN, US_STATES } from '../core/index.js';
import { offeringCard, bindSaveButtons, bindCancelButtons } from './investments.js';
import { bindPhone, phoneSection } from './phone.js';
import { bankSection, bindBanks, loadBanks } from './banks.js';

async function loadPortfolio({ backend }) {
  const [offerings, savedIds, holdings, transactions, reservations] = await Promise.all([
    backend.listOfferings(), backend.listSavedIds(), backend.listHoldings(),
    backend.listTransactions(), backend.listReservations(),
  ]);
  return { offerings, savedIds, holdings, transactions, reservations };
}
const nameOf = (offerings, id) => offerings.find((o) => o.id === id)?.name || 'An earlier investment';

const stats = (data) => {
  const s = summarize(data);
  return html`<dl class="stats">
    <div><dt>Invested</dt><dd>${formatCents(s.investedCents)}</dd></div>
    <div><dt>Income</dt><dd>${formatCents(s.distributionsCents)}</dd></div>
    <div><dt>Reserved</dt><dd>${formatCents(s.reservedCents)}</dd></div>
  </dl>`;
};

const ACTIVITY = {
  purchase: 'Bought shares', distribution: 'Income paid', sale: 'Sold shares', fee: 'Fee',
  reserved: 'Reserved shares', cancelled: 'Cancelled reservation',
};
const SIGN = { distribution: '+', sale: '+', fee: '−', purchase: '−' };
const activityList = (items, offerings) => html`<ul class="rows">${items.map((item) => html`<li>
  <div><strong>${ACTIVITY[item.kind]}</strong><p class="muted">${item.offeringId ? nameOf(offerings, item.offeringId) : 'Account'}</p></div>
  <div class="end"><span>${SIGN[item.kind]}${formatCents(item.amountCents)}</span><p class="muted">${formatDate(item.date)}</p></div></li>`)}</ul>`;

export const home = {
  title: 'Home',
  async load(ctx) {
    const [data, profile] = await Promise.all([loadPortfolio(ctx), ctx.backend.getProfile()]);
    return { ...data, profile };
  },
  render(ctx, data) {
    const { profile, offerings, savedIds, reservations } = data;
    const activity = buildActivity(data).slice(0, 4);
    const steps = [
      ['Create your account', true, '#/home'],
      ['Complete your profile', Boolean(profile.state && profile.goal && profile.accredited !== 'unknown'), '#/profile'],
      ['Save an investment you like', savedIds.length > 0, '#/browse'],
    ];
    if (reservations.length || offerings.some((o) => canReserve(o, { preview: ctx.backend.isPreview }))) {
      steps.push(['Reserve your first shares', reservations.length > 0, '#/browse']);
    }
    const open = offerings.filter((o) => o.status === 'open').slice(0, 3);
    const firstName = profile.fullName.split(' ')[0];
    return html`
      <h1>${firstName ? `Welcome, ${firstName}` : 'Welcome'}</h1>
      ${stats(data)}
      ${steps.some(([, done]) => !done) && html`<section><h2>Get started</h2>
        <ul class="rows">${steps.map(([label, done, href]) => html`<li class="${done ? 'done' : ''}">
          ${done ? html`<span>${label}</span><span class="muted">Done</span>` : html`<a href="${href}">${label}</a>`}</li>`)}</ul></section>`}
      <section><div class="section-head"><h2>Open now</h2><a href="#/browse">Browse all</a></div>
        ${open.length ? html`<ul class="grid">${open.map((o) => offeringCard(o, savedIds.includes(o.id)))}</ul>`
    : html`<p class="empty">Nothing is open right now. Check back soon.</p>`}</section>
      ${activity.length > 0 && html`<section><div class="section-head"><h2>Recent activity</h2><a href="#/activity">See all</a></div>
        ${activityList(activity, offerings)}</section>`}`;
  },
  mount(root, ctx) { bindSaveButtons(root, ctx); },
};

export const portfolio = {
  title: 'Portfolio',
  load: loadPortfolio,
  render({ backend }, data) {
    const { holdings, offerings, reservations } = data;
    const active = reservations.filter((r) => r.status === 'active');
    const total = holdings.reduce((sum, h) => sum + h.costCents, 0);
    return html`
      <h1>Portfolio</h1>
      ${stats(data)}
      <section><h2>Your investments</h2>
        ${holdings.length ? html`<ul class="rows">${holdings.map((h) => {
    const share = total ? Math.round((h.costCents / total) * 100) : 0;
    return html`<li class="holding">
            <div><a href="#/browse/${h.offeringId}">${nameOf(offerings, h.offeringId)}</a><p class="muted">${h.shares.toLocaleString('en-US')} shares</p></div>
            <div class="end"><span>${formatCents(h.costCents)}</span><p class="muted">${share}% of invested</p></div>
            <progress max="100" value="${share}" aria-label="Share of the money you invested"></progress></li>`;
  })}</ul><p class="small muted">Amounts show what you paid, not what the shares are worth today.</p>`
    : html`<p class="empty">You haven’t invested yet. <a href="#/browse">Browse investments</a></p>`}
        ${backend.isPreview && html`<p><button type="button" class="btn secondary" id="example">
          ${holdings.length ? 'Remove example portfolio' : 'Show example portfolio'}</button></p>`}
      </section>
      <section><h2>Your reservations</h2>
        ${active.length ? html`<ul class="rows">${active.map((r) => html`<li>
          <div><a href="#/browse/${r.offeringId}">${nameOf(offerings, r.offeringId)}</a>
            <p class="muted">${r.shares.toLocaleString('en-US')} shares, ${formatCents(r.shares * r.sharePriceCents)}</p></div>
          <button type="button" class="btn secondary small-btn" data-cancel="${r.id}"
            aria-label="Cancel reservation for ${nameOf(offerings, r.offeringId)}">Cancel</button></li>`)}</ul>`
    : html`<p class="empty">You have no reservations.</p>`}
      </section>`;
  },
  mount(root, ctx) {
    bindCancelButtons(root, ctx);
    root.querySelector('#example')?.addEventListener('click', async () => {
      await ctx.backend.toggleExamplePortfolio();
      await ctx.reload();
    });
  },
};

export const activity = {
  title: 'Activity',
  load: loadPortfolio,
  render(ctx, data) {
    const items = buildActivity(data);
    return html`<h1>Activity</h1>
      ${items.length ? activityList(items, data.offerings)
    : html`<p class="empty">Nothing here yet. Reservations, purchases and income will appear in this list.</p>`}`;
  },
};

export const profile = {
  title: 'Profile',
  async load(ctx) {
    const { backend } = ctx;
    const [details, banks, canText, user] = await Promise.all([
      backend.getProfile(), loadBanks(ctx), backend.canTextCodes(), backend.getUser(),
    ]);
    return { details, banks, canText, verifiedPhone: user?.phone };
  },
  render: ({ backend, user }, { details: p, banks, canText, verifiedPhone }) => html`<div class="medium">
    <h1>Profile</h1>
    <form id="details" novalidate>
      <h2>Your details</h2>
      ${field({ name: 'fullName', label: 'Full name', value: p.fullName, autocomplete: 'name' })}
      ${field({ name: 'email', label: 'Email', type: 'email', value: user.email, readonly: true, hint: 'To change your email, write to info@equifi.info.' })}
      <div class="pair">
        ${!canText && field({ name: 'phone', label: 'Phone (optional)', type: 'tel', value: p.phone, autocomplete: 'tel' })}
        ${field({ name: 'state', label: 'State', value: p.state, options: [['', 'Choose'], ...US_STATES.map((s) => [s, s])], autocomplete: 'address-level1' })}
      </div>
      <h2>Investing</h2>
      ${field({ name: 'goal', label: 'What matters most to you?', value: p.goal, options: [['', 'Choose'], ['income', 'Regular income'], ['growth', 'Long-term growth'], ['both', 'A mix of both']] })}
      ${field({ name: 'accredited', label: 'Are you an accredited investor?', value: p.accredited, options: [['unknown', 'Not sure'], ['yes', 'Yes'], ['no', 'No']], hint: 'In the US this depends mainly on income or net worth. Some offerings may be limited to accredited investors.' })}
      <label class="check"><input type="checkbox" name="notifyOfferings" ${p.notifyOfferings ? html`checked` : ''}>
        <span>Email me about new investments</span></label>
      <p class="form-status" role="alert"></p>
      <button class="btn" type="submit">Save changes</button>
    </form>
    ${canText && phoneSection(verifiedPhone)}
    ${bankSection(banks)}
    <form id="password-form" novalidate>
      <h2>Password</h2>
      <input type="hidden" autocomplete="username" value="${user.email}">
      ${field({ name: 'currentPassword', label: 'Current password', type: 'password', autocomplete: 'current-password' })}
      ${field({ name: 'password', label: 'New password', type: 'password', autocomplete: 'new-password', hint: `At least ${PASSWORD_MIN} characters.` })}
      <p class="form-status" role="alert"></p>
      <button class="btn secondary" type="submit">Change password</button>
    </form>
    <section><h2>Account</h2>
      <div class="actions"><button type="button" class="btn secondary" data-sign-out>Log out</button>
      <button type="button" class="btn danger" id="delete">Delete account</button></div>
      ${backend.isPreview && html`<p class="small muted">Preview accounts exist only in this browser.</p>`}
    </section>
  </div>`,
  mount(root, ctx, { details, banks, verifiedPhone }) {
    const { backend, toast } = ctx;
    bindPhone(root, ctx, { verifiedPhone, contactPhone: details.phone });
    bindBanks(root, ctx, banks);
    bindForm(root.querySelector('#details'), {
      read: (form) => {
        const { email, ...values } = Object.fromEntries(new FormData(form));
        if ('phone' in values) values.phone = values.phone.trim();
        return { ...values, fullName: values.fullName.trim(), notifyOfferings: form.elements.notifyOfferings.checked };
      },
      validate: validateProfile,
      async submit(values) { await backend.updateProfile(values); toast('Profile saved.'); },
    });
    const passwordForm = root.querySelector('#password-form');
    bindForm(passwordForm, {
      validate: ({ currentPassword, password }) => ({
        ...(currentPassword ? {} : { currentPassword: 'Enter your current password.' }), ...validatePassword(password),
      }),
      async submit({ currentPassword, password }) {
        try {
          await backend.changePassword({ currentPassword, newPassword: password });
        } catch (error) {
          if (error.code !== 'invalid_credentials') throw error;
          passwordForm.querySelector('#currentPassword-error').textContent = 'That isn’t your current password.';
          return;
        }
        passwordForm.reset();
        toast('Your password has been changed.');
      },
    });
    root.querySelector('#delete').addEventListener('click', async () => {
      const confirmed = await confirmDialog({
        title: 'Delete your account?', danger: true, action: 'Delete account',
        body: 'This permanently removes your profile, saved investments and reservations. It can’t be undone.',
      });
      if (!confirmed) return;
      try {
        await backend.deleteAccount();
        ctx.leaveApp();
        toast('Your account has been deleted.');
      } catch (error) {
        toast(error.message);
      }
    });
  },
};
