export class ServerController {
    constructor(databaseManager, serverUuid) {
        this.databaseManager = databaseManager;
        this.serverUuid = serverUuid;
    }
    apply(app) {
        // Server info
        app.get('/', this.getServerInfo.bind(this));
        // Non-CouchDB utility endpoints (must come before parameterized routes)
        app.post('/_reset', this.resetServer.bind(this));
    }
    getServerInfo(req, res) {
        const info = {
            couchdb: 'Welcome',
            version: '3.2.2',
            git_sha: 'c298091a4',
            uuid: this.serverUuid,
            features: ['access-ready', 'partitioned', 'pluggable-storage-engines', 'reshard', 'scheduler'],
            vendor: {
                name: 'The Apache Software Foundation'
            }
        };
        res.json(info);
    }
    resetServer(req, res) {
        this.databaseManager.clearAllDatabases();
        res.json({
            ok: true,
            message: 'Server reset successfully',
            timestamp: new Date().toISOString()
        });
    }
}
//# sourceMappingURL=server-controller.js.map