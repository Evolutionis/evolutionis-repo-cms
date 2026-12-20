import { useEffect, useMemo, useRef, useState } from 'react';
import { MousePointerClick, Plus, X } from 'lucide-react';
import { contarNoTexto, nomeValido, slugNome } from './util';

/* ================================================================
   Texto do contrato com seleção: o operador seleciona com o mouse (ou o
   dedo) um trecho que a detecção não achou e transforma em campo.

   Não tem lógica nova no backend: o trecho selecionado vira um "campo
   digitado" (texto exato + nome), a mesma troca que já existia. Assim o que
   se seleciona aqui e o que se digita à mão seguem uma regra só.
   ================================================================ */

function escaparRegex(t) {
  return t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Palavras que não servem de nome: "Próximo reajuste dar-se-á em janeiro" → proximo_reajuste.
const PALAVRAS_VAZIAS = /^(que|para|com|dos|das|nos|nas|aos|pelo|pela|uma|sera|ser|dar|deve|devera|sobre|partir|conforme|ate|apos)$/i;

/** Palavras antes do trecho viram o nome sugerido ("REAJUSTE: janeiro/2024" → reajuste). */
function nomePeloContexto(antes, trecho) {
  const palavras = antes
    .replace(/\d[\d./-]*/g, ' ')
    .split(/[^A-Za-zÀ-ú]+/)
    .filter((p) => p.length >= 3 && !PALAVRAS_VAZIAS.test(p.normalize('NFD').replace(/[\u0300-\u036f]/g, '')))
    .slice(-3);
  const peloContexto = slugNome(palavras.join(' '));
  if (peloContexto) return peloContexto;
  // sem rótulo antes: um trecho curto com letras dá um nome razoável sozinho
  return /\p{L}/u.test(trecho) && trecho.split(/\s+/).length <= 4 ? slugNome(trecho) : '';
}

/**
 * paragrafos: texto do contrato, um item por parágrafo (vem da análise).
 * marcas: [{ texto, nome, ignorarCaixa }] — o que já vai virar campo, para destacar.
 * candidatos: valores detectados; selecionar um deles só o marca na lista.
 */
export function TextoDoContrato({ paragrafos, marcas, candidatos, nomesUsados, onAdicionar, onMarcarCandidato }) {
  const caixa = useRef(null);
  const inputNome = useRef(null);
  const [selecao, setSelecao] = useState(null); // { texto, nome, erro }

  // selectionchange cobre mouse, teclado e toque. A última seleção válida
  // fica guardada: ao clicar no campo de nome a seleção do documento some.
  useEffect(() => {
    function aoSelecionar() {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed || !caixa.current) return;
      const range = sel.getRangeAt(0);
      if (!caixa.current.contains(range.commonAncestorContainer)) return;

      const bruto = sel.toString();
      const texto = bruto.replace(/\s+/g, ' ').trim();
      if (!texto) return;

      const pIni = range.startContainer.parentElement?.closest('[data-p]');
      const pFim = range.endContainer.parentElement?.closest('[data-p]');
      if (!pIni || pIni !== pFim || /\n/.test(bruto.trim())) {
        setSelecao({ texto, nome: '', erro: 'Selecione dentro de um parágrafo só.' });
        return;
      }
      if (texto.length < 3) {
        setSelecao({ texto, nome: '', erro: 'Selecione pelo menos 3 caracteres.' });
        return;
      }

      // texto antes da seleção no mesmo parágrafo, para sugerir o nome
      const antes = document.createRange();
      antes.setStart(pIni, 0);
      antes.setEnd(range.startContainer, range.startOffset);
      const sugestao = nomePeloContexto(antes.toString().slice(-60), texto);
      let nome = sugestao;
      for (let n = 2; nome && nomesUsados.has(nome); n++) nome = `${sugestao}_${n}`;
      setSelecao({ texto, nome, erro: '' });
    }
    document.addEventListener('selectionchange', aoSelecionar);
    return () => document.removeEventListener('selectionchange', aoSelecionar);
  }, [nomesUsados]);

  // Destaque do que já vai virar campo. Os mais longos primeiro, para o
  // "R$ 35.122,32 (Trinta e cinco mil…)" não ser cortado pelo valor sozinho.
  const regex = useMemo(() => {
    const termos = marcas.filter((m) => m.texto.trim().length >= 3).sort((a, b) => b.texto.length - a.texto.length);
    if (!termos.length) return null;
    return new RegExp(`(${termos.map((m) => escaparRegex(m.texto.trim())).join('|')})`, 'giu');
  }, [marcas]);


  const nomeDoTrecho = (trecho) => {
    const t = trecho.toLocaleLowerCase('pt-BR');
    return marcas.find((m) => m.texto.trim().toLocaleLowerCase('pt-BR') === t)?.nome;
  };

  const ocorrencias = selecao && !selecao.erro ? contarNoTexto(paragrafos, selecao.texto) : 0;
  const jaEhCampo = selecao && !selecao.erro ? nomeDoTrecho(selecao.texto) : null;
  const candidato = selecao && !selecao.erro
    ? candidatos.find((c) => [c.valor, c.valor.replace(/^R\$\s?/, ''), ...c.variantes.map((v) => v.trecho)].includes(selecao.texto))
    : null;
  const nomeOk = selecao && nomeValido(selecao.nome || '') && !nomesUsados.has(selecao.nome);

  function limpar() {
    setSelecao(null);
    window.getSelection()?.removeAllRanges();
  }

  function adicionar() {
    if (candidato) {
      onMarcarCandidato(candidato.id);
      limpar();
      return;
    }
    if (!nomeOk) {
      inputNome.current?.focus();
      return;
    }
    onAdicionar({ texto: selecao.texto, nome: selecao.nome });
    limpar();
  }

  return (
    <div className="texto-contrato">
      <div className={`selecao-barra ${selecao ? 'ativa' : ''}`}>
        {!selecao && (
          <span className="hint" style={{ marginTop: 0 }}>
            <MousePointerClick size={14} /> Selecione no texto abaixo o que muda de um cliente para outro.
          </span>
        )}
        {selecao?.erro && (
          <>
            <span className="selecao-erro">{selecao.erro}</span>
            <button className="icon-act" onClick={limpar} aria-label="Cancelar seleção"><X size={15} /></button>
          </>
        )}
        {selecao && !selecao.erro && (
          <>
            <span className="selecao-texto" title={selecao.texto}>
              «{selecao.texto}» <span className="hint">· aparece {ocorrencias}x</span>
            </span>
            {jaEhCampo ? (
              <span className="hint" style={{ marginTop: 0 }}>Já é o campo <b>{`{{${jaEhCampo}}}`}</b>.</span>
            ) : candidato ? (
              <span className="hint" style={{ marginTop: 0 }}>Esse valor já foi detectado na lista acima.</span>
            ) : (
              <input
                ref={inputNome}
                className="campo-nome"
                value={selecao.nome}
                onChange={(e) => setSelecao((s) => ({ ...s, nome: e.target.value }))}
                onKeyDown={(e) => e.key === 'Enter' && adicionar()}
                placeholder="nome do campo"
                aria-label="Nome do campo"
              />
            )}
            {!jaEhCampo && (
              <button className="btn-primary btn-sm" onClick={adicionar} disabled={!candidato && !nomeOk}>
                <Plus size={14} /> {candidato ? 'Marcar na lista' : 'Transformar em campo'}
              </button>
            )}
            <button className="icon-act" onClick={limpar} aria-label="Cancelar seleção"><X size={15} /></button>
            {!jaEhCampo && !candidato && selecao.nome && !nomeOk && (
              <span className="selecao-erro selecao-dica">
                {nomesUsados.has(selecao.nome) ? 'Esse nome já está em uso.' : 'Use minúsculas, números e _ (ex: proximo_reajuste).'}
              </span>
            )}
          </>
        )}
      </div>

      <div className="texto-contrato-corpo" ref={caixa}>
        {paragrafos.map((p, i) => (
          <p key={i} data-p={i}>
            {regex
              ? p.split(regex).map((parte, j) =>
                  j % 2 === 1 ? (
                    <mark key={j} title={`{{${nomeDoTrecho(parte) || '?'}}}`}>{parte}</mark>
                  ) : (
                    parte
                  ),
                )
              : p}
          </p>
        ))}
      </div>
    </div>
  );
}
