import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

/* ================================================================
   Tour do painel: destaca um elemento por vez e explica para que serve.

   Cada passo: { alvo, titulo, texto, antes }
     alvo   valor de data-tour do elemento; sem alvo (ou se ele não estiver
            visível, como o submenu no celular), o cartão fica no centro
     antes  chamado ao entrar no passo, para abrir a aba certa
   ================================================================ */

const FOLGA = 6; // respiro entre o elemento e a borda do destaque
const MARGEM = 12; // distância mínima do cartão até a borda da janela

function medir(alvo) {
  const el = alvo && document.querySelector(`[data-tour="${alvo}"]`);
  const r = el?.getBoundingClientRect();
  if (!r || !r.width || !r.height) return null;
  // Elemento mais alto que a janela: destaca só a parte visível.
  const top = Math.max(r.top - FOLGA, 4);
  const left = Math.max(r.left - FOLGA, 4);
  const bottom = Math.min(r.bottom + FOLGA, window.innerHeight - 4);
  const right = Math.min(r.right + FOLGA, window.innerWidth - 4);
  if (bottom <= top || right <= left) return null;
  return { top, left, width: right - left, height: bottom - top };
}

/** Ao lado, embaixo ou em cima do destaque, onde couber; senão, no centro. */
function posicionar(caixa, w, h) {
  const W = window.innerWidth;
  const H = window.innerHeight;
  const prender = (v, max) => Math.max(MARGEM, Math.min(v, max - MARGEM));
  const centro = { left: Math.max(MARGEM, (W - w) / 2), top: Math.max(MARGEM, (H - h) / 2) };
  if (!caixa) return centro;
  const direita = caixa.left + caixa.width;
  const base = caixa.top + caixa.height;
  const left = prender(caixa.left, W - w);
  const top = prender(caixa.top, H - h);
  if (direita + MARGEM * 2 + w <= W) return { left: direita + MARGEM, top };
  if (base + MARGEM * 2 + h <= H) return { left, top: base + MARGEM };
  if (caixa.top - MARGEM * 2 - h >= 0) return { left, top: caixa.top - MARGEM - h };
  if (caixa.left - MARGEM * 2 - w >= 0) return { left: caixa.left - MARGEM - w, top };
  return centro;
}

export function Tour({ passos, onFechar }) {
  const [i, setI] = useState(0);
  const [caixa, setCaixa] = useState(null);
  const [pos, setPos] = useState(null);
  const cartao = useRef(null);
  const principal = useRef(null);
  const passo = passos[i];
  const ultimo = i === passos.length - 1;

  const voltar = () => setI((n) => Math.max(0, n - 1));
  const avancar = () => (ultimo ? onFechar() : setI((n) => n + 1));

  // Acompanha o elemento a cada quadro: ele muda de lugar com rolagem, com a
  // troca de aba e quando os dados chegam da API.
  useLayoutEffect(() => {
    passo.antes?.();
    let quadro;
    let rolou = false;
    let anterior = '';
    const seguir = () => {
      const el = passo.alvo && document.querySelector(`[data-tour="${passo.alvo}"]`);
      if (el && !rolou) {
        el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        rolou = true;
      }
      const c = medir(passo.alvo);
      const p = posicionar(c, cartao.current.offsetWidth, cartao.current.offsetHeight);
      const agora = JSON.stringify([c, p]);
      if (agora !== anterior) {
        anterior = agora;
        setCaixa(c);
        setPos(p);
      }
      quadro = requestAnimationFrame(seguir);
    };
    seguir();
    return () => cancelAnimationFrame(quadro);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [i]);

  useEffect(() => {
    principal.current?.focus({ preventScroll: true });
  }, [i]);

  // Ao fechar, o foco volta para onde estava.
  useEffect(() => {
    const antes = document.activeElement;
    return () => antes?.focus?.({ preventScroll: true });
  }, []);

  function aoTeclar(e) {
    if (e.key === 'Escape') onFechar();
    else if (e.key === 'ArrowRight') avancar();
    else if (e.key === 'ArrowLeft') voltar();
    else if (e.key === 'Tab') {
      // O painel atrás está coberto: o Tab circula só dentro do cartão.
      const botoes = [...cartao.current.querySelectorAll('button')];
      const atual = botoes.indexOf(document.activeElement);
      const proximo = (atual + (e.shiftKey ? -1 : 1) + botoes.length) % botoes.length;
      e.preventDefault();
      botoes[proximo].focus();
    }
  }

  return createPortal(
    <div className={`tour ${caixa ? '' : 'sem-alvo'}`} onKeyDown={aoTeclar}>
      {caixa && <div className="tour-foco" style={caixa} />}
      <div
        className="tour-cartao"
        ref={cartao}
        role="dialog"
        aria-modal="true"
        aria-labelledby="tour-titulo"
        aria-describedby="tour-texto"
        // opacity, e não visibility: elemento invisível não aceita o foco inicial
        style={pos || { opacity: 0 }}
      >
        <span className="tour-conta">{i + 1} de {passos.length}</span>
        <h3 id="tour-titulo">{passo.titulo}</h3>
        <p id="tour-texto">{passo.texto}</p>
        <div className="tour-acoes">
          {!ultimo && <button className="link" onClick={onFechar}>Pular tour</button>}
          <span />
          {i > 0 && <button className="btn-ghost btn-sm" onClick={voltar}>Voltar</button>}
          <button className="btn-primary btn-sm" ref={principal} onClick={avancar}>
            {ultimo ? 'Concluir' : i === 0 ? 'Começar' : 'Próximo'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
