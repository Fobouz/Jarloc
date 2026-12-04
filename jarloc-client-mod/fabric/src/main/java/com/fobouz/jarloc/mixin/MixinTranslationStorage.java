package com.fobouz.jarloc.mixin;

import com.fobouz.jarloc.JarlocClient;
import net.minecraft.client.resource.language.TranslationStorage;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

@Mixin(TranslationStorage.class)
public class MixinTranslationStorage {

    /**
     * Intercepts the translation lookup.
     * This catches strings that come from lang files (e.g. "Diamond Chest" from
     * en_us.json).
     * We replace the result with our mapping if it matches.
     */
    @Inject(method = "get", at = @At("RETURN"), cancellable = true)
    private void injectTranslation(String key, String fallback, CallbackInfoReturnable<String> cir) {
        String original = cir.getReturnValue();
        if (original == null || original.isEmpty() || !JarlocClient.isTranslationEnabled())
            return;

        // Priority 1: Check if the translation KEY is mapped (e.g.
        // "block.ironchests.diamond_chest")
        // This handles standard lang file translations.
        if (JarlocClient.MAPPINGS.containsKey(key)) {
            String translated = JarlocClient.MAPPINGS.get(key);
            cir.setReturnValue(translated);
            return;
        }

        // Priority 2: Check if the VALUE is mapped (e.g. "Diamond Chest")
        // This handles cases where we map by content.
        if (JarlocClient.MAPPINGS.containsKey(original)) {
            String translated = JarlocClient.MAPPINGS.get(original);
            cir.setReturnValue(translated);
            return;
        }
        if (JarlocClient.INSPECTOR.isEnabled()) JarlocClient.INSPECTOR.missingKey(key, original,
            net.minecraft.client.MinecraftClient.getInstance().options.language);
    }
}
