/** Redact credentials from provider diagnostics, including explicit external options. */
export function redactConfiguredSecrets(message: string, configuration: unknown): string {
  const secrets = new Set<string>();
  const visited = new WeakSet<object>();
  const secretKey =
    /(?:password|passphrase|api[-_]?key|token|secret|authorization|cookie|credentials|license[-_]?key)$/i;
  const remember = (value: string) => {
    if (value.length > 0) {
      secrets.add(value);
      secrets.add(encodeURIComponent(value));
    }
  };
  const visit = (value: unknown, privateValue = false): void => {
    if (typeof value === 'string') {
      if (privateValue) {
        remember(value);
      }
      return;
    }
    if (value === null || typeof value !== 'object' || visited.has(value)) {
      return;
    }
    visited.add(value);
    for (const [key, item] of Object.entries(value)) {
      visit(item, privateValue || secretKey.test(key));
      if (typeof item === 'string' && /(?:url|origin)$/i.test(key)) {
        try {
          const url = new URL(item);
          if (url.password) {
            remember(url.password);
            remember(decodeURIComponent(url.password));
          }
          for (const [parameter, content] of url.searchParams) {
            if (secretKey.test(parameter)) {
              remember(content);
            }
          }
        } catch {
          // A provider may use a non-URL label. It is not a credential source.
        }
      }
    }
  };
  visit(configuration);
  let redacted = message;
  for (const secret of [...secrets].sort((a, b) => b.length - a.length)) {
    redacted = redacted.split(secret).join('[redacted]');
  }
  return redacted;
}
