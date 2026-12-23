import { html, icon, field, bindForm, confirmDialog } from '../ui.js';
import { formatCents, formatPercent, formatTerm, filterOfferings, fundedPercent, availableShares,
  canReserve, validateShares } from '../core/index.js';

export const KIND = { equity: 'Property shares', debt: 'Real estate loan' };
export const STATUS = { open: 'Open', coming_soon: 'Coming soon', closed: 'Closed' };
const count = (n) => n.toLocaleString('en-US');

const DRAWINGS = {
  'Single-family': 'M70 92V56l40-28 40 28v36zM102 92V72h16v20zM82 62h12v12H82zM126 62h12v12h-12z',
  Multifamily: 'M50 92V34h52v58zM118 92V22h52v70zM60 44h12v12H60zM80 44h12v12H80zM60 66h12v12H60zM80 66h12v12H80zM128 32h12v12h-12zM148 32h12v12h-12zM128 54h12v12h-12zM148 54h12v12h-12zM136 76h16v16h-16z',
  Retail: 'M40 92V46h140v46zM36 46l8-14h132l8 14zM50 58h34v22H50zM94 58h14v34H94zM120 58h50v22h-50z',
};

/** A photo when there is one, otherwise a drawing that nobody could take for a real building. */
export const picture = (offering) => (offering.imageUrl
  ? html`<img class="picture" src="${offering.imageUrl}" alt="" loading="lazy" decoding="async">`
  : html`<svg class="picture ${offering.kind}" viewBox="0 0 220 110" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
      <path class="ground" d="M-300 92h820v60h-820z"/><path class="building" fill-rule="evenodd" d="${DRAWINGS[offering.propertyType] || DRAWINGS['Single-family']}"/></svg>`);

const badges = (offering) => html`<p class="badges">
  ${offering.isSample && html`<span class="badge sample">Example</span>`}
  <span class="badge ${offering.status}">${STATUS[offering.status]}</span></p>`;

const saveButton = (offering, saved) => html`<button type="button" class="save" data-save="${offering.id}"
  aria-pressed="${saved}" aria-label="Save ${offering.name}">${icon('bookmark')}</button>`;

export const offeringCard = (offering, saved) => html`<li class="card offering">
  ${picture(offering)}
  ${saveButton(offering, saved)}
  <div class="card-body">
    ${badges(offering)}
    <h3><a href="#/browse/${offering.id}">${offering.name}</a></h3>
    <p class="muted">${offering.location}. ${KIND[offering.kind]}.</p>
    <dl class="facts">
      <div><dt>Share price</dt><dd>${formatCents(offering.sharePriceCents)}</dd></div>
      <div><dt>Target yield</dt><dd>${offering.targetYieldBps == null ? 'Not set' : formatPercent(offering.targetYieldBps)}</dd></div>
      <div><dt>Term</dt><dd>${formatTerm(offering.termMonths)}</dd></div>
    </dl>
    <progress max="100" value="${fundedPercent(offering)}" aria-label="Shares taken"></progress>
    <p class="small muted">${fundedPercent(offering)}% of shares taken</p>
  </div></li>`;

export function bindSaveButtons(root, { backend, toast }, onChange = () => {}) {
  root.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-save]');
    if (!button || button.disabled) return;
    const saved = button.getAttribute('aria-pressed') !== 'true';
    button.disabled = true;
    try {
      await backend.setSaved(button.dataset.save, saved);
      button.setAttribute('aria-pressed', saved);
      toast(saved ? 'Saved.' : 'Removed from saved.');
      onChange(button.dataset.save, saved);
    } catch (error) {
      toast(error.message);
    } finally {
      button.disabled = false;
    }
  });
}

// Kept while the portal is open, so going back from a listing keeps the filters.
const filters = { search: '', kind: 'all', saved: 'all', sort: 'newest' };

export const browse = {
  title: 'Browse investments',
  async load({ backend }) {
    const [offerings, savedIds] = await Promise.all([backend.listOfferings(), backend.listSavedIds()]);
    return { offerings, savedIds };
  },
  render: () => html`
    <h1>Browse investments</h1>
    <form class="filters" role="search">
      ${field({ name: 'search', label: 'Search', type: 'search', value: filters.search, placeholder: 'Name, place or type' })}
      ${field({ name: 'kind', label: 'Type', value: filters.kind, options: [['all', 'All types'], ['equity', 'Property shares'], ['debt', 'Real estate loans']] })}
      ${field({ name: 'saved', label: 'Show', value: filters.saved, options: [['all', 'All investments'], ['saved', 'Saved only']] })}
      ${field({ name: 'sort', label: 'Sort by', value: filters.sort, options: [['newest', 'Newest'], ['price', 'Lowest share price'], ['yield', 'Highest target yield']] })}
    </form>
    <p class="muted" role="status" id="result-count"></p>
    <ul class="grid" id="results"></ul>
    <p class="small muted">Target yields are goals, not promises. You could receive less, or lose money.</p>`,
  mount(root, ctx, { offerings, savedIds: loadedIds }) {
    let savedIds = loadedIds;
    const form = root.querySelector('form');
    const update = () => {
      Object.assign(filters, Object.fromEntries(new FormData(form)));
      const shown = filterOfferings(offerings, { ...filters, savedIds: filters.saved === 'saved' ? savedIds : null });
      root.querySelector('#result-count').textContent = shown.length === 1 ? '1 investment' : `${shown.length} investments`;
      root.querySelector('#results').innerHTML = shown.length
        ? shown.map((o) => offeringCard(o, savedIds.includes(o.id))).join('')
        : html`<li class="empty">${offerings.length
          ? 'Nothing matches. Try a different search or filter.'
          : 'There are no investments to show yet. Check back soon.'}</li>`;
    };
    form.addEventListener('input', update);
    form.addEventListener('submit', (event) => event.preventDefault());
    bindSaveButtons(root, ctx, (id, saved) => {
      savedIds = savedIds.filter((other) => other !== id);
      if (saved) savedIds.push(id);
      if (filters.saved === 'saved') update();
    });
    update();
  },
};

