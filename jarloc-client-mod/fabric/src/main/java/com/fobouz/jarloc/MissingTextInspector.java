package com.fobouz.jarloc;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** Bounded, opt-in session capture. No disk, network or game-state access. */
public final class MissingTextInspector {
    public static final int MAX_ENTRIES = 500;
    public static final int MAX_TEXT_LENGTH = 4096;
    public static final int MAX_OBSERVATIONS = 20000;
    // Optional item-description lookups can flood the inspector before FTB opens.
    public static final int MAX_MISSING_KEYS = 100;
    public static final int MAX_MISSING_KEY_OBSERVATIONS = 2000;
    private final String minecraftVersion;
    public MissingTextInspector(String minecraftVersion) {
        if (!"1.20.1".equals(minecraftVersion) && !"1.21.1".equals(minecraftVersion)) throw new IllegalArgumentException("Unsupported Minecraft version");
        this.minecraftVersion = minecraftVersion;
    }
    private volatile boolean enabled;
    private volatile boolean missingKeyCaptureStopped;
    private int missingKeyObservations;
    private int missingKeys;
    private String locale = "es_es";
    private int observations;
    private boolean truncated;
    private final Map<String, Entry> entries = new LinkedHashMap<>();

    private static final class Entry {
        final String kind;
        final String key;
        final String source;
        int hits = 1;
        Entry(String kind, String key, String source) { this.kind = kind; this.key = key; this.source = source; }
        Map<String, Object> copy() {
            Map<String, Object> result = new LinkedHashMap<>();
            result.put("kind", kind);
            if (key != null) result.put("key", key);
            result.put("source", source);
            result.put("hits", hits);
            return result;
        }
    }

    public boolean isEnabled() { return enabled; }

    /** Starting a session always discards the previous session explicitly. */
    public synchronized void start(String language) {
        if (language == null || !language.matches("[a-z]{2,3}_[a-z0-9]{2,}")) throw new IllegalArgumentException("Idioma no compatible");
        clear();
        locale = language;
        enabled = true;
    }

    public synchronized void stop() { enabled = false; }

    public synchronized void checkLanguage(String language) {
        if (enabled && !locale.equals(language)) enabled = false;
    }

    public synchronized void clear() {
        enabled = false;
        entries.clear();
        observations = 0;
        missingKeyObservations = 0;
        missingKeys = 0;
        missingKeyCaptureStopped = false;
        truncated = false;
    }

    public void questText(String source, String language) {
        if (enabled) capture("quest-text", null, source, language);
    }

    public void missingKey(String key, String resolved, String language) {
        if (enabled && !missingKeyCaptureStopped && key != null && key.equals(resolved)) capture("missing-key", key, key, language);
    }

    private synchronized void capture(String kind, String key, String source, String language) {
        if (!enabled) return;
        if (!locale.equals(language)) { enabled = false; return; }
        if ("missing-key".equals(kind)) {
            if (missingKeyCaptureStopped) return;
            if (++missingKeyObservations > MAX_MISSING_KEY_OBSERVATIONS) {
                missingKeyCaptureStopped = true; truncated = true; return;
            }
        }
        if (++observations > MAX_OBSERVATIONS) { truncated = true; enabled = false; return; }
        if (source == null || source.isBlank()) return;
        if (source.length() > MAX_TEXT_LENGTH) { truncated = true; return; }
        String identity = kind + '\0' + source;
        Entry previous = entries.get(identity);
        if (previous != null) { if (previous.hits < Integer.MAX_VALUE) previous.hits++; return; }
        if ("missing-key".equals(kind) && missingKeys >= MAX_MISSING_KEYS) { truncated = true; return; }
        if (entries.size() >= MAX_ENTRIES) { truncated = true; return; }
        if ("missing-key".equals(kind)) missingKeys++;
        entries.put(identity, new Entry(kind, key, source));
    }

    public synchronized int size() { return entries.size(); }

    public synchronized Map<String, Object> snapshot() {
        List<Map<String, Object>> values = new ArrayList<>();
        for (Entry entry : entries.values()) values.add(entry.copy());
        Map<String, Object> report = new LinkedHashMap<>();
        report.put("schema", "jarloc-inspector-v1");
        report.put("minecraft", minecraftVersion);
        report.put("loader", "fabric");
        report.put("locale", locale);
        report.put("entries", values);
        report.put("truncated", truncated);
        return report;
    }
}
