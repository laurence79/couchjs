import { EventEmitter } from 'events';
import { CouchDocument, ChangeEvent, ChangesResponse, ChangesOptions } from './types.js';

export interface ChangesFeedOptions extends ChangesOptions {
  // Additional options for pub/sub functionality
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

export class ChangesFeed {
  private changeEvents: ChangeEvent[] = [];
  private updateSeq: number = 0;
  private subscriptions: Map<string, ChangesFeedSubscription> = new Map();
  private subscriptionCounter: number = 0;

  /**
   * Record a document change
   */
  recordChange(id: string, rev: string, deleted: boolean = false, doc?: CouchDocument, updateSeq?: number): void {
    // Skip _local documents - they should not be included in changes feed
    if (id.startsWith('_local/')) {
      return;
    }

    const seq = updateSeq !== undefined ? updateSeq : ++this.updateSeq;
    
    const change: ChangeEvent = {
      seq: seq.toString(),
      id,
      changes: [{ rev }]
    };

    if (deleted) {
      change.deleted = true;
    }

    if (doc && !deleted) {
      change.doc = doc;
    }

    this.changeEvents.push(change);
    this.updateSeq = seq;

    // Notify all active subscriptions
    this.notifySubscriptions(change);
  }

  /**
   * Get changes with filtering and pagination
   */
  getChanges(options: ChangesOptions = {}): ChangesResponse {
    let filteredChanges = [...this.changeEvents];

    // Filter by since parameter
    if (options.since) {
      const sinceSeq = parseInt(options.since);
      filteredChanges = filteredChanges.filter(change => parseInt(change.seq) > sinceSeq);
    }

    // Filter by doc_ids
    if (options.doc_ids && options.doc_ids.length > 0) {
      filteredChanges = filteredChanges.filter(change => options.doc_ids!.includes(change.id));
    }

    // Apply custom filter function if provided (placeholder)
    if (options.filter && options.filter !== '_doc_ids') {
      console.warn('Custom filter functions not yet implemented, only _doc_ids supported');
    }

    // Apply conflicts parameter (placeholder)
    if (options.conflicts) {
      // In a real implementation, this would include conflict revisions
    }

    // Apply style parameter (placeholder)
    if (options.style === 'all_docs') {
      // In a real implementation, this would include all document revisions
    }

    // Apply descending order if requested (before limiting)
    if (options.descending) {
      filteredChanges.reverse();
    }

    // Apply limit (after sorting)
    if (options.limit && options.limit > 0) {
      filteredChanges = filteredChanges.slice(0, options.limit);
    }

    // Include docs if requested
    if (options.include_docs) {
      filteredChanges = filteredChanges.map(change => {
        if (!change.deleted && !change.doc) {
          // Note: We can't access documents here, this should be handled by the caller
          // For now, we'll just return the change as-is
        }
        return change;
      });
    }

    const lastSeq = this.changeEvents.length > 0 ? this.changeEvents[this.changeEvents.length - 1].seq : '0';

    return {
      results: filteredChanges,
      last_seq: lastSeq
    };
  }

  /**
   * Subscribe to changes feed with pub/sub interface
   */
  subscribe(options: ChangesFeedOptions = {}): ChangesFeedSubscription {
    const subscriptionId = `sub_${++this.subscriptionCounter}`;
    const emitter = new EventEmitter();
    
    const subscription: ChangesFeedSubscription = {
      id: subscriptionId,
      options,
      lastSeq: options.since || '0',
      emitter
    };

    // Set up heartbeat if specified
    if (options.heartbeat && options.heartbeat > 0) {
      subscription.heartbeat = setInterval(() => {
        emitter.emit('heartbeat');
      }, options.heartbeat);
      // Don't keep the process alive if this is the only timer
      subscription.heartbeat.unref();
    }

    // Set up timeout if specified
    if (options.timeout && options.timeout > 0) {
      subscription.timeout = setTimeout(() => {
        this.unsubscribe(subscriptionId);
        emitter.emit('timeout');
      }, options.timeout);
      // Don't keep the process alive if this is the only timer
      subscription.timeout.unref();
    }

    this.subscriptions.set(subscriptionId, subscription);
    
    // Emit initial connection event
    emitter.emit('connected', { subscriptionId, lastSeq: subscription.lastSeq });

    return subscription;
  }

  /**
   * Unsubscribe from changes feed
   */
  unsubscribe(subscriptionId: string): boolean {
    const subscription = this.subscriptions.get(subscriptionId);
    if (!subscription) {
      return false;
    }

    // Clean up timers
    if (subscription.heartbeat) {
      clearInterval(subscription.heartbeat);
    }
    if (subscription.timeout) {
      clearTimeout(subscription.timeout);
    }

    // Emit disconnect event
    subscription.emitter.emit('disconnected', { subscriptionId });

    // Remove subscription
    this.subscriptions.delete(subscriptionId);
    return true;
  }

  /**
   * Get all active subscriptions (for debugging)
   */
  getActiveSubscriptions(): string[] {
    return Array.from(this.subscriptions.keys());
  }

  /**
   * Get current update sequence
   */
  getUpdateSeq(): number {
    return this.updateSeq;
  }

  /**
   * Clear all changes and subscriptions
   */
  clear(): void {
    // Clean up all subscriptions
    for (const subscriptionId of this.subscriptions.keys()) {
      this.unsubscribe(subscriptionId);
    }
    
    this.changeEvents = [];
    this.updateSeq = 0;
  }


  private notifySubscriptions(change: ChangeEvent): void {
    for (const subscription of this.subscriptions.values()) {
      // Check if this change matches the subscription criteria
      if (this.matchesSubscription(change, subscription)) {
        // Update last sequence
        subscription.lastSeq = change.seq;
        
        // Emit the change
        subscription.emitter.emit('change', change);
      }
    }
  }

  private matchesSubscription(change: ChangeEvent, subscription: ChangesFeedSubscription): boolean {
    const options = subscription.options;

    // Check since parameter
    if (options.since && parseInt(change.seq) <= parseInt(options.since)) {
      return false;
    }

    // Check doc_ids filter
    if (options.doc_ids && options.doc_ids.length > 0) {
      if (!options.doc_ids.includes(change.id)) {
        return false;
      }
    }

    // Check custom filter (placeholder)
    if (options.filter && options.filter !== '_doc_ids') {
      // Custom filters not implemented yet
      return false;
    }

    return true;
  }

  /**
   * Purge all changes for a document (used when document is permanently purged)
   */
  public purgeDocument(docId: string): void {
    // Remove all change events for this document
    this.changeEvents = this.changeEvents.filter(change => change.id !== docId);
  }

  /**
   * Dispose of all resources
   */
  [Symbol.dispose](): void {
    this.clear();
  }
}
