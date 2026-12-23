export const PASSWORD_MIN = 10;

export const US_STATES = ('AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV '
  + 'NH NJ NM NY NC ND OH OK OR PA PR RI SC SD TN TX UT VT VA WA WV WI WY').split(' ');

// Each validator returns { field: message }. An empty object means valid.

export function validateEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || '').trim())
    ? {} : { email: 'Enter an email address like name@example.com.' };
}

export function validatePassword(password) {
  const value = String(password || '');
  if (value.length < PASSWORD_MIN) return { password: `Use at least ${PASSWORD_MIN} characters.` };
  // Supabase hashes only the first 72 bytes and rejects anything longer.
  if (encodeURIComponent(value).replace(/%../g, 'x').length > 72) return { password: 'Use 72 characters or fewer.' };
  return {};
}

export function validateSignUp({ fullName, email, password, agree }) {
  const errors = { ...validateEmail(email), ...validatePassword(password) };
  const name = String(fullName || '').trim();
  if (!name) errors.fullName = 'Enter your name.';
  else if (name.length > 120) errors.fullName = 'Use 120 characters or fewer.';
  if (!agree) errors.agree = 'Tick this box to create an account.';
  return errors;
}

export function validateSignIn({ email, password }) {
  return { ...validateEmail(email), ...(password ? {} : { password: 'Enter your password.' }) };
}

export function validateProfile({ fullName, phone, state }) {
  const errors = {};
  const name = String(fullName || '').trim();
  if (!name) errors.fullName = 'Enter your name.';
  else if (name.length > 120) errors.fullName = 'Use 120 characters or fewer.';
  if (phone && !/^\+?[\d\s().-]{7,30}$/.test(phone)) errors.phone = 'Enter a phone number, such as 305 555 0100.';
  if (state && !US_STATES.includes(state)) errors.state = 'Choose a state from the list.';
  return errors;
}

export function validateShares(shares, offering) {
  const available = offering.totalShares - offering.reservedShares;
  if (!Number.isInteger(shares) || shares < 1) return { shares: 'Enter a whole number of shares.' };
  if (shares < offering.minShares) return { shares: `The minimum is ${offering.minShares} shares.` };
  if (shares > available) return { shares: `Only ${available.toLocaleString('en-US')} shares are left.` };
  return {};
}
