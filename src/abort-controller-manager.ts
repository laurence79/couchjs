/**
 * Manages abort controllers and promises for individual fetch operations
 * Ensures proper cleanup and graceful shutdown
 */
export class AbortControllerManager {
  private activeOperations: Map<string, { controller: AbortController; promise: Promise<any> }> = new Map();
  private operationCounter: number = 0;

  /**
   * Register an operation with its promise
   * @param operationName - Human-readable name for the operation (for debugging)
   * @param promise - The promise that represents the operation
   * @returns Object with controller and cleanup function
   */
  registerOperation(operationName: string, promise: Promise<any>): { controller: AbortController; cleanup: () => void } {
    const id = `${operationName}_${++this.operationCounter}_${Date.now()}`;
    const controller = new AbortController();
    
    this.activeOperations.set(id, { controller, promise });
    
    const cleanup = () => {
      this.activeOperations.delete(id);
    };
    
    return { controller, cleanup };
  }

  /**
   * Create a new abort controller for an operation (legacy method for backward compatibility)
   * @param operationName - Human-readable name for the operation (for debugging)
   * @returns Object with controller and cleanup function
   */
  createController(operationName: string): { controller: AbortController; cleanup: () => void } {
    const id = `${operationName}_${++this.operationCounter}_${Date.now()}`;
    const controller = new AbortController();
    
    // Create a dummy promise that resolves immediately
    const promise = Promise.resolve();
    this.activeOperations.set(id, { controller, promise });
    
    const cleanup = () => {
      this.activeOperations.delete(id);
    };
    
    return { controller, cleanup };
  }

  /**
   * Abort all active operations
   * This is called when the server is shutting down
   */
  abortAll(): void {
    console.log(`Aborting ${this.activeOperations.size} active operations`);
    
    for (const [id, { controller }] of this.activeOperations) {
      if (!controller.signal.aborted) {
        console.log(`Aborting operation: ${id}`);
        controller.abort();
      }
    }
  }

  /**
   * Get the number of active operations
   */
  getActiveCount(): number {
    return this.activeOperations.size;
  }

  /**
   * Wait for all active operations to complete
   * This is used during server shutdown to ensure graceful cleanup
   */
  async waitForCompletion(timeoutMs: number = 5000): Promise<void> {
    const operations = Array.from(this.activeOperations.values());
    
    if (operations.length === 0) {
      return;
    }

    console.log(`Waiting for ${operations.length} operations to complete...`);
    
    try {
      // Wait for all operations to complete with a timeout
      await Promise.race([
        Promise.allSettled(operations.map(op => op.promise)),
        new Promise((_, reject) => 
          setTimeout(() => reject(new Error(`Timeout after ${timeoutMs}ms`)), timeoutMs)
        )
      ]);
    } catch (error) {
      console.warn(`Warning: Operations did not complete within ${timeoutMs}ms timeout`);
    }
    
    // Clear all operations after waiting
    this.activeOperations.clear();
  }
}
