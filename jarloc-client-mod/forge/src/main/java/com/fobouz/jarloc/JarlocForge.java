package com.fobouz.jarloc;

import com.google.gson.Gson;
import com.google.gson.JsonObject;
import net.minecraft.client.resources.language.I18n;
import net.minecraft.client.Minecraft;
import net.minecraftforge.api.distmarker.Dist;
import net.minecraftforge.client.event.ClientPlayerNetworkEvent;
import net.minecraftforge.common.MinecraftForge;
import net.minecraftforge.event.TickEvent;
import net.minecraftforge.eventbus.api.SubscribeEvent;
import net.minecraftforge.fml.common.Mod;
import net.minecraftforge.fml.event.lifecycle.FMLClientSetupEvent;
import net.minecraftforge.fml.javafmlmod.FMLJavaModLoadingContext;
import net.minecraftforge.fml.loading.FMLPaths;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.io.File;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.HashMap;
import java.util.Map;

@Mod("jarlocclient")
public class JarlocForge {
    public static final String MOD_ID = "jarlocclient";
    public static final Logger LOGGER = LoggerFactory.getLogger(MOD_ID);

    // Translation mappings: original key/value -> translated value
    public static final Map<String, String> MAPPINGS = new HashMap<>();
    public static final Map<String, String> QUEST_MAPPINGS = new HashMap<>();
    public static final MissingTextInspector INSPECTOR = new MissingTextInspector();

    private static volatile boolean initialized = false;
    private static String targetLanguage;
    private static boolean questBridgeReported;

    public JarlocForge() {
        // Register the setup method for modloading
        FMLJavaModLoadingContext.get().getModEventBus().addListener(this::clientSetup);

        // Register ourselves for game events
        MinecraftForge.EVENT_BUS.register(this);
    }

    private void clientSetup(final FMLClientSetupEvent event) {
        LOGGER.info("Jarloc Client Initializing...");
        loadMappings();
        initialized = true;
        LOGGER.info("Jarloc Client Initialized with {} mappings and {} quest mappings.", MAPPINGS.size(), QUEST_MAPPINGS.size());
    }

    private void loadMappings() {
        // Try multiple locations for the mapping file
        Path[] possiblePaths = {
                FMLPaths.CONFIGDIR.get().resolve("jarloc").resolve("jarloc-mapping.json"),
                FMLPaths.GAMEDIR.get().resolve("config").resolve("jarloc").resolve("jarloc-mapping.json"),
                FMLPaths.GAMEDIR.get().resolve("jarloc-mapping.json")
        };

        for (Path configPath : possiblePaths) {
            File configFile = configPath.toFile();
            if (configFile.exists()) {
                try {
                    String content = Files.readString(configPath);
                    JsonObject json = new Gson().fromJson(content, JsonObject.class);

                    if (json != null && (json.has("mappings") || json.has("quest_mappings"))) {
                        if (json.has("meta") && json.get("meta").isJsonObject()) {
                            var language = json.getAsJsonObject("meta").get("target_lang");
                            if (language != null && language.isJsonPrimitive() && language.getAsJsonPrimitive().isString()) {
                                targetLanguage = language.getAsString();
                            }
                        }
                        if (json.has("quest_mappings") && json.get("quest_mappings").isJsonObject()) {
                            for (var entry : json.getAsJsonObject("quest_mappings").entrySet()) {
                                var value = entry.getValue();
                                if (value.isJsonPrimitive() && value.getAsJsonPrimitive().isString() && !value.getAsString().isEmpty()) {
                                    QUEST_MAPPINGS.put(entry.getKey(), value.getAsString());
                                }
                            }
                        }
                        if (!json.has("mappings") || !json.get("mappings").isJsonObject()) return;
                        JsonObject mappingsJson = json.getAsJsonObject("mappings");
                        // Convert JsonObject to HashMap
                        for (String key : mappingsJson.keySet()) {
                            try {
                                var element = mappingsJson.get(key);
                                if (!element.isJsonPrimitive() || !element.getAsJsonPrimitive().isString()) continue;
                                String value = element.getAsString();
                                if (value != null && !value.isEmpty()) {
                                    MAPPINGS.put(key, value);
                                }
                            } catch (Exception e) {
                                // Ignore non-string values or errors for single entries
                            }
                        }
                        LOGGER.info("Loaded {} mappings from: {}", MAPPINGS.size(), configPath);
                        return; // Successfully loaded, exit
                    }
                } catch (Exception e) {
                    LOGGER.error("Failed to load mappings from: " + configPath, e);
                }
            }
        }

        LOGGER.warn("No mapping file found. Tried locations:");
        for (Path p : possiblePaths) {
            LOGGER.warn("  - {}", p);
        }
    }

    public static boolean isTranslationEnabled() {
        if (INSPECTOR.isEnabled()) INSPECTOR.checkLanguage(Minecraft.getInstance().getLanguageManager().getSelected());
        return initialized && (targetLanguage == null || targetLanguage.equals(Minecraft.getInstance().getLanguageManager().getSelected()));
    }

    /** Only changes the text passed to FTB's client renderer, never quest objectives or saved data. */
    public static String translateQuestText(String original) {
        if (original == null || original.isEmpty() || !isTranslationEnabled()) return original;
        String translated = QUEST_MAPPINGS.get(original);
        // Older manually authored mappings used the main dictionary for literal text.
        if (translated == null) translated = MAPPINGS.get(original);
        if (translated == null || translated.isEmpty()) {
            if (INSPECTOR.isEnabled()) INSPECTOR.questText(original, Minecraft.getInstance().getLanguageManager().getSelected());
            return original;
        }
        if (!questBridgeReported) {
            questBridgeReported = true;
            LOGGER.info("Applied quest translation bridge (FTB Quests).");
        }
        return translated;
    }

    /**
     * Helper method to get a translated string.
     * Call this from your code to get translations with fallback to original.
     */
    public static String translate(String key) {
        if (MAPPINGS.containsKey(key)) {
            return MAPPINGS.get(key);
        }
        return key;
    }

    /**
     * Helper method that also checks the resolved value.
     */
    public static String translateResolved(String key, String resolvedValue) {
        // First check if the key is mapped
        if (MAPPINGS.containsKey(key)) {
            return MAPPINGS.get(key);
        }
        // Then check if the resolved value is mapped
        if (MAPPINGS.containsKey(resolvedValue)) {
            return MAPPINGS.get(resolvedValue);
        }
        return resolvedValue;
    }
}
