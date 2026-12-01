import { Building2 } from 'lucide-react';
import { useLocation } from 'react-router-dom';
import { useSessao } from '../../lib/sessao/useSessao';
import { useToast } from '../ui/useToast';

export function SeletorEmpresa() {
  const { empresas, empresaAtiva, trocarEmpresa } = useSessao();
  const { mostrarAviso } = useToast();
  const { pathname } = useLocation();

  if (!empresaAtiva) return null;

  const selecionar = (empresaId: string) => {
    if (empresaId === empresaAtiva.id) return;
    if (pathname !== '/home' &&
        !window.confirm('Trocar de empresa e voltar ao início? Alterações não salvas serão descartadas.')) return;

    if (!trocarEmpresa(empresaId)) {
      mostrarAviso('Não foi possível guardar a empresa selecionada neste navegador.', 'aviso');
    }
  };

  return (
    <div className="min-h-11 min-w-0 max-w-full flex items-center gap-2 rounded-xl border border-teal-200/80 bg-teal-50/70 px-3 text-sm font-bold text-[#09797a] dark:border-teal-800 dark:bg-teal-950/40 dark:text-teal-200">
      <Building2 aria-hidden="true" className="w-4 h-4 shrink-0" />
      {empresas.length > 1 ? (
        <select
          aria-label="Empresa ativa"
          value={empresaAtiva.id}
          onChange={(evento) => selecionar(evento.target.value)}
          className="min-h-11 w-full min-w-0 cursor-pointer bg-transparent focus-visible:outline-[#09797a] dark:[color-scheme:dark]"
        >
          {empresas.map((empresa) => (
            <option key={empresa.id} value={empresa.id}>{empresa.nome_fantasia}</option>
          ))}
        </select>
      ) : (
        <span className="truncate" title={empresaAtiva.nome_fantasia}>{empresaAtiva.nome_fantasia}</span>
      )}
    </div>
  );
}
