package com.fobouz.jarloc.mixin;

import com.fobouz.jarloc.JarlocClient;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Pseudo;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.ModifyVariable;

/** Optional: FTB handles its own formatting after translating the literal text. */
@Pseudo
@Mixin(targets = "dev.ftb.mods.ftbquests.util.TextUtils", remap = false)
public class MixinFtbQuestText {
    @ModifyVariable(method = "parseRawText", at = @At("HEAD"), argsOnly = true, ordinal = 0, require = 0, remap = false)
    private static String jarloc$translateQuestText(String original) {
        return JarlocClient.translateQuestText(original);
    }
}
