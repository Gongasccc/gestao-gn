// Chaves que ligam a app a serviços externos. São públicas por natureza (vão para o browser),
// por isso podem ficar aqui no repositório. Enquanto estiverem vazias, a app mostra "não configurado"
// nas Definições em vez de dar erro.
//
// 1. vapidKey — notificações push com a app fechada.
//    Firebase Console > projeto gestao-gn > ⚙ Definições do projeto > Cloud Messaging >
//    "Configuração da Web" > Certificados push da Web > "Gerar par de chaves" e copia a chave (começa por "B…").
//    Para o envio funcionar falta também o segredo FIREBASE_SERVICE_ACCOUNT no GitHub (ver README > Notificações push).
//
// 2. googleClientId — sincronizar o Calendário com o Google Calendar.
//    Google Cloud Console (projeto gestao-gn) > APIs e serviços > ativar "Google Calendar API" >
//    Credenciais > Criar ID de cliente OAuth > Aplicação Web, com origem JavaScript autorizada
//    https://gongasccc.github.io . Copia o ID (termina em ".apps.googleusercontent.com").
export const CONFIG = {
  vapidKey: 'BOPYxQNWq0k4QacwWpX6HW2uJaYAlpqFjJBZdU6c3SoQWCcHlnXe8OaPERQCoHW9EtFZGbyma9Ge446QA8b-0Go',
  googleClientId: '443510448711-etiksdje1rimrgb8j1qo3iuh0jg2dqa3.apps.googleusercontent.com',
};
