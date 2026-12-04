import { getASMLibrary } from './asmLoader.js';

export const extractStringsWithASM = async (fileBuffer, fileName, log) => {
    try {
        if (!window.cheerpjInit) throw new Error("CheerpJ no está inicializado");

        const lib = await getASMLibrary(log);

        // 1. Create ClassReader (Read-All Strategy)
        if (log) log(`[ASM] Instanciando ClassReader para ${fileName}...`, 'info');

        const addFile = window.cheerpOSAddStringFile || window.cheerpjAddStringFile;
        const vfsPath = `/str/temp_${Date.now()}_${Math.floor(Math.random() * 1000)}.class`;
        addFile(vfsPath, fileBuffer);

        const FilesClass = await lib.java.nio.file.Files;
        const FileClass = await lib.java.io.File;

        const fileObj = await new FileClass(vfsPath);
        const pathObj = await fileObj.toPath();
        const fileBytes = await FilesClass.readAllBytes(pathObj);

        const ClassReaderClass = await lib.org.objectweb.asm.ClassReader;
        const ClassReader = await new ClassReaderClass(fileBytes);

        const className = await ClassReader.getClassName();
        if (log) log(`[ASM] ClassReader.getClassName(): ${className}`, 'info');

        // 2. Use TraceClassVisitor to dump content to text
        // This bypasses the buggy ClassNode object recycling issue
        if (log) log(`[ASM] Usando TraceClassVisitor para extracción de texto...`, 'info');

        const CharArrayWriterClass = await lib.java.io.CharArrayWriter;
        const PrintWriterClass = await lib.java.io.PrintWriter;
        const TraceClassVisitorClass = await lib.org.objectweb.asm.util.TraceClassVisitor;

        const charWriter = await new CharArrayWriterClass();
        const printWriter = await new PrintWriterClass(charWriter);

        // TraceClassVisitor(ClassVisitor cv, PrintWriter pw) -> cv can be null
        const traceVisitor = await new TraceClassVisitorClass(null, printWriter);

        // 3. Accept
        await ClassReader.accept(traceVisitor, 0);

        // 4. Get Text Output
        const traceOutput = await charWriter.toString();

        // 5. Parse Text for Strings
        // TraceClassVisitor output format:
        // LDC "string value"
        // fieldName = "string value"

        if (log) log(`[ASM] Analizando salida de texto (${traceOutput.length} caracteres)...`, 'info');

        const foundStrings = Object.create(null);

        // Regex for LDC "..."
        // Matches: LDC "some string"
        const ldcRegex = /LDC\s+"([^"]+)"/g;
        let match;
        while ((match = ldcRegex.exec(traceOutput)) !== null) {
            foundStrings[match[1]] = true;
        }

        // Regex for Fields (simplified)
        // Matches: = "some string"
        // This might catch some false positives but is generally safe for translation candidates
        const fieldRegex = /=\s+"([^"]+)"/g;
        while ((match = fieldRegex.exec(traceOutput)) !== null) {
            foundStrings[match[1]] = true;
        }

        // Regex for Annotations (values)
        // Annotations often look like: @Lcom/example/Annotation;(value="string")

        const stringList = Object.keys(foundStrings);
        if (log) log(`[ASM] Extracción completada. ${stringList.length} cadenas encontradas.`, 'success');

        return stringList;

    } catch (e) {
        console.error("ASM Error:", e);
        const errorMessage = e?.message || (typeof e === 'string' ? e : JSON.stringify(e));
        if (log) log(`Error ASM en ${fileName}: ${errorMessage}`, 'error');
        throw e;
    }
};

export const injectStringsWithASM = async (fileBuffer, translations, fileName, log) => {
    // An unsupported or failed replacement must abort export, never return the
    // unchanged class as though translation succeeded.

    try {
        if (!window.cheerpjInit) throw new Error("CheerpJ no está inicializado");
        const lib = await getASMLibrary(log);

        // Read-All Strategy
        const addFile = window.cheerpOSAddStringFile || window.cheerpjAddStringFile;
        const vfsPath = `/str/temp_inject_${Date.now()}_${Math.floor(Math.random() * 1000)}.class`;
        addFile(vfsPath, fileBuffer);

        const FilesClass = await lib.java.nio.file.Files;
        const FileClass = await lib.java.io.File;
        const fileObj = await new FileClass(vfsPath);
        const pathObj = await fileObj.toPath();
        const fileBytes = await FilesClass.readAllBytes(pathObj);

        const ClassReaderClass = await lib.org.objectweb.asm.ClassReader;
        const ClassReader = await new ClassReaderClass(fileBytes);

        const ClassNodeClass = await lib.org.objectweb.asm.tree.ClassNode;
        const ClassNode = await new ClassNodeClass();

        // Manual Clear Attempt (Best Effort)
        const nameBefore = await ClassNode.name;
        if (nameBefore !== null) {
            ClassNode.name = null;
            const methods = await ClassNode.methods;
            if (methods) await methods.clear();
            const fields = await ClassNode.fields;
            if (fields) await fields.clear();
        }

        await ClassReader.accept(ClassNode, 0);

        // ... Injection Logic (Same as before) ...
        let modified = false;
        const matched = new Set();

        // Fields
        try {
            const fields = await ClassNode.fields;
            if (fields) {
                const iterator = await fields.iterator();
                while (await iterator.hasNext()) {
                    const field = await iterator.next();
                    const val = await field.value;
                    if (typeof val === 'string' && Object.hasOwn(translations, val)) {
                        field.value = translations[val];
                        matched.add(val);
                        modified = true;
                    }
                }
            }
        } catch (e) { throw new Error("ASM: no se pudieron recorrer los campos", { cause: e }); }

        // Methods
        const methods = await ClassNode.methods;
        const methodIterator = await methods.iterator();
        while (await methodIterator.hasNext()) {
            const method = await methodIterator.next();
            const instructions = await method.instructions;
            const insnSize = await instructions.size();
            for (let j = 0; j < insnSize; j++) {
                const insn = await instructions.get(j);
                const opcode = await insn.getOpcode();
                if (opcode === 18 || opcode === 19) {
                    const cst = await insn.cst;
                    if (typeof cst === 'string' && Object.hasOwn(translations, cst)) {
                        insn.cst = translations[cst];
                        matched.add(cst);
                        modified = true;
                    }
                }
            }
        }

        for (const [key, value] of Object.entries(translations)) { if (key !== value && !matched.has(key)) throw new Error('ASM: traduccion no aplicada: ' + key); }
        if (!modified) return fileBuffer;

        const ClassWriterClass = await lib.org.objectweb.asm.ClassWriter;
        const ClassWriter = await new ClassWriterClass(0);
        await ClassNode.accept(ClassWriter);
        const newBytes = await ClassWriter.toByteArray();
        return new Uint8Array(newBytes);

    } catch (e) {
        const failure = e instanceof Error ? e : new Error(`ASM: no se pudo inyectar ${fileName}.`, { cause: e });
        console.error('ASM Injection Error:', failure);
        if (log) log(`Error Inyección ASM en ${fileName}: ${failure.message}`, 'error');
        throw failure;
    }
};
