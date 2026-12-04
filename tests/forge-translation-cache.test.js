import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { access, copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { constants } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const executable = name => process.platform === 'win32' ? `${name}.exe` : name;

async function findJdk() {
    const candidates = [process.env.JARLOC_TEST_JAVA_HOME, process.env.JAVA_HOME];
    if (process.platform === 'win32' && process.env.APPDATA) {
        candidates.push(path.join(process.env.APPDATA, 'PrismLauncher/java/java-runtime-gamma'));
        candidates.push(path.join(process.env.APPDATA, 'PrismLauncher/java/java-runtime-delta'));
    }
    for (const home of candidates.filter(Boolean)) {
        const javac = path.join(home, 'bin', executable('javac'));
        const java = path.join(home, 'bin', executable('java'));
        try {
            await Promise.all([access(javac, constants.F_OK), access(java, constants.F_OK)]);
            return { javac, java };
        } catch { /* Try the next installed JDK. */ }
    }
    if (spawnSync('javac', ['-version'], { encoding: 'utf8' }).status === 0) {
        return { javac: 'javac', java: 'java' };
    }
    return null;
}

// Only Minecraft/Mixin infrastructure is stubbed. The private injected methods
// under test are compiled directly from the production Forge source files.
const sources = {
    'com/fobouz/jarloc/JarlocForge.java': `package com.fobouz.jarloc;
        public class JarlocForge {
            public static final java.util.Map<String,String> MAPPINGS = new java.util.HashMap<>();
            public static boolean enabled = true;
            public static final MissingTextInspector INSPECTOR = new MissingTextInspector();
            public static boolean isTranslationEnabled() { return enabled; }
        }`,
    'net/minecraft/client/resources/language/ClientLanguage.java':
        'package net.minecraft.client.resources.language; public class ClientLanguage {}',
    'net/minecraft/locale/Language.java': 'package net.minecraft.locale; public class Language {}',
    'net/minecraft/client/Minecraft.java': `package net.minecraft.client; public class Minecraft {
        public static Minecraft getInstance() { return new Minecraft(); }
        public Manager getLanguageManager() { return new Manager(); }
        public static class Manager { public String getSelected() { return "es_es"; } }
    }`,
    'org/spongepowered/asm/mixin/Mixin.java':
        'package org.spongepowered.asm.mixin; public @interface Mixin { Class<?> value(); }',
    'org/spongepowered/asm/mixin/Unique.java':
        'package org.spongepowered.asm.mixin; public @interface Unique {}',
    'org/spongepowered/asm/mixin/injection/At.java':
        'package org.spongepowered.asm.mixin.injection; public @interface At { String value(); }',
    'org/spongepowered/asm/mixin/injection/Inject.java':
        'package org.spongepowered.asm.mixin.injection; public @interface Inject { String method(); At at(); boolean cancellable(); }',
    'org/spongepowered/asm/mixin/injection/callback/CallbackInfoReturnable.java': `package org.spongepowered.asm.mixin.injection.callback;
        public class CallbackInfoReturnable<T> {
            private T value;
            public CallbackInfoReturnable(T value) { this.value = value; }
            public T getReturnValue() { return value; }
            public void setReturnValue(T value) { this.value = value; }
        }`,
    'ForgeTranslationHarness.java': `import com.fobouz.jarloc.JarlocForge;
        import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;
        import java.lang.reflect.Method;
        import java.util.Objects;
        public class ForgeTranslationHarness {
            private static Object mixin;
            private static Method method;
            private static boolean client;
            private static String lookup(String key, String resolved) throws Exception {
                CallbackInfoReturnable<String> callback = new CallbackInfoReturnable<>(resolved);
                if (client) method.invoke(mixin, key, resolved, callback);
                else method.invoke(mixin, key, callback);
                return callback.getReturnValue();
            }
            private static void expect(String expected, String actual) {
                if (!Objects.equals(expected, actual)) throw new AssertionError("Expected [" + expected + "] but got [" + actual + "]");
            }
            public static void main(String[] args) throws Exception {
                client = args[0].equals("ClientLanguage");
                Class<?> type = Class.forName("com.fobouz.jarloc.mixin.Mixin" + args[0]);
                mixin = type.getConstructor().newInstance();
                method = client
                    ? type.getDeclaredMethod("jarloc$interceptTranslation", String.class, String.class, CallbackInfoReturnable.class)
                    : type.getDeclaredMethod("jarloc$interceptLanguageTranslation", String.class, CallbackInfoReturnable.class);
                method.setAccessible(true);
                switch (args[1]) {
                    case "dynamic-hit":
                        JarlocForge.MAPPINGS.put("First fallback", "Primero");
                        JarlocForge.MAPPINGS.put("Second fallback", "Segundo");
                        expect("Primero", lookup("same.key", "First fallback"));
                        expect("Segundo", lookup("same.key", "Second fallback"));
                        expect("Unmapped fallback", lookup("same.key", "Unmapped fallback"));
                        break;
                    case "dynamic-miss":
                        expect("Unmapped fallback", lookup("same.key", "Unmapped fallback"));
                        JarlocForge.MAPPINGS.put("Mapped fallback", "Traducido");
                        expect("Traducido", lookup("same.key", "Mapped fallback"));
                        break;
                    case "resource-reload":
                        JarlocForge.MAPPINGS.put("Old resource", "Anterior");
                        JarlocForge.MAPPINGS.put("New resource", "Nuevo");
                        expect("Anterior", lookup("resource.key", "Old resource"));
                        // A resource reload creates a new ClientLanguage and may resolve
                        // the same key to different text while static mixin fields survive.
                        mixin = type.getConstructor().newInstance();
                        expect("Nuevo", lookup("resource.key", "New resource"));
                        expect("Missing resource", lookup("missing.key", "Missing resource"));
                        mixin = type.getConstructor().newInstance();
                        expect("Nuevo", lookup("missing.key", "New resource"));
                        break;
                    case "mapping-refresh":
                        JarlocForge.MAPPINGS.put("direct.key", "Antes");
                        expect("Antes", lookup("direct.key", "Original"));
                        JarlocForge.MAPPINGS.put("direct.key", "Ahora");
                        expect("Ahora", lookup("direct.key", "Original"));
                        JarlocForge.MAPPINGS.remove("direct.key");
                        expect("Original", lookup("direct.key", "Original"));
                        expect("Original", lookup("later.key", "Original"));
                        JarlocForge.MAPPINGS.put("later.key", "Agregado");
                        expect("Agregado", lookup("later.key", "Original"));
                        break;
                    case "language-switch":
                        JarlocForge.MAPPINGS.put("English", "Español");
                        JarlocForge.MAPPINGS.put("New English", "Nuevo español");
                        expect("Español", lookup("language.key", "English"));
                        JarlocForge.enabled = false;
                        expect("Other language", lookup("language.key", "Other language"));
                        JarlocForge.enabled = true;
                        expect("Nuevo español", lookup("language.key", "New English"));
                        break;
                    case "priority-and-length":
                        JarlocForge.MAPPINGS.put("priority.key", "Por clave");
                        JarlocForge.MAPPINGS.put("Literal", "Por valor");
                        expect("Por clave", lookup("priority.key", "Literal"));
                        JarlocForge.MAPPINGS.put("empty.key", "");
                        expect("Por valor", lookup("empty.key", "Literal"));
                        String boundary = "x".repeat(200);
                        String longText = "x".repeat(201);
                        JarlocForge.MAPPINGS.put(boundary, "Límite");
                        JarlocForge.MAPPINGS.put(longText, "Demasiado largo");
                        expect("Límite", lookup("boundary.value", boundary));
                        expect("Límite", lookup(boundary, "Original"));
                        expect(longText, lookup("long.value", longText));
                        expect("Original", lookup(longText, "Original"));
                        expect("Original", lookup(null, "Original"));
                        expect("Original", lookup("", "Original"));
                        expect(null, lookup("null.value", null));
                        break;
                    case "inspector":
                        JarlocForge.INSPECTOR.start("es_es");
                        expect("missing.key", lookup("missing.key", "missing.key"));
                        if (JarlocForge.INSPECTOR.size() != (client ? 1 : 0)) throw new AssertionError("Wrong capture count");
                        expect("Español nativo", lookup("native.key", "Español nativo"));
                        JarlocForge.MAPPINGS.put("mapped.key", "Traducido");
                        expect("Traducido", lookup("mapped.key", "mapped.key"));
                        JarlocForge.enabled = false;
                        expect("disabled.key", lookup("disabled.key", "disabled.key"));
                        if (JarlocForge.INSPECTOR.size() != (client ? 1 : 0)) throw new AssertionError("Captured translated or disabled text");
                        break;
                    default: throw new AssertionError("Unknown scenario");
                }
                System.out.println(args[0] + ": " + args[1] + " passed");
            }
        }`,
};

test('real Forge translation mixins resolve current text without stale hit/miss caches', async t => {
    const jdk = await findJdk();
    if (!jdk) return t.skip('A JDK is required; set JARLOC_TEST_JAVA_HOME to run the real Java regression harness.');
    const temporary = await mkdtemp(path.join(tmpdir(), 'jarloc-forge-cache-'));
    t.after(async () => {
        assert.ok(path.basename(temporary).startsWith('jarloc-forge-cache-'));
        assert.equal(path.dirname(temporary), path.resolve(tmpdir()));
        await rm(temporary, { recursive: true, force: true });
    });
    const files = [];
    for (const [relative, source] of Object.entries(sources)) {
        const filename = path.join(temporary, relative);
        await mkdir(path.dirname(filename), { recursive: true });
        await writeFile(filename, source);
        files.push(filename);
    }
    for (const filename of ['MixinClientLanguage.java', 'MixinLanguage.java']) {
        const relative = `com/fobouz/jarloc/mixin/${filename}`;
        const target = path.join(temporary, relative);
        await mkdir(path.dirname(target), { recursive: true });
        await copyFile(path.join(root, 'jarloc-client-mod/forge/src/main/java', relative), target);
        files.push(target);
    }
    const inspector = path.join(temporary, 'com/fobouz/jarloc/MissingTextInspector.java');
    await copyFile(path.join(root, 'jarloc-client-mod/forge/src/main/java/com/fobouz/jarloc/MissingTextInspector.java'), inspector);
    files.push(inspector);
    const compile = spawnSync(jdk.javac, ['-encoding', 'UTF-8', '--release', '17', '-d', temporary, ...files], { encoding: 'utf8', timeout: 60_000 });
    assert.equal(compile.status, 0, compile.stderr || compile.error?.message);
    for (const mixin of ['ClientLanguage', 'Language']) {
        for (const scenario of ['dynamic-hit', 'dynamic-miss', 'resource-reload', 'mapping-refresh', 'language-switch', 'priority-and-length', 'inspector']) {
            await t.test(`${mixin}: ${scenario}`, () => {
                const run = spawnSync(jdk.java, ['-cp', temporary, 'ForgeTranslationHarness', mixin, scenario], { encoding: 'utf8', timeout: 15_000 });
                assert.equal(run.status, 0, run.stderr || run.error?.message);
            });
        }
    }
});
