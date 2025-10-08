import express, { Request, Response, Application } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { CouchServerInfo } from '../types.js';
import { DatabaseManager } from '../database-manager.js';

export class ServerController {
  constructor(
    private databaseManager: DatabaseManager,
    private serverUuid: string
  ) {}

  apply(app: Application): void {
    // Server info
    app.get('/', this.getServerInfo.bind(this));
    
    // Health check endpoint
    app.get('/_up', this.healthCheck.bind(this));
    
    // UUID generation endpoint
    app.get('/_uuids', this.getUuids.bind(this));
    
    // Cluster endpoints (single-node stubs for Fauxton compatibility)
    app.get('/_membership', this.getMembership.bind(this));
    app.get('/_cluster_setup', this.getClusterSetup.bind(this));
    
    // Non-CouchDB utility endpoints (must come before parameterized routes) - use JSON parser
    app.post('/_reset', express.json(), this.resetServer.bind(this));
  }

  getServerInfo(req: Request, res: Response): void {
    const info: CouchServerInfo = {
      couchdb: 'Welcome',
      version: '3.2.2-couchjs',
      git_sha: 'c298091a4',
      uuid: this.serverUuid,
      features: ['scheduler'],
      vendor: {
        name: 'CouchJS'
      }
    };
    res.json(info);
  }

  healthCheck(req: Request, res: Response): void {
    res.status(200).json({ status: 'ok' });
  }

  getUuids(req: Request, res: Response): void {
    const MAX_UUID_COUNT = 1000;
    const countParam = parseInt(req.query.count as string);
    const count = isNaN(countParam) ? 1 : Math.min(countParam, MAX_UUID_COUNT);

    if (count < 1) {
      res.status(400).json({
        error: 'bad_request',
        reason: 'count must be a positive integer'
      });
      return;
    }

    const uuids = Array.from({ length: count }, () => uuidv4());
    res.json({ uuids });
  }

  getMembership(req: Request, res: Response): void {
    // Return single-node cluster membership
    // In a single-node setup, we have one node that is both in all_nodes and cluster_nodes
    res.json({
      all_nodes: ['nonode@nohost'],
      cluster_nodes: ['nonode@nohost']
    });
  }

  getClusterSetup(req: Request, res: Response): void {
    // Return that this is a configured single-node instance
    res.json({
      state: 'single_node_enabled'
    });
  }

  resetServer(req: Request, res: Response): void {
    this.databaseManager.clearAllDatabases();
    res.json({ 
      ok: true, 
      message: 'Server reset successfully',
      timestamp: new Date().toISOString()
    });
  }
}
