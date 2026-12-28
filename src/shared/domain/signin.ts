const HOSTS = /^(login\.microsoftonline\.com|login\.microsoft\.com|login\.live\.com|accounts\.google\.com|appleid\.apple\.com|idmsa\.apple\.com)$/i;
const PATHS = /\/(log-?in|log_in|sign-?in|sign_in|adfs|sso|saml2?|oauth2?\/(v2\.0\/)?authorize)(\/|\.[a-z]+$|$)/i;

export function isSignInUrl(address: string): boolean {
  if (!URL.canParse(address)) return false;
  const url = new URL(address);
  return HOSTS.test(url.hostname) || PATHS.test(url.pathname);
}
