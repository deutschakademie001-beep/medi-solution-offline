export interface BackupFolderSelection {
  name: string;
  uri?: string;
}

interface NativeBackupFolderPlugin {
  getSavedFolder(): Promise<{ uri?: string | null; name?: string | null }>;
  pickFolder(): Promise<{ cancelled?: boolean; uri?: string | null; name?: string | null }>;
  saveBackupFile(params: {
    filename: string;
    content: string;
  }): Promise<{ ok?: boolean; fileUri?: string; folderName?: string }>;
}

const WEB_FOLDER_NAME_KEY = 'drop_web_backup_folder_name_v1';
let webDirHandle: any = null;

function getNativePlugin(): NativeBackupFolderPlugin | null {
  if (typeof window === 'undefined') return null;
  const cap = (window as unknown as { Capacitor?: { Plugins?: { BackupFolder?: NativeBackupFolderPlugin } } }).Capacitor;
  return cap?.Plugins?.BackupFolder || null;
}

export function supportsFolderPicker(): boolean {
  if (getNativePlugin()) return true;
  return typeof window !== 'undefined' && typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function';
}

export async function getSavedBackupFolder(): Promise<BackupFolderSelection | null> {
  const native = getNativePlugin();
  if (native) {
    try {
      const res = await native.getSavedFolder();
      if (res?.uri && res?.name) {
        return { uri: res.uri, name: res.name };
      }
      return null;
    } catch {
      return null;
    }
  }
  if (webDirHandle?.name) {
    return { name: String(webDirHandle.name) };
  }
  try {
    const savedName = localStorage.getItem(WEB_FOLDER_NAME_KEY);
    return savedName ? { name: savedName } : null;
  } catch {
    return null;
  }
}

export async function pickBackupFolder(): Promise<BackupFolderSelection | null> {
  const native = getNativePlugin();
  if (native) {
    const res = await native.pickFolder();
    if (res?.cancelled || !res?.uri) return null;
    return { uri: res.uri, name: res.name || 'Selected Folder' };
  }

  const picker = (window as unknown as { showDirectoryPicker?: (opts?: { mode?: string }) => Promise<any> }).showDirectoryPicker;
  if (typeof picker === 'function') {
    const handle = await picker({ mode: 'readwrite' });
    webDirHandle = handle;
    const name = String(handle?.name || 'Selected Folder');
    try {
      localStorage.setItem(WEB_FOLDER_NAME_KEY, name);
    } catch {}
    return { name };
  }

  return null;
}

export async function saveBackupToSelectedFolder(
  filename: string,
  content: string
): Promise<{ saved: boolean; folderName?: string; cancelled?: boolean; error?: string }> {
  const native = getNativePlugin();
  if (native) {
    let savedFolder = await getSavedBackupFolder();
    if (!savedFolder) {
      savedFolder = await pickBackupFolder();
      if (!savedFolder) {
        return { saved: false, cancelled: true };
      }
    }
    const res = await native.saveBackupFile({ filename, content });
    return {
      saved: Boolean(res?.ok),
      folderName: res?.folderName || savedFolder.name,
    };
  }

  if (typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function') {
    if (!webDirHandle) {
      const picked = await pickBackupFolder();
      if (!picked || !webDirHandle) {
        return { saved: false, cancelled: true };
      }
    }
    const perm = await webDirHandle.requestPermission?.({ mode: 'readwrite' });
    if (perm && perm !== 'granted') {
      return { saved: false, cancelled: true };
    }
    const fileHandle = await webDirHandle.getFileHandle(filename, { create: true });
    const writable = await fileHandle.createWritable();
    await writable.write(content);
    await writable.close();
    return { saved: true, folderName: String(webDirHandle.name || 'Selected Folder') };
  }

  return { saved: false, error: 'UNSUPPORTED' };
}
