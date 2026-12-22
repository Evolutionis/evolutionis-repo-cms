import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, CheckCircle2, FileDown, FileText, Plus, Trash2 } from 'lucide-react';
import { api } from '../../lib/api';
import { FORMATOS, erroDeFormato, formatarMoeda, lerMoeda, mascarar, moedaPorExtenso } from './util';

/* ================================================================
   Preencher um contrato a partir do modelo em branco do serviço.
   O formulário sai dos campos do modelo; extenso, totais e maiúsculas são
   calculados pelo backend na hora de gerar — aqui só aparecem de prévia.
   ================================================================ */

function itemVazio(itens) {
  return Object.fromEntries((itens || []).map((i) => [i.nome, '']));
}

function vazio(campos) {
  return Object.fromEntries(campos.map((c) => [c.nome, c.tipo === 'lista' ? [itemVazio(c.itens)] : '']));
}

function preenchido(v) {
  return v !== undefined && v !== null && String(v).trim() !== '';
}

/** Primeiro texto que parece nome do cliente, para sugerir o nome do contrato na lista. */
function sugerirTitulo(campos, dados) {
  const nomeCliente = campos.find((c) => c.tipo === 'texto' && /razao|cliente|contratante|empresa/.test(c.nome));
  const numero = campos.find((c) => c.tipo === 'texto' && /numero|contrato_n/.test(c.nome));
  return [dados[nomeCliente?.nome], dados[numero?.nome]].filter(preenchido).join(' — ');
}

