import { useEffect, useRef, useState } from 'react';
import { inventarioService } from './inventarioService';
import type { PresencaInventario } from '../types/inventario';

export function usePresencaInventario(empresaId: string | undefined, inventarioId: string | null) {
  const [sessao] = useState(() => crypto.randomUUID());
  const [online, setOnline] = useState<PresencaInventario[] | null>(null);
  const fila = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    if (!empresaId) return;
    const requisicoes = fila;
    return () => {
      requisicoes.current = requisicoes.current.then(async () => {
        await inventarioService.registrarPresenca(sessao, null, true);
      }).catch(() => { /* a presença expira sem novos sinais */ });
    };
  }, [empresaId, sessao]);

  useEffect(() => {
    if (!empresaId) return;
    let ativo = true;
    let enviando = false;
    const atualizar = () => {
      if (enviando) return;
      enviando = true;
      fila.current = fila.current.then(async () => {
        if (!ativo) return;
        try {
          const presencas = await inventarioService.registrarPresenca(sessao, inventarioId);
          if (ativo) setOnline(presencas);
        } catch {
          if (ativo) setOnline(null);
        }
      }).finally(() => { enviando = false; });
    };

    atualizar();
    const timer = window.setInterval(atualizar, 15000);
    return () => {
      ativo = false;
      window.clearInterval(timer);
    };
  }, [empresaId, inventarioId, sessao]);

  return { sessao, online };
}
