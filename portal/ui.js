// Small helpers for building screens. No framework and no build step.

class SafeHtml extends String {}

/** Template tag that escapes every value, unless it came from html`` itself. */
export function html(strings, ...values) {
  const show = (value) => {
    if (Array.isArray(value)) return value.map(show).join('');
    if (value === null || value === undefined || value === false) return '';
    if (value instanceof SafeHtml) return value;
    return String(value).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  };
  return new SafeHtml(strings.reduce((out, part, i) => out + show(values[i - 1]) + part));
}

const ICONS = {
  home: 'M3 11 12 4l9 7v9h-6v-6H9v6H3z',
  browse: 'M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM15.5 15.5 21 21',
  portfolio: 'M4 20V10h4v10zM10 20V4h4v16zM16 20v-7h4v7z',
  activity: 'M4 6h16M4 12h16M4 18h10',
  listings: 'M4 5h16v5H4zM4 14h16v5H4z',
  users: 'M9 5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7zM2.5 20c0-3.5 3-5.5 6.5-5.5s6.5 2 6.5 5.5M16 5.3a3.5 3.5 0 0 1 0 6.4M18 15c2.2.7 3.5 2.5 3.5 5',
  back: 'M10 5l-7 7 7 7M3 12h18',
  profile: 'M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM4 21c0-4 3.5-6 8-6s8 2 8 6',
  bookmark: 'M6 4h12v17l-6-4.5L6 21z',
};
export const icon = (name) => html`<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[name]}"/></svg>`;

/** A labelled input with room for a hint and an error message. */
export function field({ name, label, type = 'text', value = '', hint, options, ...attributes }) {
  const extra = Object.entries(attributes).map(([key, v]) => (v === true ? html` ${key}` : html` ${key}="${v}"`));
  const described = `${hint ? `${name}-hint ` : ''}${name}-error`;
  const control = options
    ? html`<select id="${name}" name="${name}" aria-describedby="${described}"${extra}>${options.map(([key, text]) => html`
        <option value="${key}"${key === value ? html` selected` : ''}>${text}</option>`)}</select>`
    : type === 'textarea' ? html`<textarea id="${name}" name="${name}" aria-describedby="${described}"${extra}>${value}</textarea>`
    : html`<input id="${name}" name="${name}" type="${type}" value="${value}" aria-describedby="${described}"${extra}>`;
  return html`<div class="field">
    <label for="${name}">${label}</label>
    ${type === 'password' ? html`<div class="password">${control}
      <button type="button" class="reveal" data-reveal="${name}" aria-pressed="false" aria-label="Show ${label.toLowerCase()}">Show</button></div>` : control}
    ${hint && html`<p class="hint" id="${name}-hint">${hint}</p>`}
    <p class="error" id="${name}-error"></p>
  </div>`;
}

export function showErrors(form, errors) {
  for (const input of form.elements) {
    if (!input.name) continue;
    const message = errors[input.name] || '';
    if (message) input.setAttribute('aria-invalid', 'true');
    else input.removeAttribute('aria-invalid');
    const slot = form.querySelector(`#${input.name}-error`);
    if (slot) slot.textContent = message;
  }
  form.querySelector('[aria-invalid=true]')?.focus();
}

/**
 * Validates, submits and reports problems for a form.
 * `validate` returns { field: message }; `submit` does the work and may throw an AppError.
 */
export function bindForm(form, { read, validate = () => ({}), submit }) {
  const status = form.querySelector('.form-status');
  const button = form.querySelector('[type=submit]');
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (button.disabled) return;
    const values = read ? read(form) : Object.fromEntries(new FormData(form));
    const errors = validate(values);
    showErrors(form, errors);
    status.textContent = '';
    if (Object.keys(errors).length) return;
    button.disabled = true;
    form.setAttribute('aria-busy', 'true');
    try {
      await submit(values);
    } catch (error) {
      status.textContent = error.name === 'AppError' ? error.message : 'Something went wrong. Please try again.';
      if (error.name !== 'AppError') console.error(error);
    } finally {
      button.disabled = false;
      form.removeAttribute('aria-busy');
    }
  });
}

/** Asks for confirmation in a dialog. Resolves to true or false. */
export function confirmDialog({ title, body, action, danger = false }) {
  const dialog = document.createElement('dialog');
  dialog.setAttribute('aria-labelledby', 'dialog-title');
  dialog.innerHTML = html`<form method="dialog">
    <h2 id="dialog-title">${title}</h2><p>${body}</p>
    <div class="actions"><button class="btn secondary" value="no">Go back</button>
    <button class="btn${danger ? ' danger' : ''}" value="yes">${action}</button></div></form>`;
  document.body.append(dialog);
  dialog.showModal();
  return new Promise((resolve) => {
    dialog.addEventListener('close', () => {
      resolve(dialog.returnValue === 'yes');
      dialog.remove();
    });
  });
}

let toastTimer;
/** Runs something the user clicked, and reports any problem. Returns true if it worked. */
export async function attempt(work) {
  try {
    await work();
    return true;
  } catch (error) {
    if (error.name !== 'AppError') console.error(error);
    toast(error.name === 'AppError' ? error.message : 'Something went wrong. Please try again.');
    return false;
  }
}

export function toast(message) {
  const element = document.getElementById('toast');
  element.textContent = message;
  element.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => element.classList.remove('show'), 4000);
}
