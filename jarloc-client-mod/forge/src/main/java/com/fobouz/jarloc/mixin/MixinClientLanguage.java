package com.fobouz.jarloc.mixin;

import com.fobouz.jarloc.JarlocForge;
import net.minecraft.client.resources.language.ClientLanguage;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Unique;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

/**
 * Mixin that intercepts ClientLanguage.getOrDefault(String, String) calls.
 * NOTE: ClientLanguage takes 2 String parameters (key, fallback)
 */
@Mixin(ClientLanguage.class)
public class MixinClientLanguage {

    @Unique
    private static final int MAX_TRANSLATABLE_LENGTH = 200;

    /**
     * ClientLanguage.getOrDefault takes 2 parameters: (String key, String fallback)
     */
    @Inject(method = "getOrDefault", at = @At("RETURN"), cancellable = true)
    private void jarloc$interceptTranslation(String key, String fallback, CallbackInfoReturnable<String> cir) {
        if (!JarlocForge.isTranslationEnabled() || key == null || key.isEmpty()
                || key.length() > MAX_TRANSLATABLE_LENGTH) return;

        // ClientLanguage may resolve the same key to different fallback texts.
        // These are at most two dictionary lookups. Do not memoize by key: both
        // successful value matches and misses depend on the current resolved text.
        String translated = JarlocForge.MAPPINGS.get(key);
        if (translated != null && !translated.isEmpty()) {
            cir.setReturnValue(translated);
            return;
        }

        String original = cir.getReturnValue();
        if (original != null && !original.isEmpty() && original.length() <= MAX_TRANSLATABLE_LENGTH) {
            translated = JarlocForge.MAPPINGS.get(original);
            if (translated != null && !translated.isEmpty()) { cir.setReturnValue(translated); return; }
        }
        if (JarlocForge.INSPECTOR.isEnabled()) JarlocForge.INSPECTOR.missingKey(key, original, net.minecraft.client.Minecraft.getInstance().getLanguageManager().getSelected());
    }
}
