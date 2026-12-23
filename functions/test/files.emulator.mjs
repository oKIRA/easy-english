import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { deleteObject, ref, uploadBytes } from 'firebase/storage';
import { removeFile } from '../src/files.js';

let env;
before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-easy-english', storage: { rules: readFileSync(new URL('../../storage.rules', import.meta.url), 'utf8') },
  });
});
after(() => env.cleanup());

const as = (uid, claims) => env.authenticatedContext(uid, claims).storage('gs://demo-easy-english.appspot.com');
const send = (storage, path, contentType, size = 10) => uploadBytes(ref(storage, path), new Uint8Array(size), { contentType });

test('só quem recebeu a autorização de professor envia, e só para a própria pasta', async () => {
  const teacher = as('t', { uploadUntil: Date.now() + 60000 });
  const mb6 = 6 * 1024 * 1024;
  await assertSucceeds(send(teacher, 'media/t/v.mp4', 'video/mp4', mb6));
  await assertSucceeds(send(teacher, 'course-covers/t/c.png', 'image/png'));
  await assertSucceeds(deleteObject(ref(teacher, 'media/t/v.mp4')));
  await assertFails(send(teacher, 'media/outro/v.mp4', 'video/mp4'));
  await assertFails(send(teacher, 'media/t/v.html', 'text/html'));
  await assertFails(send(teacher, 'course-covers/t/c.png', 'image/png', mb6));
  await assertFails(send(teacher, 'solto.png', 'image/png'));
  await assertFails(send(as('t'), 'media/t/v.mp4', 'video/mp4'));
  await assertFails(send(as('t', { uploadUntil: Date.now() - 1 }), 'media/t/v.mp4', 'video/mp4'));
});

test('excluir o registro apaga só o arquivo dele', async () => {
  const removed = [];
  const bucket = {
    file: (path) => ({ delete: async () => { removed.push(path); } }),
    deleteFiles: async ({ prefix }) => { removed.push(prefix); },
  };
  await removeFile(bucket, 'mediaAssets', 'm1', { teacherId: 't' });
  await removeFile(bucket, 'courses', 'c1', { teacherId: 't' });
  await removeFile(bucket, 'lessons', 'l1', { teacherId: 't' });
  await removeFile(bucket, 'courses', 'c1', {});
  assert.deepEqual(removed, ['media/t/m1', 'media/t/m1.', 'course-covers/t/c1', 'course-covers/t/c1.']);
});
