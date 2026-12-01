import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { nativePushService } from '../../services/nativePushService';
import { ativarClienteDaEmpresa, supabaseAuth } from '../supabaseClient';
import { carregarSessaoDoUsuario, salvarUltimaEmpresa } from './carregarSessao';
import type { SessaoCarregada } from './carregarSessao';
import { SessaoContext } from './sessaoContext';
import type { SessaoContextValue } from './sessaoContext';

type EstadoSessao =
  | { status: 'carregando' | 'desconectado' }
  | { status: 'erro'; mensagem: string }
  | { status: 'pronto'; sessao: SessaoCarregada };

export function SessaoProvider({ children }: { children: ReactNode }) {
  const [estado, setEstado] = useState<EstadoSessao>({ status: 'carregando' });
  const sessao = estado.status === 'pronto' ? estado.sessao : null;
  const usuarioId = sessao?.usuario.id;

  useEffect(() => {
    let ativo = true;
    let usuarioSolicitado: string | null | undefined;
    let tarefa: number | undefined;

    const carregar = async (id: string, novoLogin: boolean) => {
      try {
        const resultado = await carregarSessaoDoUsuario(id);
        if (!ativo || id !== usuarioSolicitado) return;
        if (resultado) {
          if (resultado.clienteEmpresa) ativarClienteDaEmpresa(resultado.clienteEmpresa);
          setEstado({ status: 'pronto', sessao: resultado });
          if (novoLogin && resultado.empresaAtiva) {
            void nativePushService.solicitarPermissaoESalvar(id);
          }
        } else {
          setEstado({ status: 'erro', mensagem: 'Esta conta não tem cadastro no Hazon. Fale com o administrador.' });
        }
      } catch (erro) {
        if (!ativo || id !== usuarioSolicitado) return;
        console.error('Erro ao carregar a sessão do Hazon:', erro);
        setEstado({ status: 'erro', mensagem: 'Não foi possível carregar suas empresas e permissões. Tente novamente.' });
      }
    };

    const { data: { subscription } } = supabaseAuth.auth.onAuthStateChange((evento, novaSessao) => {
      const id = novaSessao?.user.id ?? null;
      if (!ativo || id === usuarioSolicitado) return;

      window.clearTimeout(tarefa);
      const usuarioAnterior = usuarioSolicitado;
      usuarioSolicitado = id;

      if (usuarioAnterior) {
        setEstado({ status: 'carregando' });
        window.location.reload();
      } else if (id) {
        setEstado({ status: 'carregando' });
        // Executa as consultas depois de o callback de autenticação retornar.
        tarefa = window.setTimeout(() => void carregar(id, evento === 'SIGNED_IN'), 0);
      } else {
        setEstado({ status: 'desconectado' });
      }
    });

    return () => {
      ativo = false;
      window.clearTimeout(tarefa);
      subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (usuarioId) void nativePushService.registrarServiceWorker();
  }, [usuarioId]);

  const trocarEmpresa = useCallback((empresaId: string): boolean => {
    if (!sessao?.empresas.some((empresa) => empresa.id === empresaId)) return false;
    if (sessao.empresaAtiva?.id === empresaId) return true;
    if (!salvarUltimaEmpresa(sessao.usuario.id, empresaId)) return false;

    window.location.replace('/home');
    return true;
  }, [sessao]);

  const sair = useCallback(async () => {
    if (usuarioId) await nativePushService.desinscrever(usuarioId);
    const { error } = await supabaseAuth.auth.signOut();
    if (error) throw error;
  }, [usuarioId]);

  const valor: SessaoContextValue = useMemo(() => ({
    usuario: sessao?.usuario ?? null,
    empresas: sessao?.empresas ?? [],
    empresaAtiva: sessao?.empresaAtiva ?? null,
    permissoes: sessao?.permissoes ?? [],
    carregando: estado.status === 'carregando',
    erro: estado.status === 'erro' ? estado.mensagem : null,
    trocarEmpresa,
    sair,
  }), [sessao, estado, trocarEmpresa, sair]);

  return <SessaoContext.Provider value={valor}>{children}</SessaoContext.Provider>;
}