export const offeringDetail = {
  title: 'Investment details',
  async load({ backend }, id) {
    const [offering, savedIds, reservations] = await Promise.all([
      backend.getOffering(id), backend.listSavedIds(), backend.listReservations(),
    ]);
    return {
      offering, saved: savedIds.includes(id),
      reservation: reservations.find((r) => r.offeringId === id && r.status === 'active'),
    };
  },
  render({ backend }, { offering, saved, reservation }) {
    const open = canReserve(offering, { preview: backend.isPreview });
    return html`
    <p><a href="#/browse">Back to all investments</a></p>
    <div class="detail">
      <article>
        <div class="offering">${picture(offering)}${saveButton(offering, saved)}</div>
        ${badges(offering)}
        <h1>${offering.name}</h1>
        <p class="lead">${offering.summary}</p>
        <dl class="facts">
          <div><dt>Location</dt><dd>${offering.location}</dd></div>
          <div><dt>Type</dt><dd>${KIND[offering.kind]}</dd></div>
          <div><dt>Property</dt><dd>${offering.propertyType}</dd></div>
          <div><dt>Term</dt><dd>${formatTerm(offering.termMonths)}</dd></div>
          <div><dt>Target yield</dt><dd>${offering.targetYieldBps == null ? 'Not set' : `${formatPercent(offering.targetYieldBps)} a year`}</dd></div>
          <div><dt>Offering size</dt><dd>${formatCents(offering.sharePriceCents * offering.totalShares)}</dd></div>
        </dl>
        ${offering.description && html`<h2>How it works</h2><p>${offering.description}</p>`}
        <h2>Risks to consider</h2>
        <ul>
          <li>You could lose some or all of the money you invest.</li>
          <li>The target yield is a goal. Payments can be lower, late or stop.</li>
          <li>Shares may be hard to sell before the end of the term.</li>
        </ul>
      </article>
      <aside class="card card-body reserve">
        <p class="price"><strong>${formatCents(offering.sharePriceCents)}</strong> per share</p>
        <progress max="100" value="${fundedPercent(offering)}" aria-label="Shares taken"></progress>
        <p class="small muted">${count(availableShares(offering))} of ${count(offering.totalShares)} shares left</p>
        ${reservation ? html`
          <p class="note">You reserved ${count(reservation.shares)} shares
            (${formatCents(reservation.shares * reservation.sharePriceCents)}).</p>
          <button type="button" class="btn secondary wide" data-cancel="${reservation.id}">Cancel reservation</button>`
    : open ? html`
          <form novalidate>
            ${field({ name: 'shares', label: 'Number of shares', type: 'number', value: offering.minShares, min: offering.minShares, max: availableShares(offering), step: 1, inputmode: 'numeric', hint: `Minimum ${count(offering.minShares)}.` })}
            <p class="total">Total <output for="shares"></output></p>
            <p class="form-status" role="alert"></p>
            <button class="btn wide" type="submit">Reserve shares</button>
          </form>
          <p class="small muted">A reservation takes no money and commits you to nothing. You can cancel it at any time.</p>`
    : html`<p class="note">${offering.isSample && offering.status === 'open'
      ? 'This is an example listing, so it can’t be reserved.'
      : offering.status === 'coming_soon' ? 'Reservations aren’t open yet. Save it to find it again.'
        : 'This investment isn’t taking reservations.'}</p>`}
      </aside>
    </div>`;
  },
  mount(root, ctx, { offering }) {
    bindSaveButtons(root, ctx);
    bindCancelButtons(root, ctx);
    const form = root.querySelector('.reserve form');
    if (!form) return;
    const output = form.querySelector('output');
    const read = () => ({ shares: Number(form.elements.shares.value || NaN) });
    const showTotal = () => {
      const { shares } = read();
      output.textContent = Number.isInteger(shares) && shares > 0 ? formatCents(shares * offering.sharePriceCents) : '$0';
    };
    form.addEventListener('input', showTotal);
    showTotal();
    bindForm(form, {
      read,
      validate: ({ shares }) => validateShares(shares, offering),
      async submit({ shares }) {
        await ctx.backend.reserve(offering.id, shares);
        await ctx.reload();
        ctx.toast('Shares reserved.');
      },
    });
  },
};

export function bindCancelButtons(root, { backend, reload, toast }) {
  root.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-cancel]');
    if (!button) return;
    const confirmed = await confirmDialog({
      title: 'Cancel this reservation?',
      body: 'Your shares go back to other investors. You can reserve again while the offering is open.',
      action: 'Cancel reservation', danger: true,
    });
    if (!confirmed) return;
    try {
      await backend.cancelReservation(button.dataset.cancel);
      await reload();
      toast('Reservation cancelled.');
    } catch (error) {
      toast(error.message);
    }
  });
}
