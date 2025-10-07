/**
 * Manages abort controllers and promises for individual fetch operations
 * Ensures proper cleanup and graceful shutdown
 */
export declare class AbortControllerManager {
    private activeOperations;
    private operationCounter;
    /**
     * Track an operation with automatic abort controller management
     * @param operationName - Human-readable name for the operation (for debugging)
     * @param operation - Function that takes an abort controller and returns a promise
     * @returns Promise that resolves to the operation result
     */
    track<T>(operationName: string, operation: (abortController: AbortController) => Promise<T>): Promise<T>;
    /**
     * Abort all active operations
     * This is called when the server is shutting down
     */
    abortAll(): void;
    /**
     * Get the number of active operations
     */
    getActiveCount(): number;
    /**
     * Wait for all active operations to complete
     * This is used during server shutdown to ensure graceful cleanup
     */
    waitForCompletion(timeoutMs?: number): Promise<void>;
    /**
     * Async disposal method that aborts all operations and waits for completion
     * This implements Symbol.asyncDispose for automatic cleanup
     */
    [Symbol.asyncDispose](): Promise<void>;
}
//# sourceMappingURL=abort-controller-manager.d.ts.map