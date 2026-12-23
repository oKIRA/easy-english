export const UPLOAD_WINDOW = 24 * 3600000;
const FOLDERS = { mediaAssets: 'media', courses: 'course-covers' };

/** Apaga o arquivo enviado junto com o registro. Registros que só têm link não têm arquivo. */
export async function removeFile(bucket, collection, id, data) {
  if (collection === 'studentProgress') {
    await bucket.deleteFiles({ prefix: `dashboard-images/${id}/` });
    return;
  }
  if (!FOLDERS[collection] || !data?.teacherId) return;
  const path = `${FOLDERS[collection]}/${data.teacherId}/${id}`;
  await Promise.all([bucket.file(path).delete({ ignoreNotFound: true }), bucket.deleteFiles({ prefix: `${path}.` })]);
}
