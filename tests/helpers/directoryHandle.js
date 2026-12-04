// File System Access adapter for exercising the installer against real test files.
import fs from 'node:fs/promises';
import path from 'node:path';

export function directoryHandle(folder, faults = {}) {
    const child = name => {
        if (!name || name === '.' || name === '..' || /[\\/]/.test(name)) throw new Error('Unsafe test path');
        return path.join(folder, name);
    };
    const missing = () => new DOMException('Missing entry', 'NotFoundError');
    return {
        kind: 'directory', name: path.basename(folder),
        async getDirectoryHandle(name, { create = false } = {}) {
            const target = child(name);
            if (create) await fs.mkdir(target, { recursive: true });
            try { if (!(await fs.stat(target)).isDirectory()) throw new DOMException('Not a directory', 'TypeMismatchError'); }
            catch (error) { if (error.code === 'ENOENT') throw missing(); throw error; }
            return directoryHandle(target, faults);
        },
        async getFileHandle(name, { create = false } = {}) {
            const target = child(name);
            try { await fs.access(target); }
            catch (error) { if (error.code !== 'ENOENT') throw error; if (!create) throw missing(); await fs.writeFile(target, ''); }
            return {
                kind: 'file', name,
                async getFile() { return new Blob([await fs.readFile(target)]); },
                async createWritable() {
                    let value;
                    return {
                        async write(data) { await faults.write?.(target, data); value = data; },
                        async close() { await fs.writeFile(target, value); },
                        async abort() {}
                    };
                }
            };
        },
        async *entries() {
            for (const entry of await fs.readdir(folder, { withFileTypes: true })) yield [entry.name, entry.isDirectory() ? directoryHandle(child(entry.name), faults) : await this.getFileHandle(entry.name)];
        },
        async removeEntry(name) { try { await fs.unlink(child(name)); } catch (error) { if (error.code === 'ENOENT') throw missing(); throw error; } }
    };
}
