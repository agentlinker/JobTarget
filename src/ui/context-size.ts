const tokensPerKB = 1000;

export function estimatedKB(tokens: number) {
  return tokens / tokensPerKB;
}

export function tokensFromEstimatedKB(kb: number) {
  return Math.round(kb * tokensPerKB);
}

export function effectiveContextKB(windowTokens: number, thresholdPercent = 95) {
  const rawKB = estimatedKB(windowTokens) * (thresholdPercent / 100);
  if (rawKB >= 1) return Math.round(rawKB);
  return Math.max(0.001, Math.round(rawKB * 1000) / 1000);
}
