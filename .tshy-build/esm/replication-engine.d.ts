import { InMemoryDatabase } from './database.js';
import { AbortControllerManager } from './abort-controller-manager.js';
export interface ReplicationTask {
    id: string;
    sessionId: string;
    source: string;
    target: string;
    continuous: boolean;
    filter?: string;
    query_params?: Record<string, any>;
    doc_ids?: string[];
    since: string;
    create_target?: boolean;
    checkpoint_interval: number;
    batch_size: number;
    status: 'running' | 'completed' | 'failed' | 'cancelled';
    startTime: Date;
    lastCheckpoint?: Date;
    docs_read?: number;
    docs_written?: number;
    doc_write_failures?: number;
    missing_checked?: number;
    missing_found?: number;
    error?: string;
}
export interface ReplicationResult {
    ok: boolean;
    session_id: string;
    source_last_seq: string;
    replication_id_version?: number;
    history?: {
        session_id: string;
        start_time: string;
        end_time: string;
        docs_read: number;
        docs_written: number;
        doc_write_failures: number;
        status: string;
    }[];
}
export declare class ReplicationEngine {
    private tasks;
    private activeTasks;
    private taskCounter;
    private getDatabaseFn?;
    private createDatabaseFn?;
    private currentServerUuid?;
    private coordinator;
    private abortControllerManager;
    constructor(abortControllerManager: AbortControllerManager);
    /**
     * Start a replication task
     */
    startReplication(source: string, target: string, options?: {
        continuous?: boolean;
        filter?: string;
        query_params?: Record<string, any>;
        doc_ids?: string[];
        since?: string;
        create_target?: boolean;
        checkpoint_interval?: number;
        batch_size?: number;
    }): Promise<ReplicationResult>;
    /**
     * Stop a replication task
     */
    stopReplication(taskId: string): void;
    /**
     * Get all replication tasks
     */
    getTasks(): ReplicationTask[];
    /**
     * Get a specific replication task
     */
    getTask(taskId: string): ReplicationTask | null;
    /**
     * Set database access functions for local database operations
     */
    setDatabaseAccess(getDatabaseFn: (host: string, port: number, database: string) => InMemoryDatabase | null, createDatabaseFn: (host: string, port: number, database: string) => void, currentServerUuid?: string): void;
    /**
     * Clear all replication tasks
     */
    clear(): void;
    private performReplication;
    private performReplicationInternal;
    private generateSessionId;
    /**
     * Async disposal method that clears all replication tasks
     * This implements Symbol.asyncDispose for automatic cleanup
     */
    [Symbol.asyncDispose](): Promise<void>;
}
//# sourceMappingURL=replication-engine.d.ts.map