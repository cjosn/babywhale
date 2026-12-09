package io.github.ccch1mneyyy.dsh_app.runtime

import android.content.Context
import java.io.BufferedInputStream
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.util.zip.ZipInputStream

/**
 * Host-side system plugins bundled with the app.
 *
 * The APK carries `dsh-purge` and `turn-budget` as assets; before every normal engine
 * start they are unpacked into the runtime's own `node_modules`, and a private
 * `dsh-host-tools` is unpacked for normal and safe-mode starts: its prelaunch repair fixes
 * runtime files left invalid by an older host patch, while the `--patch` overlay is still
 * mounted only for normal starts. The rootfs archive itself is never rewritten.
 */
object SystemPlugins {
    const val PATCH = "/etc/dsh-app/system-plugins.patch.yml"

    private const val ASSET_ROOT = "system-plugins"
    private const val VERSIONS_ASSET = "$ASSET_ROOT/versions.json"
    private const val PATCH_ASSET = "$ASSET_ROOT/system-plugins.patch.yml"
    private const val MARKER = "opt/dsh/.dsh-system-plugins.json"
    private const val NODE_MODULES = "opt/dsh/node_modules"
    private const val PROFILE_MODULES = "root/.dsh/profiles/web/node_modules"
    private const val DSH_WEB = "/usr/local/bin/dsh web"
    private const val WEB_PATCH_ARG = "--patch /etc/dsh-app/dsh-web.patch.yml"
    private const val PREAPPLY =
        "mkdir -p /root/.dsh/dsh-purge; " +
            "DSH_HOME=/root/.dsh /opt/node/bin/node /opt/dsh/node_modules/dsh-host-tools/preapply.mjs " +
            ">> /root/.dsh/dsh-purge/preapply.log 2>&1 || " +
            "echo '[dsh-app] dsh-purge preapply reported failures; see /root/.dsh/dsh-purge/preapply.json'; "

    /** The system packages in the order they are unpacked. */
    val PACKAGES = listOf("dsh-purge", "turn-budget", "dsh-gpt-assistant", "dsh-ego-browser", "dsh-browserd", "dsh-host-tools")
    private val PROFILE_PACKAGES = listOf("dsh-purge", "turn-budget", "dsh-gpt-assistant", "dsh-ego-browser")

    /** The launch shell command with the system overlay; null when [arg] is not the `dsh web` launch. */
    fun launchArg(arg: String): String? {
        val web = arg.indexOf("$DSH_WEB ")
        if (web < 0 || arg.indexOf("$DSH_WEB ", web + 1) >= 0 || arg.contains("--profile")) return null
        val patch = arg.indexOf(WEB_PATCH_ARG, web)
        val at = if (patch >= 0 && arg.indexOf(WEB_PATCH_ARG, patch + 1) < 0) {
            patch + WEB_PATCH_ARG.length
        } else {
            web + DSH_WEB.length
        }
        return arg.substring(0, at) + " --patch $PATCH" + arg.substring(at)
    }

    /** Runs dsh-purge's own rule engine before the first DSH spawn, including a safe-mode repair. */
    fun preapplyArg(arg: String): String? {
        val bin = arg.indexOf("/usr/local/bin/dsh ")
        if (bin < 0 || arg.indexOf("/usr/local/bin/dsh ", bin + 1) >= 0) return null
        // SafeMode rewrites `dsh web` into `dsh --profile ... web`; both launch
        // shapes must run the repair, so match the `web` argument itself.
        val command = arg.substring(bin)
        if (!Regex("(^|\\s)web(\\s|$)").containsMatchIn(command)) return null
        return PREAPPLY + arg
    }

    fun file(rootfs: File): File = File(rootfs, PATCH.removePrefix("/"))

    fun preapplyFile(rootfs: File): File = File(rootfs, "opt/dsh/node_modules/dsh-host-tools/preapply.mjs")

    /**
     * Files without which a package cannot load. A directory left behind by an
     * older/partial extraction is not an installation: the marker must never make
     * that package look current.
     */
    private val REQUIRED_FILES = mapOf(
        "dsh-purge" to listOf("package.json", "lib/core.js", "lib/index.js", "client.js"),
        "turn-budget" to listOf("package.json", "lib/index.js"),
        "dsh-gpt-assistant" to listOf("package.json", "lib/index.js", "prompt.md", "preset.json"),
        "dsh-ego-browser" to listOf(
            "package.json",
            "dsh-plugin.json",
            "lib/index.js",
            "lib/client.js",
            "runtime/ego-linux/bin/ego-browser.mjs",
        ),
        "dsh-browserd" to listOf(
            "package.json",
            "server.mjs",
            "engine.mjs",
            "node_modules/puppeteer-core/package.json",
        ),
        "dsh-host-tools" to listOf(
            "package.json",
            "preapply.mjs",
            "runtime-skipped-compat.mjs",
            "browserd-autostart.mjs",
            "purge-ui-overlay.mjs",
            "purge-guard.snippet.js",
        ),
    )

