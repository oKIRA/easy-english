# Publicação no Firebase Hosting — Easy English

A aplicação está configurada para o projeto Firebase `project-0b7fa24f-789e-42eb-980`.

## Publicar somente o site

```powershell
npm run build
firebase deploy --only hosting --project project-0b7fa24f-789e-42eb-980
```

O endereço será:

- https://easyenglish-app.web.app

## Publicar o site e as regras Firebase

Após conferir as regras de Firestore e Storage para os dados existentes no projeto:

```powershell
npm run build
firebase deploy --project project-0b7fa24f-789e-42eb-980
```

## Antes de liberar o login

- Habilite o provedor Google em Firebase Console → Authentication → Sign-in method.
- Adicione `easyenglish-app.web.app`, `project-0b7fa24f-789e-42eb-980.web.app` e
  `project-0b7fa24f-789e-42eb-980.firebaseapp.com` aos domínios autorizados do Authentication.
- Confirme a configuração da tela de consentimento OAuth e, se estiver em modo de teste, inclua as contas de teste.
- As contas do projeto Firebase anterior não são transferidas automaticamente. A migração de dados foi pausada; este destino tem dados Firestore próprios.
