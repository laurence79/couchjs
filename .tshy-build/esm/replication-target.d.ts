import { CouchDocument, ChangesResponse, ChangesOptions } from './types.js';
import { InMemoryDatabase } from './database.js';
export interface ReplicationTargetInfo {
    url: string;
    host: string;
    port: number;
    database: string;
}
export declare abstract class ReplicationTarget {
    protected info: ReplicationTargetInfo;
    constructor(info: ReplicationTargetInfo);
    abstract getChanges(options: ChangesOptions, abortController?: AbortController): Promise<ChangesResponse>;
    abstract getDocument(docId: string, abortController?: AbortController): Promise<CouchDocument | null>;
    abstract putDocument(docId: string, doc: CouchDocument, abortController?: AbortController): Promise<boolean>;
    abstract deleteDocument(docId: string, rev: string, abortController?: AbortController): Promise<boolean>;
    abstract createDatabase(abortController?: AbortController): Promise<boolean>;
    abstract ensureFullCommit(abortController?: AbortController): Promise<boolean>;
    getInfo(): ReplicationTargetInfo;
    isLocal(): boolean;
    isRemote(): boolean;
}
export declare class LocalReplicationTarget extends ReplicationTarget {
    private database;
    constructor(info: ReplicationTargetInfo, database: InMemoryDatabase);
    getChanges(options: ChangesOptions, abortController?: AbortController): Promise<ChangesResponse>;
    getDocument(docId: string, abortController?: AbortController): Promise<CouchDocument | null>;
    putDocument(docId: string, doc: CouchDocument, abortController?: AbortController): Promise<boolean>;
    deleteDocument(docId: string, rev: string, abortController?: AbortController): Promise<boolean>;
    createDatabase(abortController?: AbortController): Promise<boolean>;
    ensureFullCommit(abortController?: AbortController): Promise<boolean>;
}
export declare class RemoteReplicationTarget extends ReplicationTarget {
    getChanges(options: ChangesOptions, abortController?: AbortController): Promise<ChangesResponse>;
    getDocument(docId: string, abortController?: AbortController): Promise<CouchDocument | null>;
    putDocument(docId: string, doc: CouchDocument, abortController?: AbortController): Promise<boolean>;
    deleteDocument(docId: string, rev: string, abortController?: AbortController): Promise<boolean>;
    createDatabase(abortController?: AbortController): Promise<boolean>;
    ensureFullCommit(abortController?: AbortController): Promise<boolean>;
}
export declare class ReplicationTargetFactory {
    static create(url: string, getDatabaseFn?: (host: string, port: number, database: string) => InMemoryDatabase | null, currentServerUuid?: string, abortController?: AbortController): Promise<ReplicationTarget>;
    private static getServerUuid;
    private static parseUrl;
}
//# sourceMappingURL=replication-target.d.ts.map