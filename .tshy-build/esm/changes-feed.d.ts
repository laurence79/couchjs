import { EventEmitter } from 'events';
import { CouchDocument, ChangesResponse, ChangesOptions } from './types.js';
export interface ChangesFeedOptions extends ChangesOptions {
    heartbeat?: number;
    timeout?: number;
}
export interface ChangesFeedSubscription {
    id: string;
    options: ChangesFeedOptions;
    lastSeq: string;
    emitter: EventEmitter;
    heartbeat?: NodeJS.Timeout;
    timeout?: NodeJS.Timeout;
}
export declare class ChangesFeed {
    private changeEvents;
    private updateSeq;
    private subscriptions;
    private subscriptionCounter;
    /**
     * Record a document change
     */
    recordChange(id: string, rev: string, deleted?: boolean, doc?: CouchDocument, updateSeq?: number): void;
    /**
     * Get changes with filtering and pagination
     */
    getChanges(options?: ChangesOptions): ChangesResponse;
    /**
     * Subscribe to changes feed with pub/sub interface
     */
    subscribe(options?: ChangesFeedOptions): ChangesFeedSubscription;
    /**
     * Unsubscribe from changes feed
     */
    unsubscribe(subscriptionId: string): boolean;
    /**
     * Get all active subscriptions (for debugging)
     */
    getActiveSubscriptions(): string[];
    /**
     * Get current update sequence
     */
    getUpdateSeq(): number;
    /**
     * Clear all changes and subscriptions
     */
    clear(): void;
    /**
     * Dispose of all resources
     */
    dispose(): void;
    private notifySubscriptions;
    private matchesSubscription;
}
//# sourceMappingURL=changes-feed.d.ts.map