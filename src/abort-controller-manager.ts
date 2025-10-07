/**
 * Manages abort controllers and promises for individual fetch operations
 * Ensures proper cleanup and graceful shutdown
 */
export class AbortControllerManager {
  private activeOperations: Map<string, { controller: AbortController; promise: Promise<any> }> = new Map();
  private operationCounter: number = 0;

  /**
   * Track an operation with automatic abort controller management
   * @param operationName - Human-readable name for the operation (for debugging)
   * @param operation - Function that takes an abort controller and returns a promise
   * @returns Promise that resolves to the operation result
   */
  async track<T>(operationName: string, operation: (abortController: AbortController) => Promise<T>): Promise<T> {
    const id = `${operationName}_${++this.operationCounter}_${Date.now()}`;
    const controller = new AbortController();
    
    // Create the operation promise
    const promise = operation(controller);
    
    // Track the operation
    this.activeOperations.set(id, { controller, promise });
    
    try {
      // Wait for the operation to complete
      const result = await promise;
      return result;
    } finally {
      // Clean up the operation
      this.activeOperations.delete(id);
    }
  }

  /**
   * Get the number of active operations
   */
  getActiveCount(): number {
    return this.activeOperations.size;
  }

  /**
   * Abort all active operations
   * This is called when the server is shutting down
   */
  private abortAll(): void {
    console.log(`Aborting ${this.activeOperations.size} active operations`);
    
    for (const [id, { controller }] of this.activeOperations) {
      if (!controller.signal.aborted) {
        console.log(`Aborting operation: ${id}`);
        controller.abort();
      }
    }
  }

  /**
   * Wait for all active operations to complete
   * This is used during server shutdown to ensure graceful cleanup
   */
  private async waitForCompletion(timeoutMs: number = 5000): Promise<void> {
    const operations = Array.from(this.activeOperations.values());
    
    if (operations.length === 0) {
      return;
    }

    console.log(`Waiting for ${operations.length} operations to complete...`);
    
    try {
      // Wait for all operations to complete with a timeout
      const timeoutPromise = new Promise((_, reject) => {
        const timeout = setTimeout(() => reject(new Error(`Timeout after ${timeoutMs}ms`)), timeoutMs);
        // Don't keep the process alive if this is the only timer
        timeout.unref();
      });
      
      await Promise.race([
        Promise.allSettled(operations.map(op => op.promise)),
        timeoutPromise
      ]);
    } catch (error) {
      console.warn(`Warning: Operations did not complete within ${timeoutMs}ms timeout`);
    }
    
    // Clear all operations after waiting
    this.activeOperations.clear();
  }

  /**
   * Async disposal method that aborts all operations and waits for completion
   * This implements Symbol.asyncDispose for automatic cleanup
   */
  async [Symbol.asyncDispose](): Promise<void> {
    this.abortAll();
    await this.waitForCompletion();
  }
}
