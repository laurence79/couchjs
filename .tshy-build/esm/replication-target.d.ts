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
    abstract getChanges(options: ChangesOptions): Promise<ChangesResponse>;
    abstract getDocument(docId: string): Promise<CouchDocument | null>;
    abstract putDocument(docId: string, doc: CouchDocument): Promise<boolean>;
    abstract deleteDocument(docId: string, rev: string): Promise<boolean>;
    abstract createDatabase(): Promise<boolean>;
    abstract ensureFullCommit(): Promise<boolean>;
    getInfo(): ReplicationTargetInfo;
    isLocal(): boolean;
    isRemote(): boolean;
}
export declare class LocalReplicationTarget extends ReplicationTarget {
    private database;
    constructor(info: ReplicationTargetInfo, database: InMemoryDatabase);
    getChanges(options: ChangesOptions): Promise<ChangesResponse>;
    getDocument(docId: string): Promise<CouchDocument | null>;
    putDocument(docId: string, doc: CouchDocument): Promise<boolean>;
    deleteDocument(docId: string, rev: string): Promise<boolean>;
    createDatabase(): Promise<boolean>;
    ensureFullCommit(): Promise<boolean>;
}
export declare class RemoteReplicationTarget extends ReplicationTarget {
    getChanges(options: ChangesOptions): Promise<ChangesResponse>;
    getDocument(docId: string): Promise<CouchDocument | null>;
    putDocument(docId: string, doc: CouchDocument): Promise<boolean>;
    deleteDocument(docId: string, rev: string): Promise<boolean>;
    createDatabase(): Promise<boolean>;
    ensureFullCommit(): Promise<boolean>;
}
export declare class ReplicationTargetFactory {
    static create(url: string, getDatabaseFn?: (host: string, port: number, database: string) => InMemoryDatabase | null, currentServerUuid?: string): Promise<ReplicationTarget>;
    private static getServerUuid;
    private static parseUrl;
}
//# sourceMappingURL=replication-target.d.ts.map