package com.fobouz.jarloc;

import com.google.gson.GsonBuilder;
import net.minecraft.client.Minecraft;
import net.minecraft.commands.Commands;
import net.minecraft.network.chat.Component;
import net.minecraftforge.api.distmarker.Dist;
import net.minecraftforge.client.event.RegisterClientCommandsEvent;
import net.minecraftforge.client.event.ClientPlayerNetworkEvent;
import net.minecraftforge.eventbus.api.SubscribeEvent;
import net.minecraftforge.fml.common.Mod;
import net.minecraftforge.fml.loading.FMLPaths;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.atomic.AtomicBoolean;

/** Client commands only: never send inspection controls or reports to a server. */
@Mod.EventBusSubscriber(modid = JarlocForge.MOD_ID, value = Dist.CLIENT)
public final class InspectorCommands {
    private static final AtomicBoolean WRITING = new AtomicBoolean();

    @SubscribeEvent
    public static void logout(ClientPlayerNetworkEvent.LoggingOut event) { JarlocForge.INSPECTOR.stop(); }

    private static void message(String text) {
        Minecraft client = Minecraft.getInstance();
        client.execute(() -> {
            if (client.player != null) client.player.displayClientMessage(Component.literal(text), false);
        });
    }

    @SubscribeEvent
    public static void register(RegisterClientCommandsEvent event) {
        event.getDispatcher().register(Commands.literal("jarloc").then(Commands.literal("inspector")
            .then(Commands.literal("iniciar").executes(context -> {
                JarlocForge.INSPECTOR.start(Minecraft.getInstance().getLanguageManager().getSelected());
                message("JarLoc: captura local iniciada (sesión nueva). Solo candidatos de misiones y claves ausentes; no chat. Recorre las pantallas y usa /jarloc inspector guardar.");
                return 1;
            }))
            .then(Commands.literal("detener").executes(context -> {
                JarlocForge.INSPECTOR.stop(); message("JarLoc: captura detenida. Puedes guardar el informe."); return 1;
            }))
            .then(Commands.literal("limpiar").executes(context -> {
                JarlocForge.INSPECTOR.clear(); message("JarLoc: sesión vaciada y captura detenida."); return 1;
            }))
            .then(Commands.literal("estado").executes(context -> {
                message("JarLoc: " + JarlocForge.INSPECTOR.size() + " candidatos; captura " + (JarlocForge.INSPECTOR.isEnabled() ? "activa" : "detenida") + ". Límites: 500 textos y 20.000 observaciones por sesión."); return 1;
            }))
            .then(Commands.literal("guardar").executes(context -> save()))));
    }

    private static int save() {
        if (!WRITING.compareAndSet(false, true)) { message("JarLoc: ya se está guardando un informe."); return 0; }
        JarlocForge.INSPECTOR.stop();
        Map<String, Object> snapshot = JarlocForge.INSPECTOR.snapshot();
        Path directory = FMLPaths.CONFIGDIR.get().resolve("jarloc").resolve("inspector");
        message("JarLoc: captura detenida; guardando informe local...");
        CompletableFuture.runAsync(() -> {
            Path output = directory.resolve("jarloc-inspector-" + UUID.randomUUID() + ".json");
            try {
                Files.createDirectories(directory);
                String json = new GsonBuilder().setPrettyPrinting().create().toJson(snapshot);
                Files.writeString(output, json, StandardCharsets.UTF_8, StandardOpenOption.CREATE_NEW);
                message("JarLoc: informe guardado en config/jarloc/inspector/" + output.getFileName() + ". Ábrelo en el inspector de JarLoc.");
            } catch (Exception error) {
                JarlocForge.LOGGER.error("Could not save local JarLoc inspection report", error);
                message("JarLoc: no se pudo guardar el informe. Los candidatos siguen en memoria; puedes reintentar.");
            } finally { WRITING.set(false); }
        });
        return 1;
    }
}
