import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";

const ADMINISTRADOR_ID = "e48a00d8-b17e-4c4d-b3c9-fdc8ba6f6242";
const SENHA_MINIMA = 6;
const UUID = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });
}

const erro = (mensagem: string, status = 400) => json({ error: mensagem }, status);

function dadosUsuario(body: Record<string, unknown>) {
  return {
    nome: typeof body.nome === "string" ? body.nome.trim() : "",
    email: typeof body.email === "string" ? body.email.trim().toLowerCase() : "",
    setor: typeof body.setor === "string" ? body.setor.trim() : "",
    perfil: typeof body.perfil_id === "string" ? body.perfil_id : "",
    senha: typeof body.senha === "string" ? body.senha : "",
    acessos: body.acessos ?? null,
    padrao: body.empresa_padrao_id ?? null,
  };
}

async function salvarUsuario(
  admin: SupabaseClient, solicitante: SupabaseClient, body: Record<string, unknown>, criar: boolean,
) {
  const dados = dadosUsuario(body);
  if (!dados.nome || !dados.email || !dados.setor || !UUID.test(dados.perfil)) {
    return erro("Preencha nome, e-mail, setor e perfil.");
  }
  if ((criar || dados.senha) && dados.senha.length < SENHA_MINIMA) {
    return erro(`A senha deve ter pelo menos ${SENHA_MINIMA} caracteres.`);
  }

  let usuarioId = typeof body.usuario_id === "string" ? body.usuario_id : "";
  let emailAnterior: string | undefined;
  if (criar) {
    const { data, error } = await admin.auth.admin.createUser({
      email: dados.email,
      password: dados.senha,
      email_confirm: true,
      user_metadata: { nome: dados.nome },
    });
    if (error || !data.user) return erro(error?.message ?? "Não foi possível criar a conta.");
    usuarioId = data.user.id;
  } else {
    if (!UUID.test(usuarioId)) return erro("Usuário inválido.");
    const { data, error } = await admin.auth.admin.getUserById(usuarioId);
    if (error || !data.user?.email) return erro(error?.message ?? "Conta do usuário não encontrada.");
    emailAnterior = data.user.email;
    if (emailAnterior.toLowerCase() !== dados.email) {
      const alterado = await admin.auth.admin.updateUserById(usuarioId, { email: dados.email });
      if (alterado.error) return erro(alterado.error.message);
    }
  }

  const { error } = await solicitante.rpc("bv_salvar_usuario", {
    p_usuario: usuarioId, p_nome: dados.nome, p_email: dados.email, p_setor: dados.setor,
    p_perfil: dados.perfil, p_acessos: dados.acessos, p_padrao: dados.padrao, p_criar: criar,
  });
  if (error) {
    const cadastro = await admin.from("usuarios").select("email").eq("id", usuarioId).maybeSingle();
    if (cadastro.error) return erro("Não foi possível confirmar a gravação. Recarregue a lista antes de tentar novamente.", 500);

    if (criar && cadastro.data) return json({ ok: true, usuario_id: usuarioId });
    const gravacaoRejeitada = /^[A-Z0-9]{5}$/.test(error.code) || error.code === "PGRST202";
    if (!gravacaoRejeitada) {
      return erro("O resultado da gravação ficou indeterminado. Confira o cadastro e a conta no Supabase antes de tentar novamente.", 503);
    }
    if (criar) {
      const limpeza = await admin.auth.admin.deleteUser(usuarioId);
      if (limpeza.error) return erro("A conta foi criada no Auth, mas o cadastro do ERP falhou. Verifique a conta no Supabase.", 500);
    } else if (emailAnterior && emailAnterior.toLowerCase() !== dados.email && cadastro.data?.email !== dados.email) {
      const retorno = await admin.auth.admin.updateUserById(usuarioId, { email: emailAnterior });
      if (retorno.error) return erro("O cadastro do ERP falhou e o e-mail do Auth não pôde ser restaurado.", 500);
    }
    return erro(error.message);
  }

  if (!criar && dados.senha) {
    const alterado = await admin.auth.admin.updateUserById(usuarioId, { password: dados.senha });
    if (alterado.error) return erro("O cadastro e os acessos foram salvos, mas a senha não foi alterada. Reabra a edição para tentar novamente.");
  }
  return json({ ok: true, usuario_id: usuarioId });
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return erro("Método não permitido.", 405);

  try {
    const token = req.headers.get("Authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1];
    if (!token) return erro("Não autenticado.", 401);

    const url = Deno.env.get("SUPABASE_URL") ?? "";
    const auth = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false };
    const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "", { auth });
    const verificacao = await admin.auth.getUser(token);
    if (verificacao.error || !verificacao.data.user) return erro("Sessão inválida.", 401);
    if (verificacao.data.user.id !== ADMINISTRADOR_ID) return erro("Acesso exclusivo do administrador do Grupo BV.", 403);

    const solicitante = createClient(url, Deno.env.get("SUPABASE_ANON_KEY") ?? "", {
      auth, global: { headers: { Authorization: `Bearer ${token}` } },
    });
    const permissao = await solicitante.rpc("bv_admin_autorizado");
    if (permissao.error) return erro("Não foi possível confirmar a autorização administrativa.", 500);
    if (permissao.data !== true) return erro("Acesso administrativo obrigatório.", 403);

    const body: unknown = await req.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) return erro("Dados inválidos.");
    const payload = body as Record<string, unknown>;
    if (payload.acao === "criar" || payload.acao === "atualizar") {
      return await salvarUsuario(admin, solicitante, payload, payload.acao === "criar");
    }
    if (payload.acao === "excluir") {
      const id = payload.usuario_id;
      if (typeof id !== "string" || !UUID.test(id)) return erro("Usuário inválido.");
      const exclusao = await solicitante.rpc("bv_excluir_usuario", { p_usuario: id });
      if (exclusao.error) return erro(exclusao.error.message);
      const conta = await admin.auth.admin.deleteUser(id);
      if (conta.error && conta.error.code !== "user_not_found") {
        return erro("O acesso ao ERP foi removido, mas a conta ainda precisa ser excluída no Supabase Auth.", 500);
      }
      return json({ ok: true });
    }

    return json({ error: "Ação inválida.", codigo: "ACAO_INVALIDA" }, 400);
  } catch (error) {
    console.error("Falha na gestão de usuários:", error);
    return erro("Falha inesperada ao gerenciar a conta.", 500);
  }
});
