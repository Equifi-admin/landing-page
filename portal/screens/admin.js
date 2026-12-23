import { html, field, bindForm, confirmDialog, attempt, showErrors } from '../ui.js';
import { AppError, formatCents, formatDate, formatPhone, fundedPercent, parseDollars, validateOffering, validateTransaction } from '../core/index.js';
import { shrinkPhoto } from '../photo.js';
import { KIND, STATUS } from './investments.js';

const count = (n) => n.toLocaleString('en-US');
const nameOf = (offerings, id) => offerings.find((o) => o.id === id)?.name || 'Removed listing';
const wholeNumber = (text) => (/^\d+$/.test(text.trim().replace(/,/g, '')) ? Number(text.replace(/,/g, '')) : NaN);
const optionalNumber = (text) => (text.trim() ? wholeNumber(text) : null);

/** "4.5" or "4.5%" becomes 450 basis points. Empty means there is no target. */
function parseYield(text) {
  const clean = text.trim().replace(/%$/, '');
  if (!clean) return null;
  return /^\d{1,3}(\.\d{1,2})?$/.test(clean) ? Math.round(Number(clean) * 100) : NaN;
}

const STATUS_CHOICES = [
  ['draft', 'Draft: only admins see it'],
  ['coming_soon', 'Coming soon: investors can save it'],
  ['open', 'Open: investors can reserve shares'],
  ['closed', 'Closed: visible, no new reservations'],
];

export const listings = {
  title: 'Admin: listings',
  load: ({ admin }) => admin.listOfferings(),
  render: (ctx, offerings) => html`
    <div class="section-head"><h1>Listings</h1><a class="btn" href="#/admin/listings/new">Add listing</a></div>
    ${offerings.length ? html`<ul class="rows">${offerings.map((o) => html`<li>
      <div><a href="#/admin/listings/${o.id}">${o.name}</a>
        <p class="muted">${o.location}. ${formatCents(o.sharePriceCents)} per share.</p>
        <p class="badges">${o.isSample && html`<span class="badge sample">Example</span>`}
          <span class="badge ${o.status}">${STATUS[o.status] || 'Draft'}</span></p></div>
      <div class="end"><span>${fundedPercent(o)}% taken</span>
        <p class="muted">${count(o.reservedShares)} of ${count(o.totalShares)}</p></div></li>`)}</ul>`
    : html`<p class="empty">There are no listings yet.</p>`}`,
};

const BLANK = {
  name: '', location: '', kind: 'equity', propertyType: 'Single-family', summary: '', description: '', imageUrl: null,
  sharePriceCents: null, totalShares: null, minShares: 1, targetYieldBps: null, termMonths: null, status: 'draft', isSample: false,
};

