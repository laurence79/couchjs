#!/usr/bin/env node

import { CouchDBServer } from './server.js';

const DEFAULT_PORT = 5984;

async function main() {
  const port = process.env.PORT ? parseInt(process.env.PORT) : DEFAULT_PORT;
  
  console.log(`Starting CouchJS server on port ${port}...`);
  
  const server = await CouchDBServer.start(port);
  
  // Handle graceful shutdown
  process.on('SIGINT', async () => {
    console.log('\nShutting down server...');
    await server[Symbol.asyncDispose]();
    process.exit(0);
  });
  
  process.on('SIGTERM', async () => {
    console.log('\nShutting down server...');
    await server[Symbol.asyncDispose]();
    process.exit(0);
  });
  
  console.log(`CouchJS server running on http://localhost:${port}`);
  console.log('Press Ctrl+C to stop the server');
}

// Only run main if this file is executed directly
// For CommonJS compatibility, we'll use a different approach
if (typeof require !== 'undefined' && require.main === module) {
  main().catch(console.error);
}
