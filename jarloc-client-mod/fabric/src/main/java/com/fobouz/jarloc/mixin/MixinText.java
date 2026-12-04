package com.fobouz.jarloc.mixin;

import com.fobouz.jarloc.JarlocClient;
import net.minecraft.text.Text;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.ModifyVariable;

@Mixin(Text.class)
public interface MixinText {

    /**
     * Intercepts Text.literal(String) to translate strings BEFORE they become Text
     * objects.
     * This handles Item Names, Tooltips, Chat, and most UI elements.
     */
    @ModifyVariable(method = "literal", at = @At("HEAD"), argsOnly = true)
    private static String injectLiteralTranslation(String string) {
        // Fast-Fail: Ignore null, empty, or very long strings
        if (string == null || string.isEmpty() || string.length() > 200 || !JarlocClient.isTranslationEnabled())
            return string;

        String translated = JarlocClient.MAPPINGS.get(string);
        if (translated != null) {
            return translated;
        }
        return string;
    }
}
