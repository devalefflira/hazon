// Arquivo: src/pages/Usuarios/components/CadastroUsuario.tsx
import { useState } from 'react';
import type { FormEvent } from 'react';
import { LISTA_MODULOS_SISTEMA } from '../../Permissoes/services/permissoesService';
import type { EmpresaGestao, PerfilGestao, SalvarUsuario, UsuarioGestao } from '../services/usuariosService';

interface CadastroUsuarioProps {
  usuarioEdicao: UsuarioGestao | null;
  configurandoAcessos: boolean;
  perfis: PerfilGestao[];
  empresas: EmpresaGestao[];
  onSalvar: (dados: SalvarUsuario) => Promise<void>;
  onCancelar: () => void;
}

export default function CadastroUsuario({ usuarioEdicao, configurandoAcessos, perfis, empresas, onSalvar, onCancelar }: CadastroUsuarioProps) {
  const [nome, setNome] = useState(usuarioEdicao?.nome ?? '');
  const [email, setEmail] = useState(usuarioEdicao?.email ?? '');
  const [senha, setSenha] = useState('');
  const [setor, setSetor] = useState(usuarioEdicao?.setor ?? '');
  const [perfilId, setPerfilId] = useState(usuarioEdicao?.perfil_id ?? perfis[0]?.id ?? '');
  const [selecionadas, setSelecionadas] = useState(() => usuarioEdicao?.empresas.map((e) => e.id) ?? []);
  const [empresaPadrao, setEmpresaPadrao] = useState(usuarioEdicao?.empresas.find((e) => e.padrao)?.id ?? '');
  const [empresaModulos, setEmpresaModulos] = useState(usuarioEdicao?.empresas[0]?.id ?? '');
  const [modulosPorEmpresa, setModulosPorEmpresa] = useState<Record<string, string[]>>(
    () => Object.fromEntries(usuarioEdicao?.empresas.map((e) => [e.id, e.modulos]) ?? [])
  );
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');
  const integral = usuarioEdicao?.acesso_integral ?? false;
  const todasMarcadas = empresas.length > 0 && empresas.every((e) => selecionadas.includes(e.id));
  const empresaDosModulos = selecionadas.includes(empresaModulos) ? empresaModulos : (selecionadas[0] ?? '');
  const modulosPermitidos = modulosPorEmpresa[empresaDosModulos] ?? [];

  const selecionarEmpresas = (ids: string[]) => {
    setSelecionadas(ids);
    if (!ids.includes(empresaPadrao)) setEmpresaPadrao('');
  };

  const handleToggleModulo = (modulo: string) => {
    setModulosPorEmpresa((prev) => {
      const modulos = prev[empresaDosModulos] ?? [];
      return { ...prev, [empresaDosModulos]: modulos.includes(modulo)
        ? modulos.filter((m) => m !== modulo)
        : [...modulos, modulo] };
    });
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (salvando) return;
    setErro('');
    setSalvando(true);
    try {
      await onSalvar({
        nome: nome.trim(),
        email: email.trim(),
        setor: setor.trim(),
        perfil_id: perfilId,
        senha: senha || undefined,
        acessos: integral ? null : Object.fromEntries(selecionadas.map((id) => [id, modulosPorEmpresa[id] ?? []])),
        empresa_padrao_id: integral ? null : (empresaPadrao || null),
      });
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Erro ao salvar dados do usuário.');
    } finally {
      setSalvando(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/70 backdrop-blur-sm flex justify-center items-center z-50 p-4 select-none">
      <form onSubmit={handleSubmit} className="w-full max-w-lg bg-white rounded-3xl p-6 shadow-2xl flex flex-col gap-4 max-h-[90vh]">
        <div className="flex justify-between items-center border-b border-gray-100 pb-2">
          <h3 className="text-[#09797a] font-black text-base uppercase">
            {configurandoAcessos ? 'CONFIGURAR PERMISSÕES' : usuarioEdicao ? 'EDITAR USUÁRIO' : 'NOVO USUÁRIO'}
          </h3>
          <button type="button" onClick={onCancelar} disabled={salvando} aria-label="Voltar" className="h-10 px-3 text-[#09797a] font-bold text-xl">←</button>
        </div>

        <div className="overflow-y-auto flex flex-col gap-3 pr-1 flex-1">
          {configurandoAcessos ? (
            <p role="status" className="rounded-xl bg-teal-50 p-3 text-sm text-teal-950">
              <strong>{usuarioEdicao?.nome}</strong> foi cadastrado. Escolha as empresas e os módulos que deseja liberar.
            </p>
          ) : (
            <>
              <div className="flex flex-col gap-1">
                <label className="text-[10px] font-bold text-gray-500 uppercase px-1">Nome Completo</label>
                <input
                  type="text"
                  required
                  value={nome}
                  onChange={(e) => setNome(e.target.value)}
                  className="w-full h-10 text-xs bg-gray-50 border border-gray-200 px-3 rounded-xl font-bold text-gray-800"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="flex flex-col gap-1">
                  <label className="text-[10px] font-bold text-gray-500 uppercase px-1">E-mail</label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full h-10 text-xs bg-gray-50 border border-gray-200 px-3 rounded-xl font-bold text-gray-800"
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <label className="text-[10px] font-bold text-gray-500 uppercase px-1">
                    {usuarioEdicao ? 'Nova Senha (Opcional)' : 'Senha'}
                  </label>
                  <input
                    type="password"
                    required={!usuarioEdicao}
                    minLength={6}
                    value={senha}
                    onChange={(e) => setSenha(e.target.value)}
                    className="w-full h-10 text-xs bg-gray-50 border border-gray-200 px-3 rounded-xl font-bold text-gray-800"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="flex flex-col gap-1">
                  <label className="text-[10px] font-bold text-gray-500 uppercase px-1">Setor</label>
                  <input
                    type="text"
                    required
                    value={setor}
                    onChange={(e) => setSetor(e.target.value)}
                    className="w-full h-10 text-xs bg-gray-50 border border-gray-200 px-3 rounded-xl font-bold text-gray-800"
                  />
                </div>

                {perfis.length > 0 && (
                  <div className="flex flex-col gap-1">
                    <label className="text-[10px] font-bold text-gray-500 uppercase px-1">Perfil do Usuário</label>
                    <select
                      value={perfilId}
                      disabled={integral}
                      onChange={(e) => setPerfilId(e.target.value)}
                      className="w-full h-10 text-xs bg-gray-50 border border-gray-200 px-3 rounded-xl font-bold text-gray-800 uppercase"
                    >
                      {perfis.map((p) => (
                        <option key={p.id} value={p.id}>{p.nome}</option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

            </>
          )}
          {usuarioEdicao && <fieldset disabled={salvando || integral} className="flex flex-col gap-2 border-t border-gray-100 pt-2">
            <legend className="text-[10px] font-black text-gray-500 uppercase">Empresas habilitadas</legend>
            {integral ? (
              <p className="text-xs font-semibold text-[#09797a]">Acesso integral de administrador às empresas do Grupo BV.</p>
            ) : (
              <>
                <label className="flex min-h-11 items-center gap-2 px-2 text-xs font-bold text-[#09797a]">
                  <input type="checkbox" checked={todasMarcadas}
                    onChange={() => selecionarEmpresas(todasMarcadas ? [] : empresas.map((e) => e.id))} />
                  Selecionar todas
                </label>
                {empresas.map((empresa) => (
                  <label key={empresa.id} className="flex min-h-11 items-center gap-2 rounded-xl border border-gray-200 px-3 text-xs font-bold">
                    <input type="checkbox" checked={selecionadas.includes(empresa.id)}
                      onChange={(e) => selecionarEmpresas(e.target.checked
                        ? [...selecionadas, empresa.id]
                        : selecionadas.filter((id) => id !== empresa.id))} />
                    {empresa.nome_fantasia}
                  </label>
                ))}
                {selecionadas.length > 0 && (
                  <label className="flex flex-col gap-1 text-xs font-bold text-gray-600">
                    Empresa padrão
                    <select value={empresaPadrao} onChange={(e) => setEmpresaPadrao(e.target.value)}
                      className="min-h-11 rounded-xl border border-gray-200 bg-gray-50 px-3">
                      <option value="">Sem preferência</option>
                      {empresas.filter((e) => selecionadas.includes(e.id)).map((e) => (
                        <option key={e.id} value={e.id}>{e.nome_fantasia}</option>
                      ))}
                    </select>
                  </label>
                )}
              </>
            )}
          </fieldset>}

          {!integral && empresaDosModulos && (

          <div className="flex flex-col gap-1 pt-2 border-t border-gray-100">
            <span className="text-[10px] font-black text-gray-400 uppercase px-1">Permissões de acesso aos módulos</span>
            <select aria-label="Empresa das permissões de módulos" value={empresaDosModulos}
              onChange={(e) => setEmpresaModulos(e.target.value)}
              className="min-h-11 rounded-xl border border-gray-200 bg-gray-50 px-3 text-xs font-bold">
              {empresas.filter((e) => selecionadas.includes(e.id)).map((e) => (
                <option key={e.id} value={e.id}>{e.nome_fantasia}</option>
              ))}
            </select>
            <div className="grid grid-cols-2 gap-1.5 max-h-36 overflow-y-auto p-1 bg-gray-50 rounded-2xl border border-gray-200">
              {LISTA_MODULOS_SISTEMA.filter((m) => m !== 'Usuarios' && m !== 'Permissoes').map((mod) => {
                const marcado = modulosPermitidos.includes(mod);
                return (
                  <button
                    key={mod}
                    type="button"
                    disabled={salvando}
                    aria-pressed={marcado}
                    onClick={() => handleToggleModulo(mod)}
                    className={`p-2 rounded-xl border text-left text-[11px] font-bold flex justify-between items-center ${
                      marcado ? 'bg-emerald-100 border-emerald-300 text-emerald-900' : 'bg-white border-gray-200 text-gray-400'
                    }`}
                  >
                    <span>{mod}</span>
                    <span>{marcado ? '✓' : ''}</span>
                  </button>
                );
              })}
            </div>
          </div>
          )}
          {erro && <p role="alert" className="rounded-xl bg-red-50 p-3 text-xs text-red-800">{erro}</p>}
        </div>

        <div className="flex gap-2 pt-2 border-t border-gray-100">
          <button
            type="button"
            onClick={onCancelar}
            disabled={salvando}
            className="flex-1 py-3 bg-gray-100 text-gray-600 rounded-2xl text-xs font-bold uppercase"
          >
            {configurandoAcessos ? 'Configurar depois' : 'Cancelar'}
          </button>
          <button
            type="submit"
            disabled={salvando}
            className="flex-1 py-3 bg-[#09797a] hover:bg-[#075f60] text-white rounded-2xl text-xs font-black uppercase shadow-md active:scale-95 transition-all disabled:opacity-40"
          >
            {salvando ? 'Salvando...' : configurandoAcessos ? 'Salvar permissões' : usuarioEdicao ? 'Salvar usuário' : 'Cadastrar usuário'}
          </button>
        </div>
      </form>
    </div>
  );
}
