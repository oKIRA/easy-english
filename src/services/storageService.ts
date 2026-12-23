import { deleteObject, getDownloadURL, ref, uploadBytesResumable } from 'firebase/storage';
import { auth, storage } from '../infrastructure/firebase/firebase';
import { callable } from './schedulingService';

const authorizeUpload = callable<Record<string, never>, Record<string, never>>('authorizeUpload');

export const fileExtension = (name: string) => name.match(/\.[a-zA-Z0-9]+$/)?.[0].toLowerCase() || '';

/** Envia o arquivo e devolve o link. `remove` desfaz o envio se o registro no banco falhar. */
export async function uploadFile(path: string, file: File, onProgress?: (percent: number) => void) {
  await authorizeUpload({});
  // A autorização vem dentro do token de login, que só muda quando é renovado.
  await auth.currentUser?.getIdToken(true);
  const target = ref(storage, path);
  const task = uploadBytesResumable(target, file, { contentType: file.type });
  task.on('state_changed', ({ bytesTransferred, totalBytes }) =>
    onProgress?.(totalBytes ? Math.floor((bytesTransferred / totalBytes) * 100) : 0));
  await task;
  return {
    url: await getDownloadURL(target),
    remove: () => deleteObject(target).catch((error) => console.warn('Could not remove unused upload:', error)),
  };
}
