package com.fobouz.jarloc;
import net.neoforged.api.distmarker.Dist;
import net.neoforged.fml.common.Mod;
@Mod(value = JarlocClient.MOD_ID, dist = Dist.CLIENT)
public class JarlocNeoForge {
    public JarlocNeoForge() { new JarlocClient().init(); }
}