export const listingForm = {
  title: 'Admin: edit listing',
  async load({ admin }, id) {
    if (!id) return BLANK;
    const offering = (await admin.listOfferings()).find((o) => o.id === id);
    if (!offering) throw new AppError('not_found');
    return offering;
  },
  render: (ctx, o) => html`<div class="medium">
    <p><a href="#/admin/listings">Back to listings</a></p>
    <h1>${o.id ? o.name : 'Add listing'}</h1>
    <form novalidate>
      ${field({ name: 'status', label: 'Status', value: o.status, options: STATUS_CHOICES })}
      <label class="check"><input type="checkbox" name="isSample"${o.isSample ? html` checked` : ''}>
        <span>This is an example listing. It’s labeled “Example” and nobody can reserve it.</span></label>
      <h2>About the property</h2>
      ${field({ name: 'name', label: 'Name', value: o.name })}
      <div class="pair">
        ${field({ name: 'location', label: 'Location', value: o.location })}
        ${field({ name: 'propertyType', label: 'Property', value: o.propertyType, options: ['Single-family', 'Multifamily', 'Retail', 'Office', 'Industrial', 'Land', 'Other'].map((t) => [t, t]) })}
      </div>
      ${field({ name: 'kind', label: 'What investors get', value: o.kind, options: Object.entries(KIND) })}
      ${field({ name: 'summary', label: 'One-line summary', value: o.summary })}
      ${field({ name: 'description', label: 'How it works', type: 'textarea', value: o.description })}
      ${o.imageUrl && html`<div class="field" id="current-photo"><img src="${o.imageUrl}" alt="Current photo">
        <label class="check"><input type="checkbox" name="removePhoto"><span>Remove this photo</span></label></div>`}
      ${field({ name: 'photo', label: o.imageUrl ? 'Replace photo' : 'Photo (optional)', type: 'file', accept: 'image/jpeg,image/png,image/webp', hint: 'JPEG, PNG or WebP. Large photos are made smaller for you. Without a photo, a drawing is shown.' })}
      <h2>Terms</h2>
      <div class="pair">
        ${field({ name: 'sharePrice', label: 'Share price ($)', value: o.sharePriceCents === null ? '' : (o.sharePriceCents / 100).toFixed(o.sharePriceCents % 100 ? 2 : 0), inputmode: 'decimal' })}
        ${field({ name: 'totalShares', label: 'Total shares', value: o.totalShares ?? '', inputmode: 'numeric' })}
        ${field({ name: 'minShares', label: 'Minimum shares per investor', value: o.minShares, inputmode: 'numeric' })}
        ${field({ name: 'targetYield', label: 'Target yield, % a year (optional)', value: o.targetYieldBps === null ? '' : o.targetYieldBps / 100, inputmode: 'decimal' })}
        ${field({ name: 'termMonths', label: 'Term in months (optional)', value: o.termMonths ?? '', inputmode: 'numeric' })}
      </div>
      <p class="form-status" role="alert"></p>
      <div class="actions"><button class="btn" type="submit">${o.id ? 'Save changes' : 'Add listing'}</button>
        ${o.id && html`<button type="button" class="btn danger" id="remove">Delete listing</button>`}</div>
    </form></div>`,
  mount(root, { admin, go, toast }, offering) {
    const form = root.querySelector('form');
    bindForm(form, {
      read: ({ elements: e }) => ({
        name: e.name.value.trim(), location: e.location.value.trim(), kind: e.kind.value,
        propertyType: e.propertyType.value, summary: e.summary.value.trim(), description: e.description.value.trim(),
        imageUrl: e.removePhoto?.checked ? null : offering.imageUrl,
        sharePriceCents: parseDollars(e.sharePrice.value), totalShares: wholeNumber(e.totalShares.value),
        minShares: wholeNumber(e.minShares.value), targetYieldBps: parseYield(e.targetYield.value),
        termMonths: optionalNumber(e.termMonths.value), status: e.status.value, isSample: e.isSample.checked,
      }),
      validate(values) {
        const errors = validateOffering(values);
        const [file] = form.elements.photo.files;
        if (file && !['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) errors.photo = 'Choose a JPEG, PNG or WebP file.';
        else if (file?.size > 30 * 1024 * 1024) errors.photo = 'Choose a photo smaller than 30 MB.';
        return errors;
      },
      async submit(values) {
        const [file] = form.elements.photo.files;
        const imageUrl = file ? await admin.uploadPhoto(await shrinkPhoto(file)) : values.imageUrl;
        await admin.saveOffering(offering.id || null, { ...values, imageUrl });
        go('/admin/listings');
        toast(offering.id ? 'Listing saved.' : 'Listing added.');
      },
    });
    root.querySelector('#remove')?.addEventListener('click', async () => {
      const confirmed = await confirmDialog({
        title: `Delete ${offering.name}?`, body: 'It disappears for everyone. This can’t be undone.', action: 'Delete listing', danger: true,
      });
      if (confirmed && await attempt(() => admin.deleteOffering(offering.id))) {
        go('/admin/listings');
        toast('Listing deleted.');
      }
    });
  },
};

const userBadges = (u) => html`<p class="badges">
  ${u.isAdmin && html`<span class="badge admin">Admin</span>`}
  ${u.suspended && html`<span class="badge warn">Suspended</span>`}
  ${!u.confirmed && html`<span class="badge">Email not confirmed</span>`}</p>`;

const userRow = (u) => html`<li>
  <div><a href="#/admin/users/${u.id}">${u.fullName || u.email}</a><p class="muted">${u.email}</p>${userBadges(u)}</div>
  <div class="end"><span>${formatCents(u.investedCents)} invested</span>
    <p class="muted">Joined ${formatDate(u.createdAt)}</p></div></li>`;

export const users = {
  title: 'Admin: users',
  load: ({ admin }) => admin.listUsers(),
  render: () => html`<h1>Users</h1>
    <form role="search">${field({ name: 'search', label: 'Search', type: 'search', placeholder: 'Name or email' })}</form>
    <ul class="rows" id="results"></ul>
    <p id="no-results" class="empty" role="status" hidden>Nobody matches that search.</p>
    <p><button type="button" class="btn secondary" id="more" hidden>Show more</button></p>`,
  mount(root, { admin }, firstPage) {
    const form = root.querySelector('form');
    const list = root.querySelector('#results');
    const more = root.querySelector('#more');
    let turn = 0;
    let timer;
    const add = ({ users: found, hasMore }) => {
      list.insertAdjacentHTML('beforeend', found.map(userRow).join(''));
      more.hidden = !hasMore;
      root.querySelector('#no-results').hidden = list.children.length > 0;
    };
    const fetchPage = (offset) => attempt(async () => {
      const mine = ++turn;
      const page = await admin.listUsers({ search: form.elements.search.value, offset });
      if (mine !== turn) return; // a newer search has started
      if (!offset) list.replaceChildren();
      add(page);
    });
    add(firstPage);
    more.addEventListener('click', () => fetchPage(list.children.length));
    form.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(() => fetchPage(0), 250);
    });
    form.addEventListener('submit', (event) => event.preventDefault());
  },
};

