/** Agent updates that should render as an error, not as normal progress. */
export function isLaunchFailure(body: string): boolean {
  return /cursor blocked the launch|grok build failed|usage_limit_exceeded|dispatch failed|cursor api \d/i.test(body);
}
