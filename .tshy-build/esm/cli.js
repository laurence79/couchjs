#!/usr/bin/env node
import { CouchDBServer } from './server.js';
const DEFAULT_PORT = 5984;
async function main() {
    const port = process.env.PORT ? parseInt(process.env.PORT) : DEFAULT_PORT;
    console.log(`Starting CouchJS server on port ${port}...`);
    const server = new CouchDBServer(port);
    // Handle graceful shutdown
    process.on('SIGINT', async () => {
        console.log('\nShutting down server...');
        await server.stop();
        process.exit(0);
    });
    process.on('SIGTERM', async () => {
        console.log('\nShutting down server...');
        await server.stop();
        process.exit(0);
    });
    try {
        await server.start();
        console.log(`CouchJS server running on http://localhost:${port}`);
        console.log('Press Ctrl+C to stop the server');
    }
    catch (error) {
        console.error('Failed to start server:', error);
        process.exit(1);
    }
}
// Only run main if this file is executed directly
// For CommonJS compatibility, we'll use a different approach
if (typeof require !== 'undefined' && require.main === module) {
    main().catch(console.error);
}
//# sourceMappingURL=cli.js.map