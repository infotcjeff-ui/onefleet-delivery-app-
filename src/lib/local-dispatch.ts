// Reserved namespace for the localhost sandbox, not ordinary TEST-* order numbers.
export function isLocalDispatch(id: unknown): boolean {
  return typeof id === 'string' && /^TEST-OF-[0-9A-F]{12}-\d{2}$/i.test(id);
}

export function localDispatchHost(host: string) {
  return /^(localhost|127\.0\.0\.1)(?::\d{1,5})?$/i.test(host);
}
