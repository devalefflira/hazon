import { createClient } from '@supabase/supabase-js';

// Configuração vem do arquivo .env (VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY).
// Projeto Supabase na nuvem: login via Supabase Auth e acesso aos dados via PostgREST com RLS.
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

if (!supabaseUrl || !supabaseAnonKey) {
  throw new Error('VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY não estão definidas no arquivo .env.');
}

// Base da API, mantida exportada por compatibilidade com módulos que a importam
export const apiBaseUrl = supabaseUrl.replace(/\/+$/, '');
const chavePublica = supabaseAnonKey;

// Sem sessão, as requisições seguem com a chave anon (papel anon).
// Com sessão do Supabase Auth, o supabase-js envia o JWT do usuário (papel authenticated) automaticamente.
export const supabaseAuth = createClient(apiBaseUrl, chavePublica, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: false,
  },
});

// Os services existentes usam este cliente após a inicialização da empresa.
// A troca de empresa abre outro documento e nunca altera o contexto de um service em curso.
export let supabase = supabaseAuth;

export function criarClienteDaEmpresa(usuarioId: string, empresaId: string) {
  return createClient(apiBaseUrl, chavePublica, {
    global: { headers: { 'x-hazon-empresa': empresaId } },
    accessToken: async () => {
      const { data, error } = await supabaseAuth.auth.getSession();
      if (error) throw error;
      if (data.session?.user.id !== usuarioId) {
        throw new Error('A sessão deste contexto de empresa foi encerrada.');
      }
      return data.session.access_token;
    },
  });
}

export function ativarClienteDaEmpresa(cliente: typeof supabaseAuth) {
  supabase = cliente;
}
