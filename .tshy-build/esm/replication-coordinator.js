export class ReplicationCoordinator {
    generateCheckpointId(source, target) {
        // Create a hash of source and target URLs for the checkpoint ID
        const sourceHash = Buffer.from(source).toString('base64').replace(/[^a-zA-Z0-9]/g, '').substring(0, 8);
        const targetHash = Buffer.from(target).toString('base64').replace(/[^a-zA-Z0-9]/g, '').substring(0, 8);
        return `replication-checkpoint-${sourceHash}-${targetHash}`;
    }
    async saveCheckpoint(target, source, targetUrl, sessionId, stats, startTime, endTime) {
        try {
            const checkpointId = this.generateCheckpointId(source, targetUrl);
            const checkpoint = {
                _id: checkpointId,
                source_last_seq: stats.lastSeq || '0',
                target_last_seq: stats.lastSeq || '0',
                session_id: sessionId,
                start_time: startTime.toISOString(),
                end_time: endTime?.toISOString(),
                doc_write_failures: stats.docWriteFailures,
                docs_read: stats.docsRead,
                docs_written: stats.docsWritten,
                missing_checked: stats.missingChecked,
                missing_found: stats.missingFound,
                record_seq: Date.now()
            };
            // Try to get existing checkpoint to update it
            try {
                const existingCheckpoint = await target.getDocument(checkpointId);
                if (existingCheckpoint) {
                    checkpoint._rev = existingCheckpoint._rev;
                }
            }
            catch (error) {
                // Checkpoint doesn't exist, will create new one
            }
            // Save checkpoint as _local document
            await target.putDocument(checkpointId, checkpoint);
        }
        catch (error) {
            console.error('Failed to save replication checkpoint:', error);
            // Don't throw - checkpoint failure shouldn't stop replication
        }
    }
    async getCheckpoint(target, source, targetUrl) {
        try {
            const checkpointId = this.generateCheckpointId(source, targetUrl);
            const checkpoint = await target.getDocument(checkpointId);
            return checkpoint;
        }
        catch (error) {
            // Checkpoint doesn't exist
            return null;
        }
    }
    async replicate(source, target, options = {}) {
        const batchSize = options.batchSize || 100;
        const createTarget = options.createTarget || false;
        const sessionId = options.sessionId || `session_${Date.now()}`;
        const sourceUrl = options.sourceUrl || source.getInfo().url;
        const targetUrl = options.targetUrl || target.getInfo().url;
        let docsRead = 0;
        let docsWritten = 0;
        let docWriteFailures = 0;
        let missingChecked = 0;
        let missingFound = 0;
        const startTime = new Date();
        try {
            // Ensure target database exists if requested
            if (createTarget) {
                await target.createDatabase();
            }
            // Try to load existing checkpoint
            let since = options.since || '0';
            const checkpoint = await this.getCheckpoint(target, sourceUrl, targetUrl);
            if (checkpoint && !options.since) {
                since = checkpoint.source_last_seq;
                console.log(`Resuming replication from checkpoint: ${since}`);
            }
            // Check if operation is aborted before getting changes
            if (options.abortController?.signal.aborted) {
                throw new Error('Replication aborted');
            }
            // Get changes from source
            const changes = await source.getChanges({
                since,
                limit: batchSize,
                include_docs: true
            });
            // Process each change
            for (const change of changes.results) {
                docsRead++;
                try {
                    if (change.deleted) {
                        // Handle document deletion
                        const success = await target.deleteDocument(change.id, change.changes[0].rev);
                        if (success) {
                            docsWritten++;
                        }
                        else {
                            docWriteFailures++;
                        }
                    }
                    else if (change.doc) {
                        // Handle document creation/update
                        const success = await target.putDocument(change.id, change.doc);
                        if (success) {
                            docsWritten++;
                        }
                        else {
                            docWriteFailures++;
                        }
                    }
                }
                catch (error) {
                    docWriteFailures++;
                    console.error(`Failed to replicate document ${change.id}:`, error);
                }
            }
            const stats = {
                docsRead,
                docsWritten,
                docWriteFailures,
                missingChecked,
                missingFound,
                lastSeq: changes.last_seq
            };
            // Ensure all changes are committed (for protocol compliance)
            try {
                await target.ensureFullCommit();
            }
            catch (error) {
                // Log but don't fail replication if ensureFullCommit fails
                console.warn('ensureFullCommit failed (non-fatal):', error);
            }
            // Save checkpoint
            await this.saveCheckpoint(target, sourceUrl, targetUrl, sessionId, stats, startTime, new Date());
            return stats;
        }
        catch (error) {
            throw new Error(`Replication failed: ${error instanceof Error ? error.message : 'Unknown error'}`);
        }
    }
    async replicateBatch(source, target, changes, options = {}) {
        const createTarget = options.createTarget || false;
        let docsRead = 0;
        let docsWritten = 0;
        let docWriteFailures = 0;
        let missingChecked = 0;
        let missingFound = 0;
        try {
            // Ensure target database exists if requested
            if (createTarget) {
                await target.createDatabase();
            }
            // Process each change
            for (const change of changes.results) {
                docsRead++;
                try {
                    if (change.deleted) {
                        // Handle document deletion
                        const success = await target.deleteDocument(change.id, change.changes[0].rev);
                        if (success) {
                            docsWritten++;
                        }
                        else {
                            docWriteFailures++;
                        }
                    }
                    else if (change.doc) {
                        // Handle document creation/update
                        const success = await target.putDocument(change.id, change.doc);
                        if (success) {
                            docsWritten++;
                        }
                        else {
                            docWriteFailures++;
                        }
                    }
                }
                catch (error) {
                    docWriteFailures++;
                    console.error(`Failed to replicate document ${change.id}:`, error);
                }
            }
            return {
                docsRead,
                docsWritten,
                docWriteFailures,
                missingChecked,
                missingFound,
                lastSeq: changes.last_seq
            };
        }
        catch (error) {
            throw new Error(`Batch replication failed: ${error instanceof Error ? error.message : 'Unknown error'}`);
        }
    }
}
//# sourceMappingURL=replication-coordinator.js.map