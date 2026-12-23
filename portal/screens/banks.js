import { html, attempt, confirmDialog } from '../ui.js';

// No provider is connected yet. Investors are told so. Admins, and everyone in
// preview mode, can click through the screens with a made-up bank.
const canTry = async (ctx) => ctx.backend.isPreview || ctx.checkAdmin();
const comingSoon = html`<p class="empty">Connecting a bank is coming soon. You don’t need to do anything for now.</p>`;

/** For the profile page. Null means the feature isn't open to this person. */
export async function loadBanks(ctx) {
  return (await canTry(ctx)) ? ctx.backend.listBanks() : null;
}

export const bankSection = (banks) => html`<section id="banks"><h2>Bank accounts</h2>
  ${banks ? html`
    ${banks.length ? html`<ul class="rows">${banks.map((bank) => html`<li>
      <div><strong>${bank.name}</strong>
        ${bank.accounts.map(({ name, lastDigits }) => html`<p class="muted">${name} ending in ${lastDigits}</p>`)}
        <p class="badges"><span class="badge sample">Example</span></p></div>
      <button type="button" class="btn secondary small-btn" data-disconnect="${bank.id}"
        aria-label="Disconnect ${bank.name}">Disconnect</button></li>`)}</ul>`
    : html`<p class="empty">No bank connected yet.</p>
      <p><a class="btn secondary" href="#/profile/connect-bank">Connect a bank</a></p>`}
    <p class="small muted">Investors see “coming soon” here until a bank provider is set up.</p>` : comingSoon}
</section>`;

let justConnected = false;
export function bindBanks(root, ctx, banks) {
  if (justConnected) {
    justConnected = false;
    // After the page has scrolled to the top, as it does on every change of screen.
    requestAnimationFrame(() => root.querySelector('#banks').scrollIntoView({ block: 'center' }));
  }
  for (const button of root.querySelectorAll('[data-disconnect]')) {
    button.addEventListener('click', async () => {
      const bank = banks.find((b) => b.id === button.dataset.disconnect);
      const confirmed = await confirmDialog({
        title: `Disconnect ${bank.name}?`, danger: true, action: 'Disconnect',
        body: 'EquiFi will no longer have access to these accounts. You can connect them again later.',
      });
      if (!confirmed) return;
      if (await attempt(() => ctx.backend.disconnectBank(bank.id))) ctx.toast(`${bank.name} is disconnected.`);
      await ctx.reload();
    });
  }
}

export const connectBank = {
  title: 'Connect a bank',
  load: canTry,
  render: (ctx, open) => html`<div class="medium">
    <p><a href="#/profile">Back to profile</a></p>
    <h1>Connect a bank</h1>
    ${open ? html`
      <p class="lead">Link the account you want to use with EquiFi.</p>
      <ul class="rows">
        <li><div><strong>You log in with your bank</strong><p class="muted">EquiFi never sees your bank username or password.</p></div></li>
        <li><div><strong>We see only what we need</strong><p class="muted">Your bank’s name, and the name and last digits of each account.</p></div></li>
        <li><div><strong>No money moves</strong><p class="muted">Connecting a bank doesn’t take or send any money.</p></div></li>
        <li><div><strong>You stay in control</strong><p class="muted">Disconnect at any time from your profile.</p></div></li>
      </ul>
      <p class="actions"><button type="button" class="btn" id="continue">Continue to your bank</button>
        <a class="btn secondary" href="#/profile">Not now</a></p>` : comingSoon}
  </div>`,
  mount(root, ctx) {
    root.querySelector('#continue')?.addEventListener('click', async () => {
      // The provider's own window, where people pick their bank and log in, will open here.
      const confirmed = await confirmDialog({
        title: 'Your bank’s login will open here', action: 'Use example bank',
        body: 'No bank provider is connected yet. Continue with a made-up bank to see the next screen.',
      });
      if (!confirmed) return;
      if (await attempt(() => ctx.backend.connectBank())) {
        justConnected = true;
        ctx.go('/profile');
        ctx.toast('Example Bank is connected.');
      }
    });
  },
};
