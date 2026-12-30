// playground/finally_defer_test.ts

let cleanupExecuted = false;

export function testFinallyWithEarlyReturn(shouldEarlyReturn: boolean): boolean {
  cleanupExecuted = false;

  try {
    if (shouldEarlyReturn) {
      // Erken return: defer mantığı sayesinde çıkmadan önce finally çalışmalıdır!
      return true;
    }
  } finally {
    cleanupExecuted = true;
  }

  return false;
}

export function isCleanupDone(): boolean {
  return cleanupExecuted;
}