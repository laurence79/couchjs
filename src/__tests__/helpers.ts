/**
 * Poll for a condition to become true
 * @param condition Function that returns true when the condition is met
 * @param options Polling options
 * @returns Promise that resolves when condition is met or rejects on timeout
 */
export async function waitFor(
  condition: () => Promise<boolean> | boolean,
  options: {
    timeout?: number;
    interval?: number;
    timeoutMessage?: string;
  } = {}
): Promise<void> {
  const timeout = options.timeout ?? 5000; // Default 5 seconds
  const interval = options.interval ?? 50; // Default 50ms
  const timeoutMessage = options.timeoutMessage ?? 'Condition not met within timeout';
  
  const startTime = Date.now();
  
  while (true) {
    const result = await condition();
    if (result) {
      return;
    }
    
    if (Date.now() - startTime > timeout) {
      throw new Error(timeoutMessage);
    }
    
    await new Promise(resolve => setTimeout(resolve, interval));
  }
}

