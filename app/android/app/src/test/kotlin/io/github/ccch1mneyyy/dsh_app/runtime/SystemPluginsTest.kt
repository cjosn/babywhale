package io.github.ccch1mneyyy.dsh_app.runtime

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class SystemPluginsTest {
    private val launch = "echo $$ > /tmp/dsh-web.pid; exec /usr/local/bin/dsh web --patch /etc/dsh-app/dsh-web.patch.yml --host 127.0.0.1 --port 3080 --no-open"

    @Test fun addsTheSystemPatchAfterTheAppsOwnPatch() {
        assertEquals(
            "echo $$ > /tmp/dsh-web.pid; exec /usr/local/bin/dsh web --patch /etc/dsh-app/dsh-web.patch.yml " +
                "--patch /etc/dsh-app/system-plugins.patch.yml --host 127.0.0.1 --port 3080 --no-open",
            SystemPlugins.launchArg(launch),
        )
    }

    @Test fun chainsWithTheOtherOverlays() {
        val speech = SpeechGuest.launchArg(launch)!!
        val both = SystemPlugins.launchArg(speech)!!
        assertTrue(both.contains("--patch /etc/dsh-app/system-plugins.patch.yml"))
        assertTrue(both.contains("--patch /opt/dsh-app/speech.patch.yml"))
        assertEquals(1, Regex("system-plugins\\.patch\\.yml").findAll(both).count())
    }

    @Test fun leavesOtherArgumentsAndSafeModeAlone() {
        assertNull(SystemPlugins.launchArg("/usr/bin/env"))
        assertNull(SystemPlugins.launchArg("exec /usr/local/bin/dsh web --profile safe --port 1"))
    }

    @Test fun preapplyRunsBeforeTheEngineLaunch() {
        val patched = SystemPlugins.launchArg(launch)!!
        val command = SystemPlugins.preapplyArg(patched)!!
        assertTrue(command.startsWith("mkdir -p /root/.dsh/dsh-purge;"))
        assertTrue(command.indexOf("preapply.mjs") < command.indexOf("exec /usr/local/bin/dsh"))
        assertTrue(command.contains("preapply.json"))
    }

    @Test fun repairAlsoRunsBeforeSafeModeLaunch() {
        val safe = SafeMode.profileArg(launch, safe = true)!!
        val command = SystemPlugins.preapplyArg(safe)!!
        assertTrue(safe.contains("--profile ${SafeMode.PROFILE} --from-default-profile web"))
        assertTrue(command.indexOf("preapply.mjs") < command.indexOf("exec /usr/local/bin/dsh"))
        assertTrue(command.contains("--profile ${SafeMode.PROFILE}"))
        assertNull(SystemPlugins.preapplyArg("/usr/bin/env"))
    }

    @Test fun patchPathIsInsideTheRootfs() {
        assertEquals(File("/tmp/rootfs/etc/dsh-app/system-plugins.patch.yml"), SystemPlugins.file(File("/tmp/rootfs")))
    }
}
