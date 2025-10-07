import { Request, Response, Application } from 'express';
import { DatabaseManager } from '../database-manager.js';
import { ReplicationEngine } from '../replication-engine.js';

export class SchedulerController {
  constructor(
    private databaseManager: DatabaseManager,
    private replicationEngine: ReplicationEngine
  ) {}

  apply(app: Application): void {
    // Scheduler endpoints
    app.get('/_scheduler/jobs', this.getSchedulerJobs.bind(this));
    app.get('/_scheduler/docs', this.getSchedulerDocs.bind(this));
  }

  getSchedulerJobs(req: Request, res: Response): void {
    // Return information about scheduled replication jobs
    const tasks = this.replicationEngine.getTasks();
    const replicatorDb = this.databaseManager.getDatabase('_replicator');
    
    const jobs = tasks.map(task => {
      // Try to find the corresponding replicator document
      let docId = task.id;
      if (replicatorDb) {
        const docs = replicatorDb.getAllDocuments();
        const matchingDoc = docs.find(doc => 
          doc.source === task.source && doc.target === task.target
        );
        if (matchingDoc && matchingDoc._id) {
          docId = matchingDoc._id;
        }
      }
      
      return {
        database: '_replicator',
        doc_id: docId,
        id: task.id,
        node: 'couchjs@localhost',
        pid: process.pid,
        source: task.source,
        target: task.target,
        continuous: task.continuous,
        status: task.status,
        start_time: task.startTime.toISOString(),
        last_updated: task.lastCheckpoint?.toISOString() || task.startTime.toISOString(),
        info: {
          docs_read: task.docs_read || 0,
          docs_written: task.docs_written || 0,
          doc_write_failures: task.doc_write_failures || 0,
          missing_checked: task.missing_checked || 0,
          missing_found: task.missing_found || 0,
          checkpoint_interval: task.checkpoint_interval,
          batch_size: task.batch_size
        }
      };
    });

    res.json({
      total_rows: jobs.length,
      jobs: jobs
    });
  }

  getSchedulerDocs(req: Request, res: Response): void {
    // Return information about replication documents and their states
    const replicatorDb = this.databaseManager.getDatabase('_replicator');
    if (!replicatorDb) {
      res.status(404).json({
        error: 'not_found',
        reason: 'Database _replicator does not exist'
      });
      return;
    }

    const tasks = this.replicationEngine.getTasks();
    const docs = replicatorDb.getAllDocuments();
    
    const schedulerDocs = docs.map(doc => {
      const task = tasks.find(t => t.id === doc._id || (doc._id && t.id.includes(doc._id)));
      
      return {
        database: '_replicator',
        doc_id: doc._id,
        id: doc._id,
        node: 'couchjs@localhost',
        pid: process.pid,
        source: doc.source,
        target: doc.target,
        continuous: doc.continuous || false,
        status: task ? task.status : 'not_running',
        start_time: task ? task.startTime.toISOString() : null,
        last_updated: task ? (task.lastCheckpoint?.toISOString() || task.startTime.toISOString()) : null,
        info: task ? {
          docs_read: task.docs_read || 0,
          docs_written: task.docs_written || 0,
          doc_write_failures: task.doc_write_failures || 0,
          missing_checked: task.missing_checked || 0,
          missing_found: task.missing_found || 0,
          checkpoint_interval: task.checkpoint_interval,
          batch_size: task.batch_size
        } : null,
        error: task?.error || null
      };
    });

    res.json({
      total_rows: schedulerDocs.length,
      docs: schedulerDocs
    });
  }
}
