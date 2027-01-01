package com.dropsolutions.business;

import android.content.ClipData;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;

@CapacitorPlugin(name = "FileSaver")
public class FileSaverPlugin extends Plugin {
    private String sanitizeFilename(String raw) {
        if (raw == null || raw.trim().isEmpty()) {
            return "receipt-" + System.currentTimeMillis() + ".jpg";
        }
        return raw.trim().replaceAll("[^a-zA-Z0-9._-]", "_");
    }

    @PluginMethod
    public void saveFile(PluginCall call) {
        String base64 = call.getString("base64", "");
        String filename = sanitizeFilename(call.getString("filename"));
        String mimeType = call.getString("mimeType", "image/jpeg");
        if (base64 == null || base64.isEmpty()) {
            call.reject("Missing file data");
            return;
        }

        try {
            byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
            boolean isImage = mimeType != null && mimeType.startsWith("image/");
            String relativeFolder = isImage
                ? Environment.DIRECTORY_PICTURES + "/Drop Business Solution"
                : Environment.DIRECTORY_DOWNLOADS + "/Drop Business Solution";

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentResolver resolver = getContext().getContentResolver();
                ContentValues values = new ContentValues();
                values.put(MediaStore.MediaColumns.DISPLAY_NAME, filename);
                values.put(MediaStore.MediaColumns.MIME_TYPE, mimeType);
                values.put(MediaStore.MediaColumns.RELATIVE_PATH, relativeFolder);
                values.put(MediaStore.MediaColumns.IS_PENDING, 1);

                Uri collection = isImage
                    ? MediaStore.Images.Media.EXTERNAL_CONTENT_URI
                    : MediaStore.Downloads.EXTERNAL_CONTENT_URI;
                Uri itemUri = resolver.insert(collection, values);
                if (itemUri == null) {
                    call.reject("Could not create MediaStore entry");
                    return;
                }
                try (OutputStream out = resolver.openOutputStream(itemUri)) {
                    if (out == null) {
                        call.reject("Could not open output stream");
                        return;
                    }
                    out.write(bytes);
                    out.flush();
                }
                values.clear();
                values.put(MediaStore.MediaColumns.IS_PENDING, 0);
                resolver.update(itemUri, values, null, null);

                JSObject ret = new JSObject();
                ret.put("saved", true);
                ret.put("location", relativeFolder + "/" + filename);
                ret.put("uri", itemUri.toString());
                call.resolve(ret);
                return;
            }

            File baseDir = isImage
                ? Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_PICTURES)
                : Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
            File targetDir = new File(baseDir, "Drop Business Solution");
            if (!targetDir.exists()) {
                targetDir.mkdirs();
            }
            File outFile = new File(targetDir, filename);
            try (FileOutputStream fos = new FileOutputStream(outFile)) {
                fos.write(bytes);
                fos.flush();
            }
            if (isImage) {
                MediaScannerConnection.scanFile(
                    getContext(),
                    new String[] { outFile.getAbsolutePath() },
                    new String[] { mimeType },
                    null
                );
            }

            JSObject ret = new JSObject();
            ret.put("saved", true);
            ret.put("location", outFile.getAbsolutePath());
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Failed to save file: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void shareFile(PluginCall call) {
        String base64 = call.getString("base64", "");
        String filename = sanitizeFilename(call.getString("filename"));
        String mimeType = call.getString("mimeType", "image/jpeg");
        String title = call.getString("title", "Share Receipt");
        String text = call.getString("text", "");
        if (base64 == null || base64.isEmpty()) {
            call.reject("Missing file data");
            return;
        }

        try {
            byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
            File shareDir = new File(getContext().getCacheDir(), "shared");
            if (!shareDir.exists()) {
                shareDir.mkdirs();
            }
            File outFile = new File(shareDir, filename);
            try (FileOutputStream fos = new FileOutputStream(outFile)) {
                fos.write(bytes);
                fos.flush();
            }

            Uri contentUri = FileProvider.getUriForFile(
                getContext(),
                getContext().getPackageName() + ".fileprovider",
                outFile
            );

            Intent shareIntent = new Intent(Intent.ACTION_SEND);
            shareIntent.setType(mimeType);
            shareIntent.putExtra(Intent.EXTRA_STREAM, contentUri);
            if (text != null && !text.isEmpty()) {
                shareIntent.putExtra(Intent.EXTRA_TEXT, text);
            }
            shareIntent.setClipData(ClipData.newRawUri(filename, contentUri));
            shareIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);

            Intent chooser = Intent.createChooser(shareIntent, title);
            chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(chooser);

            JSObject ret = new JSObject();
            ret.put("shared", true);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Failed to share file: " + e.getMessage(), e);
        }
    }
}
