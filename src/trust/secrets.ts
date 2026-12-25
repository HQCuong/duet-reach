const LOGIN_HEADER = /^(authorization|(.*-)?(token|key))$/i;
const PLAIN_VALUE = /^((Bearer|Basic|token) )?[A-Za-z0-9_.+=-]{12,}$/;
const LOGIN = /^(https?:\/\/)[\w.~%+:-]+@([\w.-]+(?::\d+)?(?:\/[\w.~%+/-]*)?)$/;

// A login header is only ever sent, never run. One that holds a variable is shown.
export function headerValue(name: string, value: string): string {
  return LOGIN_HEADER.test(name) && PLAIN_VALUE.test(value) ? '(login hidden)' : value;
}

// Only for a value that is one whole web address.
export function withoutLogin(url: string): string {
  return url.replace(LOGIN, '$1***@$2');
}
