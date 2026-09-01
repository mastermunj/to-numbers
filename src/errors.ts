/** Raised when strict parsing encounters words outside the selected locale grammar. */
export class UnknownTokenError extends SyntaxError {
  public readonly code = 'UNKNOWN_TOKEN' as const;

  constructor(
    public readonly localeCode: string,
    public readonly tokens: readonly string[],
  ) {
    super(
      `Unknown token${tokens.length === 1 ? '' : 's'} for locale "${localeCode}": ${tokens.map((token) => `"${token}"`).join(', ')}`,
    );
    this.name = 'UnknownTokenError';
  }
}