const RECORD = { purchase: 'Bought shares', distribution: 'Income paid', sale: 'Sold shares', fee: 'Fee' };
const ACCREDITED = { unknown: 'Not sure', yes: 'Yes (self-reported)', no: 'No' };
const GOAL = { '': 'Not given', income: 'Regular income', growth: 'Long-term growth', both: 'A mix of both' };
const RESERVATION = { active: 'Active', cancelled: 'Cancelled', completed: 'Bought' };
const today = () => new Date().toLocaleDateString('en-CA'); // YYYY-MM-DD in local time

export const userDetail = {
  title: 'Admin: user',
  async load({ admin }, id) {
    const [detail, offerings] = await Promise.all([admin.getUser(id), admin.listOfferings()]);
    return { ...detail, offerings };
  },
  render(ctx, { user, holdings, reservations, transactions, offerings }) {
    const real = offerings.filter((o) => !o.isSample);
    const isSelf = user.id === ctx.user.id;
    return html`<div class="medium">
      <p><a href="#/admin/users">Back to users</a></p>
      <h1>${user.fullName || user.email}</h1>
      ${userBadges(user)}
      <dl class="facts wide">
        <div><dt>Email</dt><dd>${user.email}</dd></div>
        <div><dt>Phone</dt><dd>${user.phone ? formatPhone(user.phone) : 'Not given'}${user.phoneVerified && html` <span class="badge open">Verified</span>`}</dd></div>
        <div><dt>State</dt><dd>${user.state || 'Not given'}</dd></div>
        <div><dt>Accredited</dt><dd>${ACCREDITED[user.accredited]}</dd></div>
        <div><dt>Goal</dt><dd>${GOAL[user.goal]}</dd></div>
        <div><dt>Joined</dt><dd>${formatDate(user.createdAt)}</dd></div>
      </dl>

      <section><h2>Investments</h2>
        ${holdings.length ? html`<ul class="rows">${holdings.map((h) => html`<li>
          <span>${nameOf(offerings, h.offeringId)}</span>
          <div class="end"><span>${formatCents(h.costCents)}</span><p class="muted">${count(h.shares)} shares</p></div></li>`)}</ul>`
    : html`<p class="empty">No investments yet.</p>`}</section>

      <section><h2>Reservations</h2>
        ${reservations.length ? html`<ul class="rows">${reservations.map((r) => html`<li>
          <div><span>${nameOf(offerings, r.offeringId)}</span><p class="muted">${RESERVATION[r.status]}, ${formatDate(r.createdAt)}</p></div>
          <div class="end"><span>${formatCents(r.shares * r.sharePriceCents)}</span><p class="muted">${count(r.shares)} shares</p></div></li>`)}</ul>`
    : html`<p class="empty">No reservations.</p>`}</section>

      <section><h2>Records</h2>
        ${transactions.length ? html`<ul class="rows">${transactions.map((t) => html`<li>
          <div><span>${RECORD[t.kind]}, ${formatCents(t.amountCents)}</span>
            <p class="muted">${nameOf(offerings, t.offeringId)}${t.shares && html`, ${count(t.shares)} shares`}. ${formatDate(t.occurredOn)}</p></div>
          <button type="button" class="btn secondary small-btn" data-remove="${t.id}"
            aria-label="Remove ${RECORD[t.kind]}, ${formatCents(t.amountCents)}">Remove</button></li>`)}</ul>`
    : html`<p class="empty">No purchases or payments recorded.</p>`}
      </section>

      <section><h2>Add a record</h2>
        ${real.length ? html`<p class="muted">This updates what the investor sees. It doesn’t move any money.</p>
        <form novalidate>
          <div class="pair">
            ${field({ name: 'kind', label: 'What happened', options: Object.entries(RECORD) })}
            ${field({ name: 'offeringId', label: 'Investment', options: [['', 'Choose'], ...real.map((o) => [o.id, o.name])] })}
            <div id="shares-slot">${field({ name: 'shares', label: 'Number of shares', inputmode: 'numeric' })}</div>
            ${field({ name: 'amount', label: 'Total amount ($)', inputmode: 'decimal' })}
            ${field({ name: 'occurredOn', label: 'Date', type: 'date', value: today(), max: today() })}
          </div>
          <p class="form-status" role="alert"></p>
          <button class="btn" type="submit">Add record</button>
        </form>`
    : html`<p class="empty">Add a real listing first. Example listings can’t have investors.</p>`}</section>

      ${isSelf ? html`<section><h2>Access</h2><p class="muted">This is your account. Another admin can change its access.</p></section>`
    : html`<section><h2>Access</h2><div class="actions">
        ${!user.isAdmin && html`<button type="button" class="btn ${user.suspended ? 'secondary' : 'danger'}" id="suspend">${user.suspended ? 'Restore account' : 'Suspend account'}</button>`}
        ${!user.suspended && html`<button type="button" class="btn secondary" id="admin">${user.isAdmin ? 'Remove admin access' : 'Make admin'}</button>`}
      </div></section>`}
    </div>`;
  },
  mount(root, { admin, reload, toast }, { user }) {
    const who = user.fullName || user.email;
    const act = async (dialog, work, done) => {
      if (dialog && !await confirmDialog(dialog)) return;
      if (await attempt(work)) {
        await reload();
        toast(done);
      }
    };

    const form = root.querySelector('form');
    if (form) {
      const hasShares = () => ['purchase', 'sale'].includes(form.elements.kind.value);
      form.elements.kind.addEventListener('change', () => {
        root.querySelector('#shares-slot').hidden = !hasShares();
        showErrors(form, {});
      });
      bindForm(form, {
        read: ({ elements: e }) => ({
          kind: e.kind.value, offeringId: e.offeringId.value, amountCents: parseDollars(e.amount.value),
          shares: hasShares() ? wholeNumber(e.shares.value) : null, occurredOn: e.occurredOn.value,
        }),
        validate: validateTransaction,
        async submit(values) {
          await admin.addTransaction({ ...values, userId: user.id });
          await reload();
          toast('Record added.');
        },
      });
    }

    root.addEventListener('click', (event) => {
      const button = event.target.closest('[data-remove]');
      if (!button) return;
      act({
        title: 'Remove this record?', action: 'Remove record', danger: true,
        body: 'The investor’s holdings are worked out again without it.',
      }, () => admin.deleteTransaction(button.dataset.remove), 'Record removed.');
    });
    root.querySelector('#suspend')?.addEventListener('click', () => act(user.suspended ? null : {
      title: `Suspend ${who}?`, action: 'Suspend account', danger: true,
      body: 'They can’t log in until you restore the account. A page they already have open can keep working for up to an hour.',
    }, () => admin.setSuspended(user.id, !user.suspended), user.suspended ? 'Account restored.' : 'Account suspended.'));
    root.querySelector('#admin')?.addEventListener('click', () => act(user.isAdmin ? {
      title: `Remove admin access from ${who}?`, action: 'Remove access', danger: true, body: 'They keep their investor account.',
    } : {
      title: `Make ${who} an admin?`, action: 'Make admin',
      body: 'They will be able to see every investor’s details, edit listings and records, and add other admins.',
    }, () => admin.setAdmin(user.id, !user.isAdmin), user.isAdmin ? 'Admin access removed.' : 'Admin access given.'));
  },
};
