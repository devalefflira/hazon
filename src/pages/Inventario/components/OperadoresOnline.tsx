import { Users } from 'lucide-react';
import type { PresencaInventario } from '../types/inventario';

export default function OperadoresOnline({ online }: { online: PresencaInventario[] | null }) {
  const usuarios = new Map<string, { nome: string; coletas: Set<string> }>();
  for (const presenca of online ?? []) {
    const usuario = usuarios.get(presenca.usuario_id) ?? { nome: presenca.nome, coletas: new Set() };
    if (presenca.codigo_coleta) usuario.coletas.add(presenca.codigo_coleta);
    usuarios.set(presenca.usuario_id, usuario);
  }

  return (
    <details className="rounded-2xl border border-slate-200 bg-white px-3 py-2">
      <summary className="cursor-pointer rounded-lg p-2 text-sm font-bold text-slate-900">
        <Users size={17} aria-hidden="true" className="mr-2 inline text-[#09797a]" />
        Usuários online no Inventário {online && <span className="ml-1 rounded-lg bg-teal-50 px-2 py-1 text-teal-900">{usuarios.size}</span>}
      </summary>
      {online === null ? <p className="px-2 pb-2 text-sm text-slate-600">Presença indisponível no momento.</p>
        : usuarios.size === 0 ? <p className="px-2 pb-2 text-sm text-slate-600">Nenhum usuário online.</p>
        : <ul className="space-y-1 px-2 pb-2">
          {[...usuarios].map(([id, usuario]) => (
            <li key={id} className="flex flex-wrap items-baseline gap-x-2 break-words text-sm">
              <span className="size-2 rounded-full bg-emerald-600" aria-hidden="true" />
              <strong>{usuario.nome}</strong>
              <span className="text-slate-600">{[...usuario.coletas].join(', ') || 'No módulo'}</span>
            </li>
          ))}
        </ul>}
    </details>
  );
}
