import { getFunctions, httpsCallable } from 'firebase/functions';
import { app } from '../infrastructure/firebase/firebase';

const functions = getFunctions(app, 'us-west1');

/** keepAccount: apaga os dados, mas mantém o perfil e o login. */
export async function deleteUser(input: { userId: string; keepAccount: boolean }): Promise<number> {
  return (await httpsCallable<typeof input, { deleted: number }>(functions, 'adminDeleteUser')(input)).data.deleted;
}

export async function deleteRecord(input: { collection: string; id: string }): Promise<number> {
  return (await httpsCallable<typeof input, { deleted: number }>(functions, 'adminDeleteRecord')(input)).data.deleted;
}
