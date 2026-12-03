export const MAX_URL_LENGTH = 2048;

// Shared by every user-supplied URL field: http(s) only, protocol required, no embedded credentials.
export const HTTP_URL_OPTIONS = {
  protocols: ['http', 'https'],
  require_protocol: true,
  disallow_auth: true,
};
