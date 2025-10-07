import { ReplicationTarget } from './replication-target.js';
import { AbortControllerManager } from './abort-controller-manager.js';
import { ChangesResponse } from './types.js';
export interface ReplicationStats {
    docsRead: number;
    docsWritten: number;
    docWriteFailures: number;
    missingChecked: number;
    missingFound: number;
    lastSeq?: string;
}
export interface ReplicationCheckpoint {
    _id: string;
    _rev?: string;
    source_last_seq: string;
    target_last_seq: string;
    session_id: string;
    start_time: string;
    end_time?: string;
    doc_write_failures: number;
    docs_read: number;
    docs_written: number;
    missing_checked: number;
    missing_found: number;
    record_seq: number;
}
export declare class ReplicationCoordinator {
    private abortControllerManager;
    constructor(abortControllerManager: AbortControllerManager);
    private generateCheckpointId;
    saveCheckpoint(target: ReplicationTarget, source: string, targetUrl: string, sessionId: string, stats: ReplicationStats, startTime: Date, endTime?: Date, abortController?: AbortController): Promise<void>;
    getCheckpoint(target: ReplicationTarget, source: string, targetUrl: string, abortController?: AbortController): Promise<ReplicationCheckpoint | null>;
    replicate(source: ReplicationTarget, target: ReplicationTarget, options?: {
        since?: string;
        batchSize?: number;
        createTarget?: boolean;
        sessionId?: string;
        sourceUrl?: string;
        targetUrl?: string;
        abortController?: AbortController;
    }): Promise<ReplicationStats>;
    replicateBatch(source: ReplicationTarget, target: ReplicationTarget, changes: ChangesResponse, options?: {
        createTarget?: boolean;
        abortController?: AbortController;
    }): Promise<ReplicationStats>;
}
//# sourceMappingURL=replication-coordinator.d.ts.map