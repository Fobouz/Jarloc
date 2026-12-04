package com.fobouz.jarloc;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import java.io.File;
import java.nio.file.Files;
import java.util.HashMap;
import java.util.Map;
import com.google.gson.Gson;
import com.google.gson.JsonObject;

public class JarlocClient {
    public static final String MOD_ID = "jarlocclient";
    public static final Logger LOGGER = LoggerFactory.getLogger(MOD_ID);
    // Use HashMap for O(1) lookups instead of JsonObject
    public static final Map<String, String> MAPPINGS = new HashMap<>();

    public void init() {
        LOGGER.info("Jarloc Client Initializing...");
        loadMappings();
    }

    private void loadMappings() {
        File configFile = new File("config/jarloc/jarloc-mapping.json");
        if (configFile.exists()) {
            try {
                String content = Files.readString(configFile.toPath());
                JsonObject json = new Gson().fromJson(content, JsonObject.class);

                if (json.has("mappings")) {
                    JsonObject mappingsJson = json.getAsJsonObject("mappings");
                    // Convert JsonObject to HashMap
                    for (String key : mappingsJson.keySet()) {
                        try {
                            String value = mappingsJson.get(key).getAsString();
                            MAPPINGS.put(key, value);
                        } catch (Exception e) {
                            // Ignore non-string values or errors for single entries
                        }
                    }
                    LOGGER.info("Loaded {} mappings from config.", MAPPINGS.size());
                }
            } catch (Exception e) {
                LOGGER.error("Failed to load mappings", e);
            }
        } else {
            LOGGER.warn("No mapping file found at config/jarloc/jarloc-mapping.json");
        }
    }
}
