package com.fobouz.jarloc.mixin;

import com.fobouz.jarloc.JarlocClient;
import net.minecraft.client.font.TextRenderer;
import net.minecraft.client.render.VertexConsumerProvider;
import org.joml.Matrix4f;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.ModifyVariable;

@Mixin(TextRenderer.class)
public class MixinTextRenderer {

    /**
     * Intercepts the 'text' argument in the main draw method for Strings.
     * This is the most common entry point for rendering hardcoded strings.
     */
    @ModifyVariable(method = "draw(Ljava/lang/String;FFIZLorg/joml/Matrix4f;Lnet/minecraft/client/render/VertexConsumerProvider;Lnet/minecraft/client/font/TextRenderer$TextLayerType;II)I", at = @At("HEAD"), argsOnly = true)
    private String injectTranslation(String text) {
        // Fast-Fail: Ignore null, empty, or very long strings (likely data/logs)
        if (text == null || text.isEmpty() || text.length() > 300)
            return text;

        // O(1) Lookup in the loaded mappings
        String translated = JarlocClient.MAPPINGS.get(text);
        if (translated != null) {
            return translated;
        }

        return text;
    }
}
