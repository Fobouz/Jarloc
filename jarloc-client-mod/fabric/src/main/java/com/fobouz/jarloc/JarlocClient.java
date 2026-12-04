package com.fobouz.jarloc;

import com.google.gson.Gson;
import com.google.gson.JsonObject;
import net.fabricmc.loader.api.FabricLoader;
import net.minecraft.client.MinecraftClient;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.HashMap;
import java.util.Map;

public class JarlocClient {
    public static final String MOD_ID = "jarlocclient";
    public static final Logger LOGGER = LoggerFactory.getLogger("jarlocclient");
    public static final Map<String, String> MAPPINGS = new HashMap<>();
    public static final Map<String, String> QUEST_MAPPINGS = new HashMap<>();
    public static final MissingTextInspector INSPECTOR = new MissingTextInspector(
        FabricLoader.getInstance().getModContainer("minecraft").orElseThrow().getMetadata().getVersion().getFriendlyString());
    private static boolean initialized;
    private static boolean questBridgeReported;
    private static String targetLanguage;

    public void init() {
        Path[] paths = {
            FabricLoader.getInstance().getConfigDir().resolve("jarloc/jarloc-mapping.json"),
            FabricLoader.getInstance().getGameDir().resolve("jarloc-mapping.json")
        };
        for (Path path : paths) {
            if (!Files.isRegularFile(path)) continue;
            try {
                JsonObject json = new Gson().fromJson(Files.readString(path), JsonObject.class);
                if (json == null) continue;
                if (json.has("meta") && json.get("meta").isJsonObject()) {
                    var language = json.getAsJsonObject("meta").get("target_lang");
                    if (language != null && language.isJsonPrimitive() && language.getAsJsonPrimitive().isString()) {
                        targetLanguage = language.getAsString();
                    }
                }
                loadStrings(json, "mappings", MAPPINGS);
                loadStrings(json, "quest_mappings", QUEST_MAPPINGS);
                break;
            } catch (Exception error) {
                LOGGER.error("Cannot read JarLoc mapping: " + path, error);
            }
        }
        initialized = true;
        LOGGER.info("JarLoc Fabric initialized: {} mappings, {} quest mappings.", MAPPINGS.size(), QUEST_MAPPINGS.size());
    }

    private static void loadStrings(JsonObject json, String field, Map<String, String> result) {
        if (!json.has(field) || !json.get(field).isJsonObject()) return;
        for (var entry : json.getAsJsonObject(field).entrySet()) {
            var value = entry.getValue();
            if (value.isJsonPrimitive() && value.getAsJsonPrimitive().isString() && !value.getAsString().isEmpty()) {
                result.put(entry.getKey(), value.getAsString());
            }
        }
    }

    public static boolean isTranslationEnabled() {
        var client = MinecraftClient.getInstance();
        if (INSPECTOR.isEnabled() && client != null && client.options != null) INSPECTOR.checkLanguage(client.options.language);
        return initialized && client != null && client.options != null
            && (targetLanguage == null || targetLanguage.equals(client.options.language));
    }

    public static String translateQuestText(String original) {
        if (original == null || original.isEmpty() || !isTranslationEnabled()) return original;
        String translated = QUEST_MAPPINGS.get(original);
        if (translated == null) translated = MAPPINGS.get(original);
        if (translated == null || translated.isEmpty()) {
            if (INSPECTOR.isEnabled()) INSPECTOR.questText(original, MinecraftClient.getInstance().options.language);
            return original;
        }
        if (!questBridgeReported) {
            questBridgeReported = true;
            LOGGER.info("Applied quest translation bridge (FTB Quests Fabric).");
        }
        return translated;
    }
}
