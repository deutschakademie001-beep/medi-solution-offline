package com.dropsolutions.business;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.provider.DocumentsContract;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

@CapacitorPlugin(name = "BackupFolder")
public class BackupFolderPlugin extends Plugin {
    private static final String PREFS_NAME = "drop_backup_folder_prefs";
    private static final String KEY_TREE_URI = "tree_uri";
    private static final String KEY_FOLDER_NAME = "folder_name";

    private String extractReadableFolderName(Uri treeUri) {
        try {
            String docId = DocumentsContract.getTreeDocumentId(treeUri);
            if (docId != null && !docId.isEmpty()) {
                int colonIdx = docId.indexOf(':');
                String pathPart = colonIdx >= 0 ? docId.substring(colonIdx + 1) : docId;
                if (pathPart.isEmpty()) {
                    return "Internal Storage";
                }
                return pathPart;
            }
        } catch (Exception ignored) {
        }
        String last = treeUri.getLastPathSegment();
        return (last != null && !last.isEmpty()) ? last : "Selected Folder";
    }

    @PluginMethod
    public void getSavedFolder(PluginCall call) {
        SharedPreferences prefs = getContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String uriStr = prefs.getString(KEY_TREE_URI, null);
        String name = prefs.getString(KEY_FOLDER_NAME, null);
        JSObject ret = new JSObject();
        ret.put("uri", uriStr);
        ret.put("name", name);
        call.resolve(ret);
    }

    @PluginMethod
    public void pickFolder(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        intent.addFlags(
            Intent.FLAG_GRANT_READ_URI_PERMISSION
                | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
                | Intent.FLAG_GRANT_PREFIX_URI_PERMISSION
        );
        startActivityForResult(call, intent, "handlePickFolderResult");
    }

    @ActivityCallback
    private void handlePickFolderResult(PluginCall call, ActivityResult result) {
        if (call == null) {
            return;
        }
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
            JSObject ret = new JSObject();
            ret.put("cancelled", true);
            call.resolve(ret);
            return;
        }

        Uri treeUri = result.getData().getData();
        if (treeUri == null) {
            call.reject("No folder URI returned.");
            return;
        }

        try {
            int takeFlags = result.getData().getFlags()
                & (Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            if (takeFlags == 0) {
                takeFlags = Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION;
            }
            getContext().getContentResolver().takePersistableUriPermission(treeUri, takeFlags);
        } catch (Exception ignored) {
        }

        String folderName = extractReadableFolderName(treeUri);
        SharedPreferences prefs = getContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit()
            .putString(KEY_TREE_URI, treeUri.toString())
            .putString(KEY_FOLDER_NAME, folderName)
            .apply();

        JSObject ret = new JSObject();
        ret.put("cancelled", false);
        ret.put("uri", treeUri.toString());
        ret.put("name", folderName);
        call.resolve(ret);
    }

    @PluginMethod
    public void saveBackupFile(PluginCall call) {
        String filename = call.getString("filename");
        String content = call.getString("content");
        if (filename == null || filename.trim().isEmpty()) {
            call.reject("Filename is required.");
            return;
        }
        if (content == null) {
            call.reject("Backup content is required.");
            return;
        }

        SharedPreferences prefs = getContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String uriStr = prefs.getString(KEY_TREE_URI, null);
        String folderName = prefs.getString(KEY_FOLDER_NAME, "Selected Folder");

        if (uriStr == null || uriStr.trim().isEmpty()) {
            call.reject("NO_FOLDER_SELECTED");
            return;
        }

        try {
            Uri treeUri = Uri.parse(uriStr);
            String treeDocId = DocumentsContract.getTreeDocumentId(treeUri);
            Uri parentDocUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, treeDocId);
            Uri createdUri = DocumentsContract.createDocument(
                getContext().getContentResolver(),
                parentDocUri,
                "application/json",
                filename.trim()
            );

            if (createdUri == null) {
                call.reject("Could not create backup file in selected folder.");
                return;
            }

            try (OutputStream out = getContext().getContentResolver().openOutputStream(createdUri, "wt")) {
                if (out == null) {
                    call.reject("Could not open output stream for backup file.");
                    return;
                }
                out.write(content.getBytes(StandardCharsets.UTF_8));
                out.flush();
            }

            JSObject ret = new JSObject();
            ret.put("ok", true);
            ret.put("fileUri", createdUri.toString());
            ret.put("folderName", folderName);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Failed to save backup: " + e.getMessage(), e);
        }
    }
}
