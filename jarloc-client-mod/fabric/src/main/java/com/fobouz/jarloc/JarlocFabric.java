package com.fobouz.jarloc;

import net.fabricmc.api.ClientModInitializer;

public class JarlocFabric implements ClientModInitializer {
    @Override
    public void onInitializeClient() {
        // Initialize the common client logic
        new JarlocClient().init();
        InspectorCommands.register();
    }
}