export function PreencherContrato({ modeloId, showToast, onVoltar }) {
  const [modelo, setModelo] = useState(null);
  const [dados, setDados] = useState({});
  const [titulo, setTitulo] = useState('');
  const [tituloMexido, setTituloMexido] = useState(false);
  const [gerando, setGerando] = useState(false);
  const [gerado, setGerado] = useState(null);
  const [baixando, setBaixando] = useState(null);

  useEffect(() => {
    let vivo = true;
    api
      .obterModelo(modeloId)
      .then((m) => {
        if (!vivo) return;
        setModelo(m);
        setDados(vazio(m.campos));
      })
      .catch((e) => {
        showToast(e.message, 'err');
        onVoltar();
      });
    return () => {
      vivo = false;
    };
    // Só o modelo decide recarregar: se dependesse dos callbacks, qualquer
    // toast do painel recriaria o formulário e apagaria o que foi digitado.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modeloId]);

  const tituloFinal = tituloMexido ? titulo : modelo ? sugerirTitulo(modelo.campos, dados) : '';

  // Faltando: conta campo vazio, inclusive dentro dos itens de lista.
  const faltando = useMemo(() => {
    if (!modelo) return 0;
    let n = 0;
    for (const c of modelo.campos) {
      if (c.tipo === 'lista') {
        for (const item of dados[c.nome] || []) n += c.itens.filter((i) => !preenchido(item[i.nome])).length;
      } else if (!preenchido(dados[c.nome])) n++;
    }
    return n;
  }, [modelo, dados]);

  // CPF/CNPJ/CEP… preenchidos mas inválidos: bloqueiam o gerar como os vazios.
  const invalidos = useMemo(() => {
    if (!modelo) return [];
    const out = [];
    for (const c of modelo.campos) {
      if (c.tipo === 'lista') {
        (dados[c.nome] || []).forEach((item, i) => {
          for (const sub of c.itens) {
            if (erroDeFormato(sub.formato, item[sub.nome])) out.push(`${c.rotulo} ${i + 1}: ${sub.rotulo}`);
          }
        });
      } else if (erroDeFormato(c.formato, dados[c.nome])) out.push(c.rotulo);
    }
    return out;
  }, [modelo, dados]);

  // Prévia dos valores: o que mais dá errado num contrato feito à mão.
  const valores = useMemo(() => {
    if (!modelo) return [];
    const out = [];
    for (const c of modelo.campos) {
      if (c.tipo === 'moeda') {
        const v = lerMoeda(dados[c.nome]);
        if (v !== null) out.push({ rotulo: c.rotulo, v });
      }
      if (c.tipo === 'lista') {
        for (const sub of c.itens.filter((i) => i.tipo === 'moeda')) {
          const soma = (dados[c.nome] || []).reduce((acc, it) => acc + (lerMoeda(it[sub.nome]) ?? 0), 0);
          out.push({ rotulo: `${c.rotulo}: total de ${sub.rotulo.toLowerCase()}`, v: soma });
        }
      }
    }
    return out;
  }, [modelo, dados]);

  if (!modelo) return <p className="empty">Carregando…</p>;

  const set = (nome, valor) => setDados((d) => ({ ...d, [nome]: valor }));
  const setItem = (lista, i, nome, valor) =>
    setDados((d) => ({ ...d, [lista]: d[lista].map((it, j) => (j === i ? { ...it, [nome]: valor } : it)) }));

  async function gerar() {
    if (faltando > 0) return showToast(`Faltam ${faltando} campos.`, 'err');
    if (invalidos.length) return showToast(`Confira: ${invalidos.join(', ')}.`, 'err');
    if (tituloFinal.trim().length < 2) return showToast('Dê um nome ao contrato para achá-lo na lista.', 'err');
    setGerando(true);
    try {
      const c = await api.gerarContrato(modelo.id, tituloFinal.trim(), dados);
      setGerado(c);
      showToast('Contrato gerado.');
    } catch (e) {
      showToast(e.message, 'err');
    } finally {
      setGerando(false);
    }
  }

  async function baixar(formato) {
    setBaixando(formato);
    try {
      await api.baixarContrato(gerado.id, formato);
    } catch (e) {
      showToast(e.message, 'err');
    } finally {
      setBaixando(null);
    }
  }

  const simples = modelo.campos.filter((c) => c.tipo !== 'lista');
  const listas = modelo.campos.filter((c) => c.tipo === 'lista');

  return (
    <div className="colunas">
      <div className="col-principal contratos" style={{ maxWidth: 780 }}>
        <div className="contratos-volta">
          <button className="link" onClick={onVoltar}><ArrowLeft size={14} /> Contratos</button>
          <h2>Novo contrato <span className="chip">{modelo.servico.nome}</span></h2>
        </div>

        <fieldset className="contratos-form" disabled={!!gerado}>
          <div className="section-card">
            <div className="section-tit">
              <h3>Identificação</h3>
              <p className="hint">Só para achar o contrato na lista. Não entra no documento.</p>
            </div>
            <div className="section-corpo">
              <div className="field">
                <label htmlFor="titulo-contrato">Nome do contrato</label>
                <input
                  id="titulo-contrato"
                  value={tituloFinal}
                  onChange={(e) => { setTitulo(e.target.value); setTituloMexido(true); }}
                  placeholder="ex: Empresa Exemplo — 20.045/26"
                />
              </div>
            </div>
          </div>

          {simples.length > 0 && (
            <div className="section-card">
              <div className="section-tit"><h3>Dados do contrato</h3></div>
              <div className="section-corpo form-grade">
                {simples.map((c) => (
                  <CampoInput key={c.nome} campo={c} valor={dados[c.nome]} onChange={(v) => set(c.nome, v)} />
                ))}
              </div>
            </div>
          )}

          {listas.map((l) => (
            <div className="section-card" key={l.nome}>
              <div className="section-tit">
                <h3>{l.rotulo}</h3>
                <p className="hint">Um item por linha do contrato. Totais e por extenso são calculados.</p>
              </div>
              <div className="section-corpo">
                <div className="lista-itens" style={{ marginTop: 0 }}>
                  {(dados[l.nome] || []).map((item, i) => (
                    <div className="lista-item aberto contrato-item" key={i}>
                      <div className="contrato-item-cab">
                        <span className="chip-mono">{i + 1}</span>
                        <b>{item[l.itens[0]?.nome] || `${l.rotulo} ${i + 1}`}</b>
                        {dados[l.nome].length > 1 && (
                          <button
                            className="icon-act perigo"
                            title="Remover item"
                            onClick={() => set(l.nome, dados[l.nome].filter((_, j) => j !== i))}
                          >
                            <Trash2 size={15} />
                          </button>
                        )}
                      </div>
                      <div className="form-grade">
                        {l.itens.map((sub) => (
                          <CampoInput
                            key={sub.nome}
                            campo={sub}
                            valor={item[sub.nome]}
                            onChange={(v) => setItem(l.nome, i, sub.nome, v)}
                          />
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
                <button className="btn-ghost btn-sm" onClick={() => set(l.nome, [...(dados[l.nome] || []), itemVazio(l.itens)])}>
                  <Plus size={14} /> Adicionar {l.rotulo.toLowerCase().replace(/s$/, '')}
                </button>
              </div>
            </div>
          ))}
        </fieldset>
      </div>

      <aside className="rail">
        <div className="rail-card">
          <div className="rail-cab"><h4>Resumo</h4></div>
          <div className="rail-corpo contratos-rail">
            {valores.map((v) => (
              <div key={v.rotulo} className="resumo-valor">
                <span className="hint" style={{ marginTop: 0 }}>{v.rotulo}</span>
                <b>R$ {formatarMoeda(v.v)}</b>
                <span className="hint" style={{ marginTop: 0 }}>{moedaPorExtenso(v.v)}</span>
              </div>
            ))}
            <div className="resumo-linhas">
              <span>Modelo</span><span>v{modelo.versao} · {modelo.campos.length} campos</span>
              <span>Faltando</span><span>{faltando === 0 ? 'nada' : `${faltando} campos`}</span>
            </div>

            {gerado ? (
              <>
                <div className="nota-ambiente ok" style={{ marginTop: 0 }}>
                  <CheckCircle2 size={14} /> Contrato gerado. O modelo não mudou.
                </div>
                <button className="btn-primary" style={{ width: '100%' }} onClick={() => baixar('pdf')} disabled={!!baixando}>
                  {baixando === 'pdf' ? <span className="spinner" /> : <><FileDown size={14} /> Baixar PDF</>}
                </button>
                <button className="btn-ghost" style={{ width: '100%', justifyContent: 'center' }} onClick={() => baixar('docx')} disabled={!!baixando}>
                  {baixando === 'docx' ? <span className="spinner escuro" /> : <><FileText size={14} /> Baixar Word</>}
                </button>
                <button className="link" onClick={onVoltar}>voltar para contratos</button>
              </>
            ) : (
              <>
                {faltando > 0 && <div className="nota-ambiente" style={{ marginTop: 0 }}>Faltam {faltando} campos.</div>}
                {invalidos.length > 0 && (
                  <div className="nota-ambiente" style={{ marginTop: 0 }}>Valor inválido em: {invalidos.join(', ')}.</div>
                )}
                <button
                  className="btn-primary"
                  style={{ width: '100%' }}
                  onClick={gerar}
                  disabled={gerando || faltando > 0 || invalidos.length > 0}
                >
                  {gerando ? <span className="spinner" /> : <><FileDown size={14} /> Gerar contrato</>}
                </button>
                <p className="hint" style={{ marginTop: 0 }}>
                  Gera o Word e guarda em {modelo.servico.nome}. O PDF sai na hora do download.
                </p>
              </>
            )}
          </div>
        </div>
      </aside>
    </div>
  );
}

function CampoInput({ campo, valor, onChange }) {
  const [idFixo] = useState(() => `campo-${campo.nome}-${Math.random().toString(36).slice(2, 7)}`);
  // O aviso só aparece depois de sair do campo: no meio da digitação todo CPF é "inválido".
  const [tocado, setTocado] = useState(false);
  const erro = tocado ? erroDeFormato(campo.formato, valor) : '';
  let input;
  if (campo.tipo === 'data') {
    input = <input id={idFixo} type="date" value={valor || ''} onChange={(e) => onChange(e.target.value)} />;
  } else if (campo.tipo === 'moeda') {
    input = (
      <input
        id={idFixo}
        inputMode="decimal"
        placeholder="0,00"
        value={valor || ''}
        onChange={(e) => onChange(e.target.value)}
        onBlur={() => {
          const v = lerMoeda(valor);
          if (v !== null) onChange(formatarMoeda(v));
        }}
      />
    );
  } else if (campo.tipo === 'numero') {
    input = (
      <input
        id={idFixo}
        inputMode="numeric"
        value={valor || ''}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, ''))}
      />
    );
  } else if (campo.formato && FORMATOS[campo.formato]) {
    const f = FORMATOS[campo.formato];
    input = (
      <input
        id={idFixo}
        type={campo.formato === 'email' ? 'email' : 'text'}
        inputMode={f.teclado}
        placeholder={f.exemplo}
        value={valor || ''}
        onChange={(e) => onChange(mascarar(campo.formato, e.target.value))}
        onBlur={() => setTocado(true)}
        aria-invalid={!!erro}
        className={erro ? 'invalido' : ''}
      />
    );
  } else {
    input = <input id={idFixo} value={valor || ''} onChange={(e) => onChange(e.target.value)} />;
  }
  return (
    <div className={`field ${campo.tipo === 'texto' && /objeto|endereco|logradouro|descricao|clausula/.test(campo.nome) ? 'largo' : ''}`}>
      <label htmlFor={idFixo}>
        {campo.rotulo}
        {campo.tipo === 'moeda' && <span className="hint"> (R$)</span>}
        {campo.formato && FORMATOS[campo.formato] && !campo.rotulo.toUpperCase().includes(FORMATOS[campo.formato].rotulo.toUpperCase()) && (
          <span className="hint"> ({FORMATOS[campo.formato].rotulo})</span>
        )}
      </label>
      {input}
      {erro && <p className="campo-erro">{erro}</p>}
    </div>
  );
}
