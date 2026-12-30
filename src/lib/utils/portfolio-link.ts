export const PORTFOLIO_ORIGIN = 'https://adenguo.com';

/** The only site a link to the portfolio may go to. A copy on localhost counts where `allowsLocal`. */
export function isPortfolioOrigin(origin: string, allowsLocal: boolean): boolean {
  if (origin === PORTFOLIO_ORIGIN) return true;
  return allowsLocal && URL.canParse(origin) && isLocalhost(new URL(origin).hostname);
}

export function isLocalhost(hostname: string): boolean {
  return ['localhost', '127.0.0.1', '[::1]'].includes(hostname);
}

/**
 * The page's address with the code that brings the visitor's conversation along. Browsers never send
 * the part after `#`, so the code stays out of the portfolio's request log.
 */
export function withHandoffCode(url: string, code: string): string {
  return `${url}#handoff=${encodeURIComponent(code)}`;
}
