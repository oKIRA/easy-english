import React, { useEffect, useState } from 'react';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { db } from '../../infrastructure/firebase/firebase';
import { errorText } from '../../services/schedulingService';
import { Button } from '../../shared/design-system/Button';
import { Card, CardHeader } from '../../shared/design-system/Card';
import { Input } from '../../shared/design-system/Input';
import { useToast } from '../../shared/design-system/Toast';

const toList = (text: string) => [...new Set(text.split(',').map((item) => item.trim()).filter(Boolean))];

export const TeacherProfileCard: React.FC<{ teacherId: string }> = ({ teacherId }) => {
  const [bio, setBio] = useState('');
  const [specialties, setSpecialties] = useState('');
  const [languages, setLanguages] = useState('');
  // Só libera o botão depois de carregar, para não gravar campos vazios por cima.
  const [isLoaded, setIsLoaded] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const { success, error } = useToast();

  useEffect(() => {
    let active = true;
    getDoc(doc(db, 'teacherProfiles', teacherId)).then((snapshot) => {
      if (!active) return;
      const data = snapshot.data();
      setBio(data?.bio || '');
      setSpecialties((data?.specialties || []).join(', '));
      setLanguages((data?.languages || []).join(', '));
      setIsLoaded(true);
    }).catch((loadError) => error('Não foi possível carregar sua apresentação', errorText(loadError)));
    return () => { active = false; };
  }, [teacherId, error]);

  const handleSave = async (event: React.FormEvent) => {
    event.preventDefault();
    try {
      setIsSaving(true);
      await setDoc(doc(db, 'teacherProfiles', teacherId), {
        teacherId, bio: bio.trim(), specialties: toList(specialties), languages: toList(languages),
        updatedAt: serverTimestamp(),
      }, { merge: true });
      success('Apresentação salva', 'Os alunos já veem o texto novo.');
    } catch (saveError) {
      error('Não foi possível salvar sua apresentação', errorText(saveError));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Card>
      <CardHeader title="Minha apresentação" subtitle="Aparece para os alunos no menu Professores" />
      <form onSubmit={handleSave} className="space-y-4">
        <label className="block text-xs font-semibold text-slate-800">
          Sobre você
          <textarea rows={4} maxLength={2000} value={bio} onChange={(event) => setBio(event.target.value)}
            placeholder="Conte sua experiência e como são suas aulas."
            className="mt-1.5 w-full rounded-xl border border-slate-200 p-3 text-xs font-normal text-slate-900" />
        </label>
        <div className="grid gap-4 md:grid-cols-2">
          <Input label="Especialidades" value={specialties} onChange={(event) => setSpecialties(event.target.value)}
            placeholder="Conversação, Business English" helperText="Separe por vírgula." />
          <Input label="Idiomas das aulas" value={languages} onChange={(event) => setLanguages(event.target.value)}
            placeholder="Português, Inglês" helperText="Separe por vírgula." />
        </div>
        <div className="flex justify-end">
          <Button type="submit" size="sm" isLoading={isSaving} disabled={!isLoaded}>Salvar apresentação</Button>
        </div>
      </form>
    </Card>
  );
};
