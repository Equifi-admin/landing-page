import { html, field, bindForm } from '../ui.js';
import { validateSignUp, validateSignIn, validateEmail, validatePassword, PASSWORD_MIN } from '../core/index.js';

const previewNote = (backend) => backend.isPreview && html`<p class="note">
  This is a preview. The account is stored only in this browser, so use a made-up email and password.</p>`;
const formEnd = (label) => html`<p class="form-status" role="alert"></p>
  <button class="btn wide" type="submit">${label}</button>`;

export const login = {
  title: 'Log in',
  render: ({ backend }) => html`<div class="narrow">
    <h1>Log in</h1>
    ${previewNote(backend)}
    <form novalidate>
      ${field({ name: 'email', label: 'Email', type: 'email', autocomplete: 'username', autocapitalize: 'none' })}
      ${field({ name: 'password', label: 'Password', type: 'password', autocomplete: 'current-password' })}
      ${formEnd('Log in')}
    </form>
    <p id="code-login" hidden><a href="#/login-code">Log in with a texted code instead</a></p>
    <p><a href="#/forgot-password">Forgot your password?</a></p>
    <p>New to EquiFi? <a href="#/create-account">Create an account</a></p>
  </div>`,
  mount(root, { backend, enterApp }) {
    bindForm(root.querySelector('form'), {
      validate: validateSignIn,
      async submit(values) { await backend.signIn(values); await enterApp(); },
    });
    backend.canTextCodes().then((available) => { root.querySelector('#code-login').hidden = !available; });
  },
};

export const createAccount = {
  title: 'Create account',
  render: ({ backend }) => html`<div class="narrow">
    <h1>Create your account</h1>
    <p class="lead">It’s free, and you don’t need to add payment details.</p>
    ${previewNote(backend)}
    <form novalidate>
      ${field({ name: 'fullName', label: 'Full name', autocomplete: 'name' })}
      ${field({ name: 'email', label: 'Email', type: 'email', autocomplete: 'username', autocapitalize: 'none' })}
      ${field({ name: 'password', label: 'Password', type: 'password', autocomplete: 'new-password', hint: `At least ${PASSWORD_MIN} characters.` })}
      <div class="field">
        <label class="check"><input type="checkbox" name="agree" aria-describedby="agree-error">
          <span>I have read the <a href="/privacy.html" target="_blank" rel="noopener">Privacy Policy</a> and I am at least 18.</span></label>
        <p class="error" id="agree-error"></p>
      </div>
      ${formEnd('Create account')}
    </form>
    <p>Already have an account? <a href="#/login">Log in</a></p>
  </div>`,
  mount(root, { backend, enterApp, go }) {
    bindForm(root.querySelector('form'), {
      validate: validateSignUp,
      async submit(values) {
        const { needsConfirmation } = await backend.signUp(values);
        if (needsConfirmation) go('/check-email');
        else await enterApp();
      },
    });
  },
};

export const checkEmail = {
  title: 'Check your email',
  render: () => html`<div class="narrow">
    <h1>Check your email</h1>
    <p class="lead">We sent you a link to confirm your address. Open it to finish creating your account.</p>
    <p>Nothing after a few minutes? Look in your spam folder. If you already had an account with that email,
      <a href="#/login">log in</a> or <a href="#/forgot-password">reset your password</a> instead.</p>
  </div>`,
};

export const forgotPassword = {
  title: 'Reset password',
  render: ({ backend }) => html`<div class="narrow">
    <h1>Reset your password</h1>
    ${backend.isPreview ? html`<p class="note">Password reset sends an email, which preview mode can’t do.
        Create another account to keep exploring.</p>
      <p><a class="btn" href="#/create-account">Create an account</a></p>`
    : html`<p class="lead">Enter your email and we’ll send you a link to choose a new password.</p>
      <form novalidate>
        ${field({ name: 'email', label: 'Email', type: 'email', autocomplete: 'username', autocapitalize: 'none' })}
        ${formEnd('Send link')}
      </form>`}
    <p><a href="#/login">Back to log in</a></p>
  </div>`,
  mount(root, { backend }) {
    const form = root.querySelector('form');
    if (!form) return;
    bindForm(form, {
      validate: ({ email }) => validateEmail(email),
      async submit({ email }) {
        await backend.requestPasswordReset(email);
        // Same answer whether or not the account exists, so emails can't be probed.
        form.outerHTML = html`<p class="note" role="status">If an account uses ${email}, a link is on its way.</p>`;
      },
    });
  },
};

export const newPassword = {
  title: 'Choose a new password',
  render: () => html`<div class="narrow">
    <h1>Choose a new password</h1>
    <form novalidate>
      ${field({ name: 'password', label: 'New password', type: 'password', autocomplete: 'new-password', hint: `At least ${PASSWORD_MIN} characters.` })}
      ${formEnd('Save password')}
    </form>
  </div>`,
  mount(root, { backend, enterApp, toast }) {
    bindForm(root.querySelector('form'), {
      validate: ({ password }) => validatePassword(password),
      async submit({ password }) {
        await backend.setNewPassword(password);
        await enterApp();
        toast('Your password has been changed.');
      },
    });
  },
};
