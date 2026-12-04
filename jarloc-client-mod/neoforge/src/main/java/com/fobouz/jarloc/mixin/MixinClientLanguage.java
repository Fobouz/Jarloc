package com.fobouz.jarloc.mixin;

import com.fobouz.jarloc.JarlocClient;
import net.minecraft.client.resources.language.ClientLanguage;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

@Mixin(ClientLanguage.class)
public class MixinClientLanguage {
    @Inject(method = "getOrDefault", at = @At("RETURN"), cancellable = true)
    private void jarloc$translate(String key, String fallback, CallbackInfoReturnable<String> result) {
        if (!JarlocClient.isTranslationEnabled()) return;
        String translated = JarlocClient.MAPPINGS.get(key);
        if (translated == null) translated = JarlocClient.MAPPINGS.get(result.getReturnValue());
        if (translated != null && !translated.isEmpty()) { result.setReturnValue(translated); return; }
        if (JarlocClient.INSPECTOR.isEnabled()) JarlocClient.INSPECTOR.missingKey(key, result.getReturnValue(),
            net.minecraft.client.Minecraft.getInstance().options.languageCode);
    }
}
