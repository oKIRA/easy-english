import { deleteObject, getDownloadURL, ref, uploadBytes, uploadBytesResumable } from 'firebase/storage';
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

export type DashboardImage = 'cover' | 'icon';
const dashboardImage = (studentId: string, slot: DashboardImage) => ref(storage, `dashboard-images/${studentId}/${slot}`);

/** Reduz a foto antes de enviar: carrega rápido e não leva junto dados como o local onde foi tirada. */
async function shrink(file: File, slot: DashboardImage): Promise<Blob> {
  const image = await createImageBitmap(file).catch(() => {
    throw new Error('Não consegui abrir essa imagem. Use um arquivo JPG, PNG ou WebP.');
  });
  const isIcon = slot === 'icon';
  const scale = isIcon ? 256 / Math.min(image.width, image.height) : Math.min(1, 1600 / Math.max(image.width, image.height));
  const canvas = document.createElement('canvas');
  const width = Math.max(1, Math.round(image.width * scale));
  const height = Math.max(1, Math.round(image.height * scale));
  // O ícone é um quadrado com o centro da imagem.
  canvas.width = isIcon ? 256 : width;
  canvas.height = isIcon ? 256 : height;
  const context = canvas.getContext('2d')!;
  if (!isIcon) {
    // JPEG não tem transparência: sem o fundo branco ela viraria preto.
    context.fillStyle = '#fff';
    context.fillRect(0, 0, width, height);
  }
  context.drawImage(image, (canvas.width - width) / 2, (canvas.height - height) / 2, width, height);
  image.close();
  return new Promise((resolve, reject) => canvas.toBlob(
    (blob) => (blob ? resolve(blob) : reject(new Error('Não consegui preparar essa imagem.'))),
    isIcon ? 'image/png' : 'image/jpeg', 0.85,
  ));
}

export async function uploadDashboardImage(studentId: string, slot: DashboardImage, file: File): Promise<string> {
  const blob = await shrink(file, slot);
  const target = dashboardImage(studentId, slot);
  await uploadBytes(target, blob, { contentType: blob.type });
  return getDownloadURL(target);
}

export const removeDashboardImage = (studentId: string, slot: DashboardImage) => deleteObject(dashboardImage(studentId, slot))
  .catch((error) => console.warn('Could not remove dashboard image:', error));
