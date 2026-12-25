const SECRET_NAME = /(^|[_-])(TOKEN|KEY|SECRET|PASSWORD|PASSWD|AUTHORIZATION)$/i;
const SECRET_VALUE = /^((Bearer|Basic|token) )?[A-Za-z0-9_.+=-]{12,}$/;
const LOGIN = /^(https?:\/\/)[\w.~%+:-]+@([\w.-]+(?::\d+)?(?:\/[\w.~%+/-]*)?)$/;

// Hidden only when both the name and the value look like a plain secret. Anything that could be a
// command, a path or a variable is shown.
export function secretOr(name: string, value: string): string {
  return SECRET_NAME.test(name) && SECRET_VALUE.test(value) ? '(secret hidden)' : value;
}

// Only for a value that is one whole web address.
export function withoutLogin(url: string): string {
  return url.replace(LOGIN, '$1***@$2');
}
