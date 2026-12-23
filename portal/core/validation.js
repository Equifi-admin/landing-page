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

/**
 * "(305) 555-0100" becomes "+13055550100". Without a "+" it is read as a US number.
 * Returns null when it isn't a phone number.
 */
export function parsePhone(text) {
  const value = String(text ?? '').trim();
  if (!/^\+?[\d\s().-]+$/.test(value)) return null;
  const digits = value.replace(/\D/g, '');
  if (value.startsWith('+') && !digits.startsWith('1')) return /^[2-9]\d{7,14}$/.test(digits) ? `+${digits}` : null;
  const us = /^1?([2-9]\d{2}[2-9]\d{6})$/.exec(digits);
  return us ? `+1${us[1]}` : null;
}
export function validatePhone(text) {
  return parsePhone(text) ? {} : { phone: 'Enter a mobile number, such as 305 555 0100. Start with + and the country code if it’s outside the US.' };
}
/** Must match the code length set in the Twilio Verify service. */
export const CODE_LENGTH = 8;
export function validateCode(code) {
  return /^\d+$/.test(code) && code.length === CODE_LENGTH ? {} : { code: `Enter the ${CODE_LENGTH} digits from the text message.` };
}

/** "1,250.50" becomes 125050 cents. Returns null when it isn't an amount of money. */
export function parseDollars(text) {
  const clean = String(text ?? '').trim().replace(/^\$/, '').replace(/,/g, '');
  if (!/^\d{1,12}(\.\d{1,2})?$/.test(clean)) return null;
  const [dollars, cents = ''] = clean.split('.');
  return Number(dollars) * 100 + Number(cents.padEnd(2, '0'));
}

const isCount = (value, min = 1) => Number.isInteger(value) && value >= min && value <= 2147483647;

export function validateOffering(offering) {
  const errors = {};
  if (!offering.name) errors.name = 'Enter a name.';
  else if (offering.name.length > 120) errors.name = 'Use 120 characters or fewer.';
  if (!offering.location) errors.location = 'Enter a location.';
  if (!offering.summary) errors.summary = 'Enter a one-line summary.';
  if (!(offering.sharePriceCents > 0)) errors.sharePrice = 'Enter a price, such as 25 or 25.50.';
  if (!isCount(offering.totalShares)) errors.totalShares = 'Enter a whole number.';
  if (!isCount(offering.minShares)) errors.minShares = 'Enter a whole number.';
  else if (offering.minShares > offering.totalShares) errors.minShares = 'This is more than the total number of shares.';
  if (offering.targetYieldBps !== null && !isCount(offering.targetYieldBps, 0)) errors.targetYield = 'Enter a percentage, such as 4.5, or leave it empty.';
  if (offering.termMonths !== null && !isCount(offering.termMonths)) errors.termMonths = 'Enter a number of months, or leave it empty.';
  return errors;
}

export function validateTransaction({ offeringId, kind, amountCents, shares, occurredOn }) {
  const errors = {};
  if (!offeringId) errors.offeringId = 'Choose an investment.';
  if (!(amountCents > 0)) errors.amount = 'Enter an amount, such as 250 or 250.50.';
  if (['purchase', 'sale'].includes(kind) && !isCount(shares)) errors.shares = 'Enter a whole number of shares.';
  if (!occurredOn) errors.occurredOn = 'Choose a date.';
  return errors;
}

export function validateShares(shares, offering) {
  const available = offering.totalShares - offering.reservedShares;
  if (!Number.isInteger(shares) || shares < 1) return { shares: 'Enter a whole number of shares.' };
  if (shares < offering.minShares) return { shares: `The minimum is ${offering.minShares} shares.` };
  if (shares > available) return { shares: `Only ${available.toLocaleString('en-US')} shares are left.` };
  return {};
}
