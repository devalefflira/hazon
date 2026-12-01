// src/lib/sessao/sessaoContext.ts
import { createContext } from 'react';

export interface UsuarioLogado {
  id: string;
  nome: string;
  perfil: string;
  setor?: string;
}

export interface EmpresaDisponivel {
  id: string;
  codigo: string;
  nome_fantasia: string;
  padrao: boolean;
}

export interface SessaoContextValue {
  usuario: UsuarioLogado | null;
  empresas: EmpresaDisponivel[];
  empresaAtiva: EmpresaDisponivel | null;
  permissoes: string[];
  carregando: boolean;
  erro: string | null;
  trocarEmpresa: (empresaId: string) => boolean;
  sair: () => Promise<void>;
}

export const SessaoContext = createContext<SessaoContextValue | null>(null);
