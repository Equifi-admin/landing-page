import { html, field, bindForm, confirmDialog, attempt } from '../ui.js';
import { parsePhone, formatPhone, validatePhone, validateCode, CODE_LENGTH } from '../core/index.js';

const RESEND_AFTER_MS = 60 * 1000; // Supabase refuses a second code sooner than this

const phoneForm = (value, wide) => html`<form novalidate>
  ${field({ name: 'mobile', label: 'Mobile number', type: 'tel', value, autocomplete: 'tel', hint: 'We’ll text you a one-time code. Message and data rates may apply.' })}
  <p class="form-status" role="alert"></p>
  <button class="btn${wide ? ' wide' : ' secondary'}" type="submit">Text me a code</button>
</form>`;
const codeForm = (sentMessage, action, wide, isPreview) => html`<form novalidate>
  <p role="status">${sentMessage}${isPreview && ' In this preview no text is sent, and the code is 12345678.'}</p>
  ${field({ name: 'code', label: `${CODE_LENGTH}-digit code`, inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: CODE_LENGTH + 4 })}
  <p class="form-status" role="alert"></p>
  <button class="btn${wide ? ' wide' : ''}" type="submit">${action}</button>
  <div class="actions"><button type="button" class="link underline" data-resend>Send a new code</button>
    <button type="button" class="link underline" data-restart>Use a different number</button></div>
</form>`;

/**
 * Asks for a number, texts a code, then asks for the code. Fills `area`.
 * `send(phone)` and `verify({ phone, code })` do the work.
 */
function runPhoneSteps(area, ctx, { value = '', action, wide = false, sentMessage, check = () => '', send, verify }) {
  function askForNumber(prefill) {
    area.innerHTML = phoneForm(prefill, wide);
    bindForm(area.querySelector('form'), {
      validate: ({ mobile }) => {
        const errors = validatePhone(mobile);
        const problem = errors.phone || check(parsePhone(mobile));
        return problem ? { mobile: problem } : {};
      },
      async submit({ mobile }) {
        const phone = parsePhone(mobile);
        await send(phone);
        askForCode(phone);
      },
    });
  }
  function askForCode(phone) {
    area.innerHTML = codeForm(sentMessage(formatPhone(phone)), action, wide, ctx.backend.isPreview);
    const form = area.querySelector('form');
    form.elements.code.focus();
    bindForm(form, {
      read: () => ({ phone, code: form.elements.code.value.replace(/\s/g, '') }),
      validate: ({ code }) => validateCode(code),
      submit: verify,
    });
    const resend = form.querySelector('[data-resend]');
    const pause = () => {
      resend.disabled = true;
      setTimeout(() => { resend.disabled = false; }, RESEND_AFTER_MS);
    };
    pause();
    resend.addEventListener('click', async () => {
      pause();
      if (await attempt(() => send(phone))) ctx.toast('We sent a new code.');
    });
    form.querySelector('[data-restart]').addEventListener('click', () => {
      askForNumber(formatPhone(phone));
      area.querySelector('input').focus();
    });
  }
  askForNumber(value);
}

export const phoneLogin = {
  title: 'Log in with a code',
  load: ({ backend }) => backend.canTextCodes(),
  render: (ctx, available) => html`<div class="narrow">
    <h1>Log in with a texted code</h1>
    ${available ? html`<p class="muted">This works once you’ve verified your number in your profile.</p><div id="phone-steps"></div>`
    : html`<p class="empty">Logging in by phone isn’t available yet.</p>`}
    <p><a href="#/login">Log in with your email instead</a></p>
  </div>`,
  mount(root, ctx) {
    const area = root.querySelector('#phone-steps');
    if (!area) return;
    runPhoneSteps(area, ctx, {
      action: 'Log in', wide: true,
      // Same answer whether or not the number is known, so numbers can't be probed.
      sentMessage: (phone) => `If ${phone} is verified on an account, a code is on its way.`,
      send: (phone) => ctx.backend.sendLoginCode(phone),
      async verify(values) { await ctx.backend.logInWithCode(values); await ctx.enterApp(); },
    });
  },
};

/** For the profile page, once texts can be sent. */
export const phoneSection = (verifiedPhone) => html`<section id="phone-number"><h2>Phone number</h2>
  ${verifiedPhone ? html`<ul class="rows"><li>
      <div><strong>${formatPhone(verifiedPhone)}</strong><p class="badges"><span class="badge open">Verified</span></p></div>
      <button type="button" class="btn secondary small-btn" id="remove-phone">Remove</button></li></ul>
    <p class="small muted">You can log in with a code texted to this number.</p>
    <div id="phone-steps"><p><button type="button" class="btn secondary" id="change-phone">Change number</button></p></div>`
    : html`<p class="muted">Verify your number to log in with a texted code instead of your password.</p><div id="phone-steps"></div>`}
</section>`;

export function bindPhone(root, ctx, { verifiedPhone, contactPhone }) {
  const area = root.querySelector('#phone-steps');
  if (!area) return;
  const { backend, toast, reload } = ctx;
  const start = (value) => runPhoneSteps(area, ctx, {
    value, action: 'Verify',
    sentMessage: (phone) => `We texted a code to ${phone}.`,
    check: (phone) => (phone === verifiedPhone ? 'This number is already verified.' : ''),
    send: (phone) => backend.sendPhoneCode(phone),
    async verify(values) {
      await backend.verifyPhone(values);
      toast('Your phone number is verified.');
      await reload();
    },
  });
  if (!verifiedPhone) {
    start(contactPhone);
    return;
  }
  root.querySelector('#change-phone').addEventListener('click', () => {
    start('');
    area.querySelector('input').focus();
  });
  root.querySelector('#remove-phone').addEventListener('click', async () => {
    const confirmed = await confirmDialog({
      title: 'Remove your phone number?', danger: true, action: 'Remove number',
      body: 'You’ll no longer be able to log in with a texted code. Your email and password still work.',
    });
    if (!confirmed) return;
    if (await attempt(() => backend.removePhone())) toast('Your phone number has been removed.');
    await reload();
  });
}
