import { collection, getDocs, query, where } from 'firebase/firestore';
import { db } from '../infrastructure/firebase/firebase';
import { isStudent } from '../shared/roles';
import { User } from '../shared/types';

/** Todos os alunos, inclusive os alunos administradores. Só o administrador pode listar usuários. */
export async function listStudents(): Promise<User[]> {
  const snapshot = await getDocs(query(collection(db, 'users'), where('role', 'in', ['student', 'admin'])));
  return snapshot.docs.map((item) => ({ ...item.data(), uid: item.id } as User)).filter(isStudent);
}
