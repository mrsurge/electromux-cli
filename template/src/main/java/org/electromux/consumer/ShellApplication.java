package org.electromux.consumer;

import android.util.AtomicFile;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import org.electromux.host.HostApplication;

/** Standalone Electromux application bootstrap. */
public final class ShellApplication extends HostApplication {
    private boolean checkedSeed;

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
        if (target.isFile() || new File(directory, "app/package.json").isFile()) return;
        try {
            if (!java.util.Arrays.asList(getAssets().list("")).contains("app.asar")) return;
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
        } catch (IOException e) {
            if (output != null) archive.failWrite(output);
            throw new IllegalStateException("Cannot seed the Electron app archive", e);
        }
    }
}
