package com.fobouz.jarloc;

import com.google.gson.GsonBuilder;
import net.minecraft.client.MinecraftClient;
import net.fabricmc.fabric.api.client.command.v2.ClientCommandManager;
import net.fabricmc.fabric.api.client.command.v2.ClientCommandRegistrationCallback;
import net.fabricmc.fabric.api.client.networking.v1.ClientPlayConnectionEvents;
import net.fabricmc.loader.api.FabricLoader;
import net.minecraft.text.Text;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.atomic.AtomicBoolean;

/** Client commands only: never send inspection controls or reports to a server. */
public final class InspectorCommands {
    private static final AtomicBoolean WRITING = new AtomicBoolean();


    private static void message(String text) {
        MinecraftClient client = MinecraftClient.getInstance();
        client.execute(() -> {
            if (client.player != null) client.player.sendMessage(Text.literal(text), false);
        });
    }

    public static void register() {
        ClientPlayConnectionEvents.DISCONNECT.register((handler, client) -> JarlocClient.INSPECTOR.stop());
        ClientCommandRegistrationCallback.EVENT.register((dispatcher, registryAccess) -> dispatcher.register(ClientCommandManager.literal("jarloc").then(ClientCommandManager.literal("inspector")
            .then(ClientCommandManager.literal("iniciar").executes(context -> {
                JarlocClient.INSPECTOR.start(MinecraftClient.getInstance().options.language);
                message("JarLoc: captura local iniciada (sesión nueva). Solo candidatos de misiones y claves ausentes; no chat. Recorre las pantallas y usa /jarloc inspector guardar.");
                return 1;
            }))
            .then(ClientCommandManager.literal("detener").executes(context -> {
                JarlocClient.INSPECTOR.stop(); message("JarLoc: captura detenida. Puedes guardar el informe."); return 1;
            }))
            .then(ClientCommandManager.literal("limpiar").executes(context -> {
                JarlocClient.INSPECTOR.clear(); message("JarLoc: sesión vaciada y captura detenida."); return 1;
            }))
            .then(ClientCommandManager.literal("estado").executes(context -> {
                message("JarLoc: " + JarlocClient.INSPECTOR.size() + " candidatos; captura " + (JarlocClient.INSPECTOR.isEnabled() ? "activa" : "detenida") + ". Límites: 500 textos y 20.000 observaciones por sesión."); return 1;
            }))
            .then(ClientCommandManager.literal("guardar").executes(context -> save())))));
    }

    private static int save() {
        if (!WRITING.compareAndSet(false, true)) { message("JarLoc: ya se está guardando un informe."); return 0; }
        JarlocClient.INSPECTOR.stop();
        Map<String, Object> snapshot = JarlocClient.INSPECTOR.snapshot();
        Path directory = FabricLoader.getInstance().getConfigDir().resolve("jarloc").resolve("inspector");
        message("JarLoc: captura detenida; guardando informe local...");
        CompletableFuture.runAsync(() -> {
            Path output = directory.resolve("jarloc-inspector-" + UUID.randomUUID() + ".json");
            try {
                Files.createDirectories(directory);
                String json = new GsonBuilder().setPrettyPrinting().create().toJson(snapshot);
                Files.writeString(output, json, StandardCharsets.UTF_8, StandardOpenOption.CREATE_NEW);
                message("JarLoc: informe guardado en config/jarloc/inspector/" + output.getFileName() + ". Ábrelo en el inspector de JarLoc.");
            } catch (Exception error) {
                JarlocClient.LOGGER.error("Could not save local JarLoc inspection report", error);
                message("JarLoc: no se pudo guardar el informe. Los candidatos siguen en memoria; puedes reintentar.");
            } finally { WRITING.set(false); }
        });
        return 1;
    }
}
