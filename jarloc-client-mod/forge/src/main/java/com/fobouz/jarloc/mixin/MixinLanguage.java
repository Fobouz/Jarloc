package com.fobouz.jarloc.mixin;

import com.fobouz.jarloc.JarlocForge;
import net.minecraft.locale.Language;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Unique;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

/**
 * Mixin that intercepts Language.getOrDefault() calls.
 * This is the server-side and fallback translation lookup.
 */
@Mixin(Language.class)
public class MixinLanguage {

    @Unique
    private static final int MAX_TRANSLATABLE_LENGTH = 200;

    /**
     * Intercepts getOrDefault() - note: in 1.20.1 this method only takes 1 String
     * parameter
     */
    @Inject(method = "getOrDefault", at = @At("RETURN"), cancellable = true)
    private void jarloc$interceptLanguageTranslation(String key, CallbackInfoReturnable<String> cir) {
        if (!JarlocForge.isTranslationEnabled() || key == null || key.isEmpty()
                || key.length() > MAX_TRANSLATABLE_LENGTH) return;

        // Language lookups may resolve differently after a resource or language reload.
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
            if (translated != null && !translated.isEmpty()) cir.setReturnValue(translated);
        }
    }
}
