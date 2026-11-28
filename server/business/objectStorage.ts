import { Storage } from '@google-cloud/storage';
import fs from 'fs';
import path from 'path';

export interface StoredObjectRef {
  bucket: string;
  objectPath: string;
}

export interface PrivateObjectStore {
  readonly backend: 'gcs' | 'local-private';
  readonly bucketName: string;
  putPrivateObject(params: {
    companyId: string;
    invoiceId: string;
    safeFileName: string;
    mimeType: string;
    buffer: Buffer;
  }): Promise<StoredObjectRef>;
  getPrivateObject(ref: StoredObjectRef): Promise<Buffer>;
  hasPrivateObject(ref: StoredObjectRef): Promise<boolean>;
  deletePrivateObject(ref: StoredObjectRef): Promise<void>;
}

function buildObjectPath(companyId: string, invoiceId: string, safeFileName: string): string {
  const cleanCompany = companyId.replace(/[^a-zA-Z0-9_-]/g, '');
  const cleanInvoice = invoiceId.replace(/[^a-zA-Z0-9_-]/g, '');
  const cleanName = path
    .basename(safeFileName)
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .slice(0, 120);
  if (!cleanCompany || !cleanInvoice || !cleanName) {
    throw new Error('Invalid object path components.');
  }
  return `companies/${cleanCompany}/invoices/${cleanInvoice}/${cleanName}`;
}

export function isGcsBucketConfigured(): boolean {
  return Boolean(process.env.GCS_BUCKET_NAME?.trim());
}

/**
 * Production Google Cloud Storage adapter using Cloud Run Application Default Credentials.
 * Objects are always private (never public URLs or makePublic calls) and streamed through
 * authenticated, company-scoped backend endpoints.
 */
function createGcsPrivateStore(bucketName: string): PrivateObjectStore {
  const storage = new Storage();
  const bucket = storage.bucket(bucketName);

  return {
    backend: 'gcs',
    bucketName,
    async putPrivateObject({ companyId, invoiceId, safeFileName, mimeType, buffer }) {
      const objectPath = buildObjectPath(companyId, invoiceId, safeFileName);
      const file = bucket.file(objectPath);
      await file.save(buffer, {
        resumable: false,
        contentType: mimeType,
        metadata: {
          cacheControl: 'private, no-store',
          metadata: {
            companyId,
            invoiceId,
          },
        },
      });
      return { bucket: bucketName, objectPath };
    },
    async getPrivateObject(ref) {
      if (ref.bucket !== bucketName) {
        throw new Error('Bucket mismatch for requested private object.');
      }
      const [contents] = await bucket.file(ref.objectPath).download();
      return contents;
    },
    async hasPrivateObject(ref) {
      if (ref.bucket !== bucketName) return false;
      const [exists] = await bucket.file(ref.objectPath).exists();
      return exists;
    },
    async deletePrivateObject(ref) {
      if (ref.bucket !== bucketName) return;
      await bucket.file(ref.objectPath).delete({ ignoreNotFound: true });
    },
  };
}

/**
 * Confined local private object store used when GCS_BUCKET_NAME is not yet provisioned
 * (local preview and automated persistence/restart verification).
 */
export function createLocalPrivateStore(baseDir?: string): PrivateObjectStore {
  const resolvedBase = path.resolve(
    baseDir ?? (process.env.LOCAL_OBJECT_STORE_DIR?.trim() || path.resolve(process.cwd(), '.ledgerly-data/objects'))
  );
  fs.mkdirSync(resolvedBase, { recursive: true });
  const bucketName = 'local-private-objects';

  const resolveSafeFilePath = (objectPath: string): string => {
    const resolved = path.resolve(resolvedBase, objectPath);
    if (!resolved.startsWith(resolvedBase + path.sep)) {
      throw new Error('Blocked unsafe object storage path.');
    }
    return resolved;
  };

  return {
    backend: 'local-private',
    bucketName,
    async putPrivateObject({ companyId, invoiceId, safeFileName, buffer }) {
      const objectPath = buildObjectPath(companyId, invoiceId, safeFileName);
      const target = resolveSafeFilePath(objectPath);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, buffer, { mode: 0o600 });
      return { bucket: bucketName, objectPath };
    },
    async getPrivateObject(ref) {
      const target = resolveSafeFilePath(ref.objectPath);
      if (!fs.existsSync(target)) {
        throw new Error('Stored invoice file not found.');
      }
      return fs.readFileSync(target);
    },
    async hasPrivateObject(ref) {
      try {
        const target = resolveSafeFilePath(ref.objectPath);
        return fs.existsSync(target);
      } catch {
        return false;
      }
    },
    async deletePrivateObject(ref) {
      try {
        const target = resolveSafeFilePath(ref.objectPath);
        if (fs.existsSync(target)) {
          fs.unlinkSync(target);
        }
      } catch {
        // Ignore cleanup errors on already-missing local files
      }
    },
  };
}

export function createPrivateObjectStore(options?: {
  localDir?: string;
  forceLocal?: boolean;
}): PrivateObjectStore {
  if (!options?.forceLocal && isGcsBucketConfigured()) {
    return createGcsPrivateStore(process.env.GCS_BUCKET_NAME!.trim());
  }
  return createLocalPrivateStore(options?.localDir);
}
