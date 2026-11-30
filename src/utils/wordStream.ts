/**
 * Computes the next character index in `targetText` to reveal `wordsPerTick`
 * additional words (each word includes trailing whitespace/newlines so
 * markdown formatting and line breaks remain intact).
 */
export function computeNextWordRevealLength(
  targetText: string,
  currentLength: number,
  wordsPerTick = 1
): number {
  if (currentLength >= targetText.length) {
    return targetText.length;
  }

  let idx = currentLength;
  const steps = Math.max(1, wordsPerTick);

  for (let w = 0; w < steps && idx < targetText.length; w += 1) {
    // Advance past any leading whitespace before the next word
    while (idx < targetText.length && /\s/.test(targetText[idx])) {
      idx += 1;
    }
    // Advance through the word characters
    while (idx < targetText.length && !/\s/.test(targetText[idx])) {
      idx += 1;
    }
    // Include one trailing space/newline run if followed by more text so spacing stays natural
    while (idx < targetText.length && /\s/.test(targetText[idx])) {
      idx += 1;
    }
  }

  return Math.min(idx, targetText.length);
}

/**
 * Dynamically chooses how many words to reveal per tick so short/normal replies
 * appear strictly word-by-word while very long buffered bursts catch up smoothly.
 */
export function getAdaptiveWordsPerTick(remainingChars: number, streamDone: boolean): number {
  if (streamDone) {
    if (remainingChars > 400) return 6;
    if (remainingChars > 150) return 3;
    return 1;
  }
  if (remainingChars > 600) return 3;
  return 1;
}
