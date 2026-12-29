package org.electromux.consumer;

import android.content.Context;
import android.os.Process;
import android.system.ErrnoException;
import android.system.Os;
import android.util.AtomicFile;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import org.electromux.host.HostApplication;
import org.chromium.base.CommandLine;

/** Standalone Electromux application bootstrap. */
public final class ShellApplication extends HostApplication {
    private boolean checkedSeed;
    private static final String RUNTIME_HOME = /* ELECTROMUX_HOME */ "";
    private static final String DESKTOP_SCHEME = /* ELECTROMUX_SCHEME */ "";

    @Override protected void attachBaseContext(Context context) {
        boolean browser = getProcessName().equals(context.getPackageName());
        if (browser && !RUNTIME_HOME.isEmpty()) {
            File home = new File(RUNTIME_HOME);
            try {
                if (Os.getenv("HOME") == null && home.isDirectory() && home.canWrite()
                        && Os.stat(home.getPath()).st_uid == Process.myUid()) {
                    Os.setenv("HOME", home.getPath(), false);
                }
            } catch (ErrnoException error) {
                android.util.Log.w("Electromux", "Cannot initialize configured runtime home", error);
            }
        }
        super.attachBaseContext(context);
        if (browser && !DESKTOP_SCHEME.isEmpty()
                && !CommandLine.getInstance().hasSwitch("electromux-desktop-scheme")) {
            CommandLine.getInstance().appendSwitchWithValue("electromux-desktop-scheme", DESKTOP_SCHEME);
        }
    }

    @Override public void ensureBrowserStarted() {
        if (!checkedSeed) {
            seedArchiveIfMissing();
            checkedSeed = true;
        }
        super.ensureBrowserStarted();
    }

    private void seedArchiveIfMissing() {
        File directory = new File(getFilesDir(), "node-runtime/resources");
        if (!directory.isDirectory() && !directory.mkdirs()) {
            throw new IllegalStateException("Cannot prepare app resources");
        }
        File target = new File(directory, "app.asar");
        File receipt = new File(directory, "app.asar.sha256");
        String bundledDigest = null;
        try {
            java.util.List<String> assets = java.util.Arrays.asList(getAssets().list(""));
            if (!assets.contains("app.asar")) return;
            if (assets.contains("app.asar.sha256")) {
                try (InputStream input = getAssets().open("app.asar.sha256")) {
                    byte[] hash = new byte[64];
                    new java.io.DataInputStream(input).readFully(hash);
                    if (input.read() != -1) throw new IOException("Invalid archive receipt");
                    bundledDigest = new String(hash, StandardCharsets.US_ASCII);
                }
                if (target.isFile() && receipt.isFile() &&
                        bundledDigest.equals(new String(Files.readAllBytes(receipt.toPath()),
                                StandardCharsets.US_ASCII))) return;
            } else if (target.isFile() || new File(directory, "app/package.json").isFile()) {
                return;
            }
        } catch (IOException e) {
            throw new IllegalStateException("Cannot list shell assets", e);
        }
        AtomicFile archive = new AtomicFile(target);
        FileOutputStream output = null;
        try (InputStream input = getAssets().open("app.asar")) {
            output = archive.startWrite();
            byte[] buffer = new byte[32768];
            int count;
            while ((count = input.read(buffer)) != -1) output.write(buffer, 0, count);
            archive.finishWrite(output);
            output = null;
            if (bundledDigest != null) {
                AtomicFile marker = new AtomicFile(receipt);
                FileOutputStream pending = marker.startWrite();
                try {
                    pending.write(bundledDigest.getBytes(StandardCharsets.US_ASCII));
                    marker.finishWrite(pending);
                } catch (IOException error) {
                    marker.failWrite(pending);
                    throw error;
                }
            }
        } catch (IOException e) {
            if (output != null) archive.failWrite(output);
            throw new IllegalStateException("Cannot seed the Electron app archive", e);
        }
    }
}
