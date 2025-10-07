var __addDisposableResource = (this && this.__addDisposableResource) || function (env, value, async) {
    if (value !== null && value !== void 0) {
        if (typeof value !== "object" && typeof value !== "function") throw new TypeError("Object expected.");
        var dispose, inner;
        if (async) {
            if (!Symbol.asyncDispose) throw new TypeError("Symbol.asyncDispose is not defined.");
            dispose = value[Symbol.asyncDispose];
        }
        if (dispose === void 0) {
            if (!Symbol.dispose) throw new TypeError("Symbol.dispose is not defined.");
            dispose = value[Symbol.dispose];
            if (async) inner = dispose;
        }
        if (typeof dispose !== "function") throw new TypeError("Object not disposable.");
        if (inner) dispose = function() { try { inner.call(this); } catch (e) { return Promise.reject(e); } };
        env.stack.push({ value: value, dispose: dispose, async: async });
    }
    else if (async) {
        env.stack.push({ async: true });
    }
    return value;
};
var __disposeResources = (this && this.__disposeResources) || (function (SuppressedError) {
    return function (env) {
        function fail(e) {
            env.error = env.hasError ? new SuppressedError(e, env.error, "An error was suppressed during disposal.") : e;
            env.hasError = true;
        }
        var r, s = 0;
        function next() {
            while (r = env.stack.pop()) {
                try {
                    if (!r.async && s === 1) return s = 0, env.stack.push(r), Promise.resolve().then(next);
                    if (r.dispose) {
                        var result = r.dispose.call(r.value);
                        if (r.async) return s |= 2, Promise.resolve(result).then(next, function(e) { fail(e); return next(); });
                    }
                    else s |= 1;
                }
                catch (e) {
                    fail(e);
                }
            }
            if (s === 1) return env.hasError ? Promise.reject(env.error) : Promise.resolve();
            if (env.hasError) throw env.error;
        }
        return next();
    };
})(typeof SuppressedError === "function" ? SuppressedError : function (error, suppressed, message) {
    var e = new Error(message);
    return e.name = "SuppressedError", e.error = error, e.suppressed = suppressed, e;
});
import { CouchDBServer } from '../server.js';
import { CouchDBClient } from '../client.js';
describe('CouchDB Server - Core Operations', () => {
    test('should return server info', async () => {
        const env_1 = { stack: [], error: void 0, hasError: false };
        try {
            const server = __addDisposableResource(env_1, await CouchDBServer.start(0), true);
            const port = server.getPort();
            const client = new CouchDBClient(`http://localhost:${port}`);
            const info = await client.getServerInfo();
            expect(info.couchdb).toBe('Welcome');
            expect(info.version).toBeDefined();
            expect(info.uuid).toBeDefined();
        }
        catch (e_1) {
            env_1.error = e_1;
            env_1.hasError = true;
        }
        finally {
            const result_1 = __disposeResources(env_1);
            if (result_1)
                await result_1;
        }
    });
    test('should list all databases', async () => {
        const env_2 = { stack: [], error: void 0, hasError: false };
        try {
            const server = __addDisposableResource(env_2, await CouchDBServer.start(0), true);
            const port = server.getPort();
            const client = new CouchDBClient(`http://localhost:${port}`);
            const dbs = await client.getAllDatabases();
            expect(Array.isArray(dbs)).toBe(true);
        }
        catch (e_2) {
            env_2.error = e_2;
            env_2.hasError = true;
        }
        finally {
            const result_2 = __disposeResources(env_2);
            if (result_2)
                await result_2;
        }
    });
    test('should create a database', async () => {
        const env_3 = { stack: [], error: void 0, hasError: false };
        try {
            const server = __addDisposableResource(env_3, await CouchDBServer.start(0), true);
            const port = server.getPort();
            const client = new CouchDBClient(`http://localhost:${port}`);
            const result = await client.createDatabase('testdb');
            expect(result.ok).toBe(true);
            const dbs = await client.getAllDatabases();
            expect(dbs).toContain('testdb');
        }
        catch (e_3) {
            env_3.error = e_3;
            env_3.hasError = true;
        }
        finally {
            const result_3 = __disposeResources(env_3);
            if (result_3)
                await result_3;
        }
    });
    test('should get database info', async () => {
        const env_4 = { stack: [], error: void 0, hasError: false };
        try {
            const server = __addDisposableResource(env_4, await CouchDBServer.start(0), true);
            const port = server.getPort();
            const client = new CouchDBClient(`http://localhost:${port}`);
            await client.createDatabase('testdb');
            const info = await client.getDatabaseInfo('testdb');
            expect(info.db_name).toBe('testdb');
            expect(info.doc_count).toBe(0);
        }
        catch (e_4) {
            env_4.error = e_4;
            env_4.hasError = true;
        }
        finally {
            const result_4 = __disposeResources(env_4);
            if (result_4)
                await result_4;
        }
    });
    test('should delete a database', async () => {
        const env_5 = { stack: [], error: void 0, hasError: false };
        try {
            const server = __addDisposableResource(env_5, await CouchDBServer.start(0), true);
            const port = server.getPort();
            const client = new CouchDBClient(`http://localhost:${port}`);
            await client.createDatabase('testdb');
            const result = await client.deleteDatabase('testdb');
            expect(result.ok).toBe(true);
            const dbs = await client.getAllDatabases();
            expect(dbs).not.toContain('testdb');
        }
        catch (e_5) {
            env_5.error = e_5;
            env_5.hasError = true;
        }
        finally {
            const result_5 = __disposeResources(env_5);
            if (result_5)
                await result_5;
        }
    });
    test('should return 404 for non-existent database', async () => {
        const env_6 = { stack: [], error: void 0, hasError: false };
        try {
            const server = __addDisposableResource(env_6, await CouchDBServer.start(0), true);
            const port = server.getPort();
            const client = new CouchDBClient(`http://localhost:${port}`);
            try {
                await client.getDatabaseInfo('nonexistent');
                fail('Should have thrown an error');
            }
            catch (error) {
                expect(error.message).toContain('404');
            }
        }
        catch (e_6) {
            env_6.error = e_6;
            env_6.hasError = true;
        }
        finally {
            const result_6 = __disposeResources(env_6);
            if (result_6)
                await result_6;
        }
    });
    test('should create a document', async () => {
        const env_7 = { stack: [], error: void 0, hasError: false };
        try {
            const server = __addDisposableResource(env_7, await CouchDBServer.start(0), true);
            const port = server.getPort();
            const client = new CouchDBClient(`http://localhost:${port}`);
            await client.createDatabase('testdb');
            const doc = { name: 'Test Document', value: 42 };
            const result = await client.createDocument('testdb', doc);
            expect(result.ok).toBe(true);
            expect(result.id).toBeDefined();
            expect(result.rev).toBeDefined();
        }
        catch (e_7) {
            env_7.error = e_7;
            env_7.hasError = true;
        }
        finally {
            const result_7 = __disposeResources(env_7);
            if (result_7)
                await result_7;
        }
    });
    test('should get a document', async () => {
        const env_8 = { stack: [], error: void 0, hasError: false };
        try {
            const server = __addDisposableResource(env_8, await CouchDBServer.start(0), true);
            const port = server.getPort();
            const client = new CouchDBClient(`http://localhost:${port}`);
            await client.createDatabase('testdb');
            const doc = { name: 'Test Document', value: 42 };
            const createResult = await client.createDocument('testdb', doc);
            const retrieved = await client.getDocument('testdb', createResult.id);
            expect(retrieved.name).toBe('Test Document');
            expect(retrieved.value).toBe(42);
        }
        catch (e_8) {
            env_8.error = e_8;
            env_8.hasError = true;
        }
        finally {
            const result_8 = __disposeResources(env_8);
            if (result_8)
                await result_8;
        }
    });
    test('should update a document', async () => {
        const env_9 = { stack: [], error: void 0, hasError: false };
        try {
            const server = __addDisposableResource(env_9, await CouchDBServer.start(0), true);
            const port = server.getPort();
            const client = new CouchDBClient(`http://localhost:${port}`);
            await client.createDatabase('testdb');
            const doc = { name: 'Original', value: 10 };
            const createResult = await client.createDocument('testdb', doc);
            const updatedDoc = { name: 'Updated', value: 20 };
            const updateResult = await client.updateDocument('testdb', createResult.id, updatedDoc, createResult.rev);
            expect(updateResult.ok).toBe(true);
            const retrieved = await client.getDocument('testdb', createResult.id);
            expect(retrieved.name).toBe('Updated');
            expect(retrieved.value).toBe(20);
        }
        catch (e_9) {
            env_9.error = e_9;
            env_9.hasError = true;
        }
        finally {
            const result_9 = __disposeResources(env_9);
            if (result_9)
                await result_9;
        }
    });
    test('should delete a document', async () => {
        const env_10 = { stack: [], error: void 0, hasError: false };
        try {
            const server = __addDisposableResource(env_10, await CouchDBServer.start(0), true);
            const port = server.getPort();
            const client = new CouchDBClient(`http://localhost:${port}`);
            await client.createDatabase('testdb');
            const doc = { name: 'To Delete' };
            const createResult = await client.createDocument('testdb', doc);
            const deleteResult = await client.deleteDocument('testdb', createResult.id, createResult.rev);
            expect(deleteResult.ok).toBe(true);
            try {
                await client.getDocument('testdb', createResult.id);
                fail('Should have thrown an error');
            }
            catch (error) {
                expect(error.message).toContain('404');
            }
        }
        catch (e_10) {
            env_10.error = e_10;
            env_10.hasError = true;
        }
        finally {
            const result_10 = __disposeResources(env_10);
            if (result_10)
                await result_10;
        }
    });
});
//# sourceMappingURL=server-core.test.js.map