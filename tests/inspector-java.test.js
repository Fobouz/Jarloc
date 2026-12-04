import test from 'node:test';
import assert from 'node:assert/strict';
import process from 'node:process';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtemp, writeFile, rm, access } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

for (const [loader, version] of [['forge', '1.20.1'], ['fabric', '1.20.1'], ['fabric', '1.21.1'], ['neoforge', '1.21.1']]) test(`production Java inspector ${loader} ${version} is opt-in, bounded, detached and thread-safe`, async t => {
    let jdk;
    for (const home of [process.env.JARLOC_TEST_JAVA_HOME, process.env.JAVA_HOME_21_X64, process.env.JAVA_HOME, process.env.APPDATA && path.join(process.env.APPDATA, 'PrismLauncher/java/java-runtime-delta'), process.env.APPDATA && path.join(process.env.APPDATA, 'PrismLauncher/java/java-runtime-gamma')].filter(Boolean)) {
        try { await access(path.join(home, 'bin', process.platform === 'win32' ? 'javac.exe' : 'javac')); jdk = home; break; } catch { /* Try another installed JDK. */ }
    }
    if (!jdk) return t.skip('JDK not found; set JARLOC_TEST_JAVA_HOME.');
    const directory = await mkdtemp(path.join(tmpdir(), 'jarloc-inspector-'));
    t.after(async () => {
        assert.equal(path.dirname(directory), path.resolve(tmpdir()));
        assert.ok(path.basename(directory).startsWith('jarloc-inspector-'));
        await rm(directory, { recursive: true, force: true });
    });
    const harness = path.join(directory, 'InspectorHarness.java');
    await writeFile(harness, `import com.fobouz.jarloc.MissingTextInspector;
        import java.util.*;
        public class InspectorHarness {
            static void check(boolean value) { if (!value) throw new AssertionError(); }
            @SuppressWarnings("unchecked")
            static List<Map<String,Object>> entries(MissingTextInspector i) { return (List<Map<String,Object>>)i.snapshot().get("entries"); }
            public static void main(String[] args) throws Exception {
                if(args.length > 1) check(new java.io.File(MissingTextInspector.class.getProtectionDomain().getCodeSource().getLocation().toURI()).getCanonicalFile().equals(new java.io.File(args[1]).getCanonicalFile()));
                MissingTextInspector i = new MissingTextInspector(${loader === 'fabric' ? `"${version}"` : ''});
                check(i.snapshot().get("loader").equals("${loader}"));
                check(i.snapshot().get("minecraft").equals("${version}"));
                switch (args[0]) {
                    case "opt-in":
                        i.questText("Hello", "es_es"); check(i.size() == 0 && !i.isEnabled());
                        i.start("es_es"); i.questText("Hello %s", "es_es"); i.questText("Hello %s", "es_es");
                        i.missingKey("mod.key", "Translated", "es_es"); check(i.size() == 1);
                        i.missingKey("mod.key", "mod.key", "es_es"); check(i.size() == 2);
                        check(entries(i).get(0).get("hits").equals(2));
                        i.stop(); i.questText("Other", "es_es"); check(i.size() == 2);
                        break;
                    case "limits":
                        i.start("es_es");
                        i.questText(null, "es_es"); i.questText(" ", "es_es"); check(i.size() == 0);
                        i.questText("x".repeat(4096), "es_es"); check(i.size() == 1);
                        i.questText("x".repeat(4097), "es_es"); check(i.size() == 1);
                        for (int n=0;n<1000;n++) i.questText("Text " + n, "es_es");
                        check(i.size() == 500 && i.snapshot().get("truncated").equals(true));
                        break;
                    case "budget":
                        i.start("es_es"); for(int n=0;n<20001;n++) i.questText("Repeated", "es_es");
                        check(!i.isEnabled() && i.size() == 1 && entries(i).get(0).get("hits").equals(20000));
                        check(i.snapshot().get("truncated").equals(true));
                        break;
                    case "language-and-clear":
                        i.start("es_es"); i.questText("First", "es_es"); i.questText("Other", "en_us");
                        check(!i.isEnabled() && i.size() == 1);
                        i.questText("Later", "es_es"); check(i.size() == 1);
                        i.start("pt_pt"); check(i.size() == 0 && i.snapshot().get("locale").equals("pt_pt"));
                        i.checkLanguage("es_es"); check(!i.isEnabled());
                        i.clear(); check(!i.isEnabled() && i.size() == 0);
                        try { i.start("../../bad"); throw new AssertionError(); } catch (IllegalArgumentException expected) {}
                        break;
                    case "snapshot":
                        i.start("es_es"); i.questText("Hello", "es_es");
                        List<Map<String,Object>> copy = entries(i); copy.get(0).put("hits", -1); copy.clear();
                        check(i.size() == 1 && entries(i).get(0).get("hits").equals(1));
                        check(i.snapshot().keySet().equals(new HashSet<>(Arrays.asList("schema","minecraft","loader","locale","entries","truncated"))));
                        break;
                    case "threads":
                        i.start("es_es"); List<Thread> threads = new ArrayList<>();
                        for(int n=0;n<8;n++) { Thread thread = new Thread(() -> { for(int k=0;k<1000;k++) i.questText("Shared", "es_es"); }); threads.add(thread); thread.start(); }
                        for(Thread thread:threads) thread.join();
                        check(i.size() == 1 && entries(i).get(0).get("hits").equals(8000));
                        break;
                    case "missing-key-flood":
                        i.start("es_es");
                        for(int n=0;n<30000;n++) i.missingKey("item.optional." + n, "item.optional." + n, "es_es");
                        check(i.isEnabled() && i.size() == 100 && i.snapshot().get("truncated").equals(true));
                        i.questText("Real quest after inventory flood", "es_es");
                        check(i.isEnabled() && i.size() == 101);
                        check(entries(i).get(100).get("source").equals("Real quest after inventory flood"));
                        i.start("es_es");
                        i.missingKey("control.key", "control.key", "es_es");
                        check(i.size() == 1 && i.snapshot().get("truncated").equals(false));
                        break;
                    default: throw new AssertionError();
                }
            }
        }`);
    const java = name => path.join(jdk, 'bin', process.platform === 'win32' ? `${name}.exe` : name);
    const source = fileURLToPath(new URL(`../jarloc-client-mod/${loader}/src/main/java/com/fobouz/jarloc/MissingTextInspector.java`, import.meta.url));
    const compile = spawnSync(java('javac'), ['-encoding', 'UTF-8', '--release', '17', '-d', directory, source, harness], { encoding: 'utf8', timeout: 60000 });
    assert.equal(compile.status, 0, compile.stderr);
    for (const scenario of ['opt-in', 'limits', 'budget', 'language-and-clear', 'snapshot', 'threads', 'missing-key-flood']) await t.test(scenario, () => {
        const run = spawnSync(java('java'), ['-cp', directory, 'InspectorHarness', scenario], { encoding: 'utf8', timeout: 15000 });
        assert.equal(run.status, 0, run.stderr);
    });
    await t.test('packaged client survives missing-key flood', t => {
        const runtime = spawnSync(java('java'), ['-version'], { encoding: 'utf8', timeout: 15000 });
        assert.equal(runtime.status, 0, runtime.stderr);
        const major = Number((runtime.stderr + runtime.stdout).match(/version "(\d+)/)?.[1]);
        assert.ok(major >= 17, 'Cannot determine a supported Java runtime version');
        if (version === '1.21.1' && major < 21) return t.skip('Packaged Minecraft 1.21.1 client requires Java 21; set JARLOC_TEST_JAVA_HOME.');
        const name = loader === 'forge' ? 'Jarloc-forge-1.0.0.jar' : `Jarloc-${loader}-${version}-1.0.0.jar`;
        const jar = fileURLToPath(new URL(`../public/jarloc/${name}`, import.meta.url));
        // JAR first: execute the shipped collector, not the source compiled above.
        const run = spawnSync(java('java'), ['-cp', `${jar}${path.delimiter}${directory}`, 'InspectorHarness', 'missing-key-flood', jar], { encoding: 'utf8', timeout: 15000 });
        assert.equal(run.status, 0, run.stderr);
    });
});