    internal fun complete(directory: File, name: String): Boolean =
        directory.isDirectory && REQUIRED_FILES.getValue(name).all { File(directory, it).isFile }

    /**
     * Unpacks the bundled packages and writes the overlay. Returns false when the
     * assets are missing or the rootfs could not be written; the caller logs that
     * and starts the engine without the overlay rather than failing the launch.
     */
    fun writeFiles(context: Context, rootfs: File): Boolean {
        return try {
            val versions = readAsset(context, VERSIONS_ASSET)
            val modules = File(rootfs, NODE_MODULES)
            val profileModules = File(rootfs, PROFILE_MODULES)
            val marker = File(rootfs, MARKER)
            val current = marker.isFile && marker.readText() == versions
            // A changed bundle refreshes everything; an unchanged bundle repairs
            // only the incomplete package, so one bad directory cannot poison the
            // marker forever and silently disable its plugin.
            for (name in PACKAGES) {
                val destination = File(modules, name)
                if (!current || !complete(destination, name)) {
                    extract(context, "$ASSET_ROOT/$name.zip", destination)
                }
            }
            for (name in PROFILE_PACKAGES) {
                val destination = File(profileModules, name)
                if (!current || !complete(destination, name)) {
                    extract(context, "$ASSET_ROOT/$name.zip", destination)
                }
            }
            if (!PACKAGES.all { complete(File(modules, it), it) } ||
                !PROFILE_PACKAGES.all { complete(File(profileModules, it), it) }) {
                throw IOException("system plugin extraction incomplete")
            }
            writeAtomically(marker, versions)
            writeAtomically(file(rootfs), readAsset(context, PATCH_ASSET))
            true
        } catch (_: Exception) {
            false
        }
    }

    private fun readAsset(context: Context, name: String): String =
        context.assets.open(name).bufferedReader(Charsets.UTF_8).use { it.readText() }

    private fun writeAtomically(target: File, text: String) {
        val dir = target.parentFile ?: throw IOException("no parent for ${target.path}")
        if (!dir.isDirectory && !dir.mkdirs()) throw IOException("could not create ${dir.path}")
        val tmp = File(dir, ".${target.name}.${System.nanoTime()}.tmp")
        try {
            tmp.writeText(text, Charsets.UTF_8)
            if (!tmp.renameTo(target)) throw IOException("could not replace ${target.path}")
        } finally {
            if (tmp.exists()) tmp.delete()
        }
    }

    private fun extract(context: Context, asset: String, destination: File) {
        val parent = destination.parentFile ?: throw IOException("no parent for ${destination.path}")
        if (!parent.isDirectory && !parent.mkdirs()) throw IOException("could not create ${parent.path}")
        val staging = File(parent, ".${destination.name}.staging")
        staging.deleteRecursively()
        if (!staging.mkdirs()) throw IOException("could not create ${staging.path}")
        try {
            ZipInputStream(BufferedInputStream(context.assets.open(asset))).use { zip ->
                while (true) {
                    val entry = zip.nextEntry ?: break
                    val relative = entry.name.replace('\\', '/').substringAfter('/', "")
                    if (relative.isEmpty()) {
                        zip.closeEntry()
                        continue
                    }
                    val target = File(staging, relative)
                    val root = staging.canonicalPath + File.separator
                    if (!target.canonicalPath.startsWith(root)) {
                        throw IOException("archive entry escapes its root: ${entry.name}")
                    }
                    if (entry.isDirectory) {
                        if (!target.isDirectory && !target.mkdirs()) {
                            throw IOException("could not create ${target.path}")
                        }
                    } else {
                        val dir = target.parentFile ?: throw IOException("no parent for ${target.path}")
                        if (!dir.isDirectory && !dir.mkdirs()) throw IOException("could not create ${dir.path}")
                        FileOutputStream(target).use { output -> zip.copyTo(output) }
                        if (relative.endsWith(".sh") || relative.startsWith("bin/")) {
                            target.setExecutable(true, false)
                        }
                    }
                    zip.closeEntry()
                }
            }
            destination.deleteRecursively()
            if (!staging.renameTo(destination)) {
                staging.copyRecursively(destination, overwrite = true)
                staging.deleteRecursively()
            }
        } catch (error: Exception) {
            staging.deleteRecursively()
            throw error
        }
    }
}
