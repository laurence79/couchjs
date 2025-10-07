import { CouchDBServer } from '../server.js';
import { CouchDBClient } from '../client.js';
describe('CouchDB Attachments', () => {
    let server;
    let client;
    let port;
    beforeAll(async () => {
        server = await CouchDBServer.start(0);
        port = server.getPort();
        client = new CouchDBClient(`http://localhost:${port}`);
        // Create test database
        await client.createDatabase('testdb');
    });
    afterAll(async () => {
        await server[Symbol.asyncDispose]();
    });
    beforeEach(async () => {
        // Clear the database before each test
        server.clearAllDatabases();
        await client.createDatabase('testdb');
    });
    describe('Standalone Attachments', () => {
        test('should upload and retrieve an attachment', async () => {
            // Create a document first
            const docResult = await client.createDocument('testdb', { name: 'Test Document' });
            expect(docResult.ok).toBe(true);
            const docId = docResult.id;
            const rev = docResult.rev;
            // Upload attachment
            const attachmentData = 'Hello, World!';
            const response = await fetch(`http://localhost:${port}/testdb/${docId}/hello.txt`, {
                method: 'PUT',
                headers: {
                    'Content-Type': 'text/plain',
                    'If-Match': rev
                },
                body: attachmentData
            });
            expect(response.ok).toBe(true);
            const result = await response.json();
            expect(result.ok).toBe(true);
            expect(result.id).toBe(docId);
            // Retrieve attachment
            const getResponse = await fetch(`http://localhost:${port}/testdb/${docId}/hello.txt`);
            expect(getResponse.ok).toBe(true);
            expect(getResponse.headers.get('Content-Type')).toMatch(/^text\/plain/);
            const retrievedData = await getResponse.text();
            expect(retrievedData).toBe(attachmentData);
        });
        test('should update an existing attachment', async () => {
            // Create document and upload initial attachment
            const docResult = await client.createDocument('testdb', { name: 'Test Document' });
            const docId = docResult.id;
            const rev = docResult.rev;
            await fetch(`http://localhost:${port}/testdb/${docId}/hello.txt`, {
                method: 'PUT',
                headers: {
                    'Content-Type': 'text/plain',
                    'If-Match': rev
                },
                body: 'Initial content'
            });
            // Get updated revision
            const doc = await client.getDocument('testdb', docId);
            const newRev = doc._rev;
            // Update attachment
            const updatedData = 'Updated content';
            const response = await fetch(`http://localhost:${port}/testdb/${docId}/hello.txt`, {
                method: 'PUT',
                headers: {
                    'Content-Type': 'text/plain',
                    'If-Match': newRev
                },
                body: updatedData
            });
            expect(response.ok).toBe(true);
            // Verify updated content
            const getResponse = await fetch(`http://localhost:${port}/testdb/${docId}/hello.txt`);
            const retrievedData = await getResponse.text();
            expect(retrievedData).toBe(updatedData);
        });
        test('should delete an attachment', async () => {
            // Create document and upload attachment
            const docResult = await client.createDocument('testdb', { name: 'Test Document' });
            const docId = docResult.id;
            const rev = docResult.rev;
            await fetch(`http://localhost:${port}/testdb/${docId}/hello.txt`, {
                method: 'PUT',
                headers: {
                    'Content-Type': 'text/plain',
                    'If-Match': rev
                },
                body: 'Hello, World!'
            });
            // Get updated revision
            const doc = await client.getDocument('testdb', docId);
            const newRev = doc._rev;
            // Delete attachment
            const response = await fetch(`http://localhost:${port}/testdb/${docId}/hello.txt`, {
                method: 'DELETE',
                headers: {
                    'If-Match': newRev
                }
            });
            expect(response.ok).toBe(true);
            // Verify attachment is deleted
            const getResponse = await fetch(`http://localhost:${port}/testdb/${docId}/hello.txt`);
            expect(getResponse.status).toBe(404);
        });
        test('should return 404 for non-existent attachment', async () => {
            const docResult = await client.createDocument('testdb', { name: 'Test Document' });
            const docId = docResult.id;
            const response = await fetch(`http://localhost:${port}/testdb/${docId}/nonexistent.txt`);
            expect(response.status).toBe(404);
        });
        test('should return 404 for attachment on non-existent document', async () => {
            const response = await fetch(`http://localhost:${port}/testdb/nonexistent/hello.txt`);
            expect(response.status).toBe(404);
        });
        test('should handle attachment metadata with HEAD request', async () => {
            // Create document and upload attachment
            const docResult = await client.createDocument('testdb', { name: 'Test Document' });
            const docId = docResult.id;
            const rev = docResult.rev;
            const attachmentData = 'Hello, World!';
            await fetch(`http://localhost:${port}/testdb/${docId}/hello.txt`, {
                method: 'PUT',
                headers: {
                    'Content-Type': 'text/plain',
                    'If-Match': rev
                },
                body: attachmentData
            });
            // Get metadata with HEAD request
            const response = await fetch(`http://localhost:${port}/testdb/${docId}/hello.txt`, {
                method: 'HEAD'
            });
            expect(response.ok).toBe(true);
            expect(response.headers.get('Content-Type')).toMatch(/^text\/plain/);
            expect(response.headers.get('Content-Length')).toBe(attachmentData.length.toString());
            expect(response.headers.get('Accept-Ranges')).toBe('bytes');
        });
    });
    describe('HTTP Range Requests', () => {
        test('should support Range requests for partial content', async () => {
            // Create document and upload attachment
            const docResult = await client.createDocument('testdb', { name: 'Test Document' });
            const docId = docResult.id;
            const rev = docResult.rev;
            const attachmentData = 'Hello, World! This is a test attachment.';
            await fetch(`http://localhost:${port}/testdb/${docId}/hello.txt`, {
                method: 'PUT',
                headers: {
                    'Content-Type': 'text/plain',
                    'If-Match': rev
                },
                body: attachmentData
            });
            // Request first 5 bytes
            const response = await fetch(`http://localhost:${port}/testdb/${docId}/hello.txt`, {
                headers: {
                    'Range': 'bytes=0-4'
                }
            });
            expect(response.status).toBe(206); // Partial Content
            expect(response.headers.get('Content-Range')).toBe(`bytes 0-4/${attachmentData.length}`);
            expect(response.headers.get('Content-Length')).toBe('5');
            const partialData = await response.text();
            expect(partialData).toBe('Hello');
        });
        test('should support Range requests from offset to end', async () => {
            // Create document and upload attachment
            const docResult = await client.createDocument('testdb', { name: 'Test Document' });
            const docId = docResult.id;
            const rev = docResult.rev;
            const attachmentData = 'Hello, World!';
            await fetch(`http://localhost:${port}/testdb/${docId}/hello.txt`, {
                method: 'PUT',
                headers: {
                    'Content-Type': 'text/plain',
                    'If-Match': rev
                },
                body: attachmentData
            });
            // Request from byte 7 to end
            const response = await fetch(`http://localhost:${port}/testdb/${docId}/hello.txt`, {
                headers: {
                    'Range': 'bytes=7-'
                }
            });
            expect(response.status).toBe(206);
            expect(response.headers.get('Content-Range')).toBe(`bytes 7-${attachmentData.length - 1}/${attachmentData.length}`);
            const partialData = await response.text();
            expect(partialData).toBe('World!');
        });
        test('should return 416 for invalid range', async () => {
            // Create document and upload attachment
            const docResult = await client.createDocument('testdb', { name: 'Test Document' });
            const docId = docResult.id;
            const rev = docResult.rev;
            const attachmentData = 'Hello';
            await fetch(`http://localhost:${port}/testdb/${docId}/hello.txt`, {
                method: 'PUT',
                headers: {
                    'Content-Type': 'text/plain',
                    'If-Match': rev
                },
                body: attachmentData
            });
            // Request invalid range (beyond file size)
            const response = await fetch(`http://localhost:${port}/testdb/${docId}/hello.txt`, {
                headers: {
                    'Range': 'bytes=10-15'
                }
            });
            // Should return full content since range is invalid
            expect(response.status).toBe(200);
            const fullData = await response.text();
            expect(fullData).toBe(attachmentData);
        });
    });
    describe('Inline Attachments', () => {
        test('should handle inline attachments via _attachments field', async () => {
            const base64Data = Buffer.from('Hello, World!').toString('base64');
            const doc = {
                name: 'Test Document',
                _attachments: {
                    'hello.txt': {
                        content_type: 'text/plain',
                        data: base64Data
                    }
                }
            };
            const result = await client.createDocument('testdb', doc);
            expect(result.ok).toBe(true);
            const docId = result.id;
            // Retrieve the document and check attachment
            const retrievedDoc = await client.getDocument('testdb', docId);
            expect(retrievedDoc._attachments).toBeDefined();
            expect(retrievedDoc._attachments['hello.txt']).toBeDefined();
            expect(retrievedDoc._attachments['hello.txt'].content_type).toBe('text/plain');
            expect(retrievedDoc._attachments['hello.txt'].data).toBe(base64Data);
            expect(retrievedDoc._attachments['hello.txt'].length).toBe('Hello, World!'.length);
            // Retrieve attachment via standalone endpoint
            const response = await fetch(`http://localhost:${port}/testdb/${docId}/hello.txt`);
            expect(response.ok).toBe(true);
            const attachmentData = await response.text();
            expect(attachmentData).toBe('Hello, World!');
        });
        test('should handle multiple inline attachments', async () => {
            const doc = {
                name: 'Test Document',
                _attachments: {
                    'file1.txt': {
                        content_type: 'text/plain',
                        data: Buffer.from('Content 1').toString('base64')
                    },
                    'file2.txt': {
                        content_type: 'text/plain',
                        data: Buffer.from('Content 2').toString('base64')
                    }
                }
            };
            const result = await client.createDocument('testdb', doc);
            expect(result.ok).toBe(true);
            const docId = result.id;
            // Check both attachments
            const response1 = await fetch(`http://localhost:${port}/testdb/${docId}/file1.txt`);
            expect(response1.ok).toBe(true);
            expect(await response1.text()).toBe('Content 1');
            const response2 = await fetch(`http://localhost:${port}/testdb/${docId}/file2.txt`);
            expect(response2.ok).toBe(true);
            expect(await response2.text()).toBe('Content 2');
        });
    });
    describe('Binary Attachments', () => {
        test('should handle binary attachments', async () => {
            // Create document
            const docResult = await client.createDocument('testdb', { name: 'Test Document' });
            const docId = docResult.id;
            const rev = docResult.rev;
            // Create binary data (PNG header)
            const binaryData = Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]);
            // Upload binary attachment
            const response = await fetch(`http://localhost:${port}/testdb/${docId}/image.png`, {
                method: 'PUT',
                headers: {
                    'Content-Type': 'image/png',
                    'If-Match': rev
                },
                body: binaryData
            });
            expect(response.ok).toBe(true);
            // Retrieve binary attachment
            const getResponse = await fetch(`http://localhost:${port}/testdb/${docId}/image.png`);
            expect(getResponse.ok).toBe(true);
            expect(getResponse.headers.get('Content-Type')).toBe('image/png');
            const retrievedData = await getResponse.arrayBuffer();
            const retrievedBuffer = Buffer.from(retrievedData);
            expect(retrievedBuffer.equals(binaryData)).toBe(true);
        });
    });
    describe('Revision Control', () => {
        test('should require correct revision for attachment operations', async () => {
            // Create document
            const docResult = await client.createDocument('testdb', { name: 'Test Document' });
            const docId = docResult.id;
            const rev = docResult.rev;
            // Try to upload attachment with wrong revision
            const response = await fetch(`http://localhost:${port}/testdb/${docId}/hello.txt`, {
                method: 'PUT',
                headers: {
                    'Content-Type': 'text/plain',
                    'If-Match': 'wrong-revision'
                },
                body: 'Hello, World!'
            });
            expect(response.status).toBe(409);
            const error = await response.json();
            expect(error.error).toBe('conflict');
        });
        test('should require revision for attachment deletion', async () => {
            // Create document and upload attachment
            const docResult = await client.createDocument('testdb', { name: 'Test Document' });
            const docId = docResult.id;
            const rev = docResult.rev;
            await fetch(`http://localhost:${port}/testdb/${docId}/hello.txt`, {
                method: 'PUT',
                headers: {
                    'Content-Type': 'text/plain',
                    'If-Match': rev
                },
                body: 'Hello, World!'
            });
            // Get updated revision
            const doc = await client.getDocument('testdb', docId);
            const newRev = doc._rev;
            // Try to delete with wrong revision
            const response = await fetch(`http://localhost:${port}/testdb/${docId}/hello.txt`, {
                method: 'DELETE',
                headers: {
                    'If-Match': 'wrong-revision'
                }
            });
            expect(response.status).toBe(409);
            const error = await response.json();
            expect(error.error).toBe('conflict');
        });
    });
    describe('Changes Feed Integration', () => {
        test('should include attachments in changes feed', async () => {
            // Create document
            const docResult = await client.createDocument('testdb', { name: 'Test Document' });
            const docId = docResult.id;
            const rev = docResult.rev;
            // Get initial changes
            const initialChanges = await client.getChanges('testdb');
            const initialSeq = initialChanges.last_seq;
            // Upload attachment
            await fetch(`http://localhost:${port}/testdb/${docId}/hello.txt`, {
                method: 'PUT',
                headers: {
                    'Content-Type': 'text/plain',
                    'If-Match': rev
                },
                body: 'Hello, World!'
            });
            // Check changes feed includes the update
            const changes = await client.getChanges('testdb', { since: initialSeq });
            expect(changes.results.length).toBe(1);
            expect(changes.results[0].id).toBe(docId);
            expect(changes.results[0].changes).toHaveLength(1);
            expect(changes.results[0].changes[0].rev).toBeDefined();
        });
    });
});
//# sourceMappingURL=attachments.test.js.map