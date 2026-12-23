const MESSAGES = {
  invalid_credentials: 'That email and password don’t match. Check them and try again.',
  email_not_confirmed: 'Confirm your email first. The link is in the message we sent you.',
  user_already_exists: 'An account with this email already exists. Log in instead.',
  weak_password: 'Choose a stronger password.',
  same_password: 'Your new password must be different from the current one.',
  link_expired: 'This link has expired or was already used. Request a new one.',
  rate_limited: 'Too many attempts. Wait a few minutes and try again.',
  not_signed_in: 'Your session has ended. Log in again.',
  email_not_allowed: 'We can’t send email to that address yet. Write to info@equifi.info for help.',
  signup_disabled: 'New accounts are closed right now.',
  network: 'We couldn’t reach EquiFi. Check your connection and try again.',
  offering_not_open: 'This offering isn’t open for reservations.',
  sample_offering: 'This is an example listing, so it can’t be reserved.',
  below_minimum: 'That’s below the minimum number of shares.',
  not_enough_shares: 'There aren’t that many shares left.',
  already_reserved: 'You already have a reservation here. Cancel it first to change the amount.',
  reservation_not_found: 'That reservation is no longer active.',
  account_has_investments: 'Your account has investment records, so it can’t be deleted here. Email info@equifi.info.',
  not_found: 'We couldn’t find that. It may have been removed.',
  user_banned: 'This account is suspended. Email info@equifi.info.',
  not_admin: 'Only admins can do that.',
  own_account: 'You can’t do that to your own account.',
  user_is_admin: 'Remove this person’s admin access first.',
  cannot_be_admin: 'Only confirmed accounts that aren’t suspended can be admins.',
  admin_account: 'Admin accounts can’t be deleted. Ask another admin to remove your admin access first.',
  offering_in_use: 'Investors have records with this listing, so it can’t be removed. Set its status to Closed instead.',
  below_taken_shares: 'Investors already hold or have reserved more shares than that.',
  not_enough_held: 'That would sell more shares than this person held at the time.',
  bad_photo: 'We couldn’t read that photo. Try a different JPEG, PNG or WebP file.',
  bad_code: 'That code isn’t right, or it has expired. Check it, or ask for a new one.',
  code_wait: 'Wait a minute before asking for another code.',
  sms_failed: 'We couldn’t text that number. Check it and try again.',
  sms_unavailable: 'We can’t send text messages yet.',
  phone_in_use: 'That number is verified on another account.',
  future_date: 'The date can’t be in the future.',
  unknown: 'Something went wrong. Please try again.',
};

const ALIASES = {
  email_exists: 'user_already_exists',
  email_address_not_authorized: 'email_not_allowed',
  email_address_invalid: 'email_not_allowed',
  otp_expired: 'link_expired',
  over_request_rate_limit: 'rate_limited',
  over_email_send_rate_limit: 'rate_limited',
  over_sms_send_rate_limit: 'code_wait',
  sms_send_failed: 'sms_failed',
  phone_provider_disabled: 'sms_unavailable',
  phone_exists: 'phone_in_use',
  session_not_found: 'not_signed_in',
  session_expired: 'not_signed_in',
  refresh_token_not_found: 'not_signed_in',
  bad_jwt: 'not_signed_in',
  no_authorization: 'not_signed_in',
  PGRST301: 'not_signed_in',
  PGRST303: 'not_signed_in',
};

/** An error with a stable `code` and a message that is safe to show. */
export class AppError extends Error {
  constructor(code, message) {
    super(message || MESSAGES[code] || MESSAGES.unknown);
    this.name = 'AppError';
    this.code = MESSAGES[code] ? code : 'unknown';
  }
}

/** Turn any error from the backend into an AppError. */
export function toAppError(error) {
  if (error instanceof AppError) return error;
  // Database functions raise their code as the message.
  for (const key of [error?.code, error?.message]) {
    const code = Object.hasOwn(ALIASES, key) ? ALIASES[key] : key;
    if (typeof code === 'string' && Object.hasOwn(MESSAGES, code)) return new AppError(code);
  }
  if (error?.name === 'AuthSessionMissingError') return new AppError('not_signed_in');
  if (error?.name === 'AuthRetryableFetchError' || /fetch|network/i.test(error?.message || '')) {
    return new AppError('network');
  }
  if (error?.status === 429) return new AppError('rate_limited');
  return new AppError('unknown');
}
