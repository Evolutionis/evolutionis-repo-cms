import { useMemo, useRef, useState } from 'react';
import { AlertTriangle, ArrowLeft, CheckCircle2, FileDown, FileText, Plus, Trash2, Upload } from 'lucide-react';
import { api } from '../../lib/api';
import { FORMATOS, TIPOS, contarNoTexto, formatoPeloNome, formatoPeloValor, lerArquivoBase64, nomeValido } from './util';
import { TextoDoContrato } from './TextoDoContrato';

/** Formato escolhido; em "auto", deduz pelo texto do contrato e, sem isso, pelo nome. */
function formatoDoManual(m) {
  if (m.formato !== 'auto' && m.formato !== undefined) return m.formato;
  return formatoPeloValor(m.texto) || formatoPeloNome((m.nome || '').trim());
}

/* ================================================================
   Adicionar contrato base → modelo em branco.

   O arquivo original nunca é alterado: o backend guarda uma cópia dele e
   gera o modelo à parte, trocando os valores marcados por {{marcadores}}.
   ================================================================ */

export function NovoModelo({ servicos, servicoInicial, showToast, onCancelar, onCriado }) {
  const inputArquivo = useRef(null);
  // { nome, base64, tamanho } do .docx que vira modelo; vindo de PDF, também
  // { original: { fileName, base64 }, conversao } com a conferência da conversão.
  const [arquivo, setArquivo] = useState(null);
  const [conferido, setConferido] = useState(false);
  const [analisandoPdf, setAnalisandoPdf] = useState(false);
  const [analisando, setAnalisando] = useState(false);
  const [analise, setAnalise] = useState(null);
  const [erroArquivo, setErroArquivo] = useState('');

  const [modoServico, setModoServico] = useState(servicoInicial || servicos.length ? 'existente' : 'novo');
  const [servicoId, setServicoId] = useState(servicoInicial || servicos[0]?.id || '');
  const [novoServico, setNovoServico] = useState('');

  const [escolhas, setEscolhas] = useState({}); // id → { marcado, nome }
  // formato: '' = texto livre; 'auto' = deduzir do texto e do nome (até a pessoa escolher).
  const [manuais, setManuais] = useState([{ texto: '', nome: '', formato: 'auto' }]);
  const [camposMarcados, setCamposMarcados] = useState([]);
  const [criando, setCriando] = useState(false);

  const servicoAtual = servicos.find((s) => s.id === servicoId);

  async function escolherArquivo(e) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    setErroArquivo('');
    setAnalise(null);
    setConferido(false);
    const pdf = /\.pdf$/i.test(f.name);
    if (!pdf && !/\.docx$/i.test(f.name)) {
      setErroArquivo('Envie o contrato em Word (.docx) ou PDF.');
      return;
    }
    if (f.size > 10 * 1024 * 1024) {
      setErroArquivo('O arquivo passa de 10 MB.');
      return;
    }
    setAnalisando(true);
    setAnalisandoPdf(pdf);
    try {
      const base64 = await lerArquivoBase64(f);
      const r = await api.analisarContrato(f.name, base64);
      setArquivo(
        r.conversao
          ? {
              nome: r.conversao.fileName,
              base64: r.conversao.base64,
              tamanho: f.size,
              original: { fileName: f.name, base64 },
              conversao: r.conversao,
            }
          : { nome: f.name, base64, tamanho: f.size },
      );
      setAnalise(r);
      if (r.modo === 'bruto') {
        const inicial = {};
        for (const c of r.candidatos) inicial[c.id] = { marcado: c.marcadoPorPadrao, nome: c.nomeSugerido };
        setEscolhas(inicial);
      } else {
        setCamposMarcados(r.campos);
      }
    } catch (err) {
      setErroArquivo(err.message);
    } finally {
      setAnalisando(false);
    }
  }

  const escolhidos = useMemo(
    () => (analise?.modo === 'bruto' ? analise.candidatos.filter((c) => escolhas[c.id]?.marcado) : []),
    [analise, escolhas],
  );
  const manuaisPreenchidos = manuais.filter((m) => m.texto.trim() || m.nome.trim());

  // O que já vai virar campo: destacado no texto do contrato e com nome reservado.
  const marcas = useMemo(
    () => [
      ...escolhidos.flatMap((c) => c.variantes.map((v) => ({ texto: v.trecho, nome: escolhas[c.id].nome }))),
      ...manuaisPreenchidos.filter((m) => m.texto.trim()).map((m) => ({ texto: m.texto, nome: m.nome })),
    ],
    [escolhidos, escolhas, manuaisPreenchidos],
  );
  const nomesUsados = useMemo(() => new Set(marcas.map((m) => m.nome).filter(Boolean)), [marcas]);

  // Trecho selecionado no texto entra como campo adicionado (ocupa a linha vazia, se houver).
  const adicionarSelecao = (campo) =>
    setManuais((ms) => [...ms.filter((m) => m.texto.trim() || m.nome.trim()), { ...campo, formato: 'auto' }]);

  // Tudo que impede de criar, em frases que dizem o que fazer.
  const problemas = useMemo(() => {
    const p = [];
    if (!analise) return ['Escolha o contrato em Word ou PDF.'];
    const conv = arquivo?.conversao;
    if (conv && conv.textoFaltando > conv.limiteTextoFaltando) {
      p.push('A conversão do PDF perdeu texto demais. Envie o contrato em Word.');
    } else if (conv && !conferido) {
      p.push('Baixe o Word convertido, confira e marque que conferiu.');
    }
    if (modoServico === 'existente' && !servicoId) p.push('Escolha o serviço.');
    if (modoServico === 'novo') {
      const n = novoServico.trim();
      if (n.length < 2) p.push('Digite o nome do serviço novo.');
      else if (servicos.some((s) => s.nome.toLowerCase() === n.toLowerCase())) {
        p.push(`Já existe o serviço "${n}": escolha-o na lista.`);
      }
    }
    if (analise.modo === 'bruto') {
      if (escolhidos.length + manuaisPreenchidos.length === 0) p.push('Marque pelo menos um campo.');
      const tipos = new Map();
      const usar = (nome, tipo, origem) => {
        if (!nomeValido(nome)) p.push(`${origem}: nome "${nome || '…'}" inválido (minúsculas, números e _).`);
        else if (tipos.has(nome) && tipos.get(nome) !== tipo) p.push(`"${nome}" foi usado para tipos diferentes.`);
        tipos.set(nome, tipo);
      };
      for (const c of escolhidos) usar(escolhas[c.id].nome, c.tipo, c.valor);
      for (const m of manuaisPreenchidos) {
        if (contarNoTexto(analise.paragrafos, m.texto) === 0) p.push(`"${m.texto || '…'}" não aparece no contrato.`);
        usar(m.nome, 'texto', m.texto || 'Campo digitado');
      }
    }
    return p;
  }, [analise, arquivo, conferido, modoServico, servicoId, novoServico, servicos, escolhidos, escolhas, manuaisPreenchidos]);

  async function criar() {
    if (problemas.length) return showToast(problemas[0], 'err');
    setCriando(true);
    try {
      const body = {
        fileName: arquivo.nome,
        base64: arquivo.base64,
        ...(arquivo.original ? { original: arquivo.original } : {}),
        ...(modoServico === 'existente' ? { servicoId } : { novoServico: novoServico.trim() }),
        ...(analise.modo === 'bruto'
          ? {
              selecoes: escolhidos.map((c) => ({ id: c.id, nome: escolhas[c.id].nome })),
              manuais: manuaisPreenchidos.map((m) => ({
                texto: m.texto.trim(),
                nome: m.nome.trim(),
                formato: formatoDoManual(m),
              })),
            }
          : { campos: camposMarcados }),
      };
      const m = await api.criarModelo(body);
      showToast(`Modelo v${m.versao} criado com ${m.campos.length} campos.`);
      onCriado(m);
    } catch (e) {
      showToast(e.message, 'err');
    } finally {
      setCriando(false);
    }
  }

  const mudarEscolha = (id, mudanca) => setEscolhas((e) => ({ ...e, [id]: { ...e[id], ...mudanca } }));
  const mudarManual = (i, mudanca) => setManuais((ms) => ms.map((m, j) => (j === i ? { ...m, ...mudanca } : m)));
  // valor do select: 'moeda', 'texto' ou 'texto:cnpj' (texto com formato)
  const mudarTipo = (caminho, valor) => {
    const [tipo, formato] = valor.split(':');
    const aplicar = (c) => {
      const novo = { ...c, tipo };
      if (formato) novo.formato = formato;
      else delete novo.formato;
      return novo;
    };
    setCamposMarcados((cs) =>
      cs.map((c) =>
        c.nome === caminho[0]
          ? caminho.length === 1
            ? aplicar(c)
            : { ...c, itens: c.itens.map((i) => (i.nome === caminho[1] ? aplicar(i) : i)) }
          : c,
      ),
    );
  };

  return (
    <div className="colunas">
      <div className="col-principal contratos" style={{ maxWidth: 780 }}>
        <div className="contratos-volta">
          <button className="link" onClick={onCancelar}><ArrowLeft size={14} /> Contratos</button>
          <h2>Adicionar contrato base</h2>
        </div>

        <div className="section-card">
          <div className="section-tit">
            <h3>1. Contrato original</h3>
            <p className="hint">
              Um contrato já preenchido, em Word (.docx) ou PDF. O arquivo original não é alterado. Se tiver o Word,
              prefira: o modelo sai idêntico.
            </p>
          </div>
          <div className="section-corpo">
            <input ref={inputArquivo} type="file" accept=".docx,.pdf" onChange={escolherArquivo} hidden />
            {arquivo && !analisando ? (
              <div className="arquivo-escolhido">
                <span className="arquivo-ico"><FileText size={18} /></span>
                <div>
                  <b>{arquivo.original?.fileName || arquivo.nome}</b>
                  <p className="hint" style={{ marginTop: 0 }}>
                    {(arquivo.tamanho / 1024).toFixed(0)} KB · {analise.paragrafos.length} parágrafos ·{' '}
                    {analise.modo === 'marcado' ? 'já tem marcadores {{ }}' : `${analise.candidatos.length} valores encontrados`}
                  </p>
                </div>
                <button className="link" onClick={() => inputArquivo.current?.click()}>trocar</button>
              </div>
            ) : (
              <button className="arquivo-soltar" onClick={() => inputArquivo.current?.click()} disabled={analisando}>
                {analisando ? <span className="spinner escuro" /> : <Upload size={18} />}
                <span>
                  {!analisando
                    ? 'Escolher o contrato (Word ou PDF)'
                    : analisandoPdf
                      ? 'É um PDF: convertendo para Word e conferindo o texto… (até 1 minuto)'
                      : 'Lendo o contrato…'}
                </span>
              </button>
            )}
            {arquivo?.conversao && !analisando && (
              <ConferenciaPdf
                conversao={arquivo.conversao}
                conferido={conferido}
                onConferido={setConferido}
              />
            )}
            {erroArquivo && <div className="nota-ambiente">{erroArquivo}</div>}
          </div>
        </div>

        <div className="section-card">
          <div className="section-tit">
            <h3>2. Serviço</h3>
            <p className="hint">Onde o modelo e os contratos gerados ficam guardados.</p>
          </div>
          <div className="section-corpo contratos-servico">
            <label className={`opcao ${modoServico === 'existente' ? 'ativa' : ''}`}>
              <span className="check">
                <input
                  type="radio"
                  name="servico"
                  checked={modoServico === 'existente'}
                  onChange={() => setModoServico('existente')}
                  disabled={!servicos.length}
                />
                Serviço existente
              </span>
              <select
                value={servicoId}
                onChange={(e) => { setServicoId(e.target.value); setModoServico('existente'); }}
                disabled={!servicos.length}
              >
                {!servicos.length && <option value="">nenhum ainda</option>}
                {servicos.map((s) => <option key={s.id} value={s.id}>{s.nome}</option>)}
              </select>
              {modoServico === 'existente' && servicoAtual?.modelo && (
                <p className="hint">
                  Já tem o modelo v{servicoAtual.modelo.versao}. Este vira a v{servicoAtual.modelo.versao + 1};
                  os contratos já gerados não mudam.
                </p>
              )}
            </label>
            <label className={`opcao ${modoServico === 'novo' ? 'ativa' : ''}`}>
              <span className="check">
                <input type="radio" name="servico" checked={modoServico === 'novo'} onChange={() => setModoServico('novo')} />
                Criar serviço novo
              </span>
              <input
                value={novoServico}
                onChange={(e) => { setNovoServico(e.target.value); setModoServico('novo'); }}
                placeholder="ex: Limpeza, Asseio, Conservação e Copa"
              />
            </label>
          </div>
        </div>

        {analise?.modo === 'bruto' && (
          <div className="section-card">
            <div className="section-tit">
              <h3>3. Campos que mudam</h3>
              <p className="hint">
                Marque o que muda de um cliente para outro e dê um nome. O que ficar desmarcado vai fixo no modelo.
              </p>
            </div>
            <div className="section-corpo">
              {analise.candidatos.length === 0 && (
                <p className="hint" style={{ marginTop: 0 }}>Nenhum CNPJ, CPF, valor ou data encontrado. Use os campos digitados abaixo.</p>
              )}
              <div className="campos-lista">
                {analise.candidatos.map((c) => {
                  const e = escolhas[c.id] || {};
                  return (
                    <div className={`campo-linha ${e.marcado ? 'marcado' : ''}`} key={c.id}>
                      <input
                        type="checkbox"
                        checked={!!e.marcado}
                        onChange={(ev) => mudarEscolha(c.id, { marcado: ev.target.checked })}
                        aria-label={`Usar ${c.valor} como campo`}
                      />
                      <div className="campo-info">
                        <div>
                          <span className="badge">{c.rotuloTipo}</span> <b>{c.valor}</b>
                          {c.ocorrencias > 1 && <span className="hint"> · aparece {c.ocorrencias}x</span>}
                        </div>
                        <p className="hint campo-contexto">{c.contexto}</p>
                      </div>
                      <input
                        className="campo-nome"
                        value={e.nome || ''}
                        disabled={!e.marcado}
                        onChange={(ev) => mudarEscolha(c.id, { nome: ev.target.value })}
                        aria-label="Nome do campo"
                      />
                    </div>
                  );
                })}
              </div>

              <div className="field lista" style={{ marginTop: 14, marginBottom: 0 }}>
                <div className="lista-topo">
                  <label>Faltou algum? Selecione no contrato</label>
                  <span className="hint">nome do cliente, representante, endereço…</span>
                </div>
                <p className="hint lista-ajuda">
                  Em amarelo, o que já vai virar campo. Selecione outro trecho, dê um nome e ele entra na lista
                  abaixo. Onde o mesmo texto aparecer em maiúsculas, o contrato gerado também sai em maiúsculas.
                </p>
                <TextoDoContrato
                  paragrafos={analise.paragrafos}
                  marcas={marcas}
                  candidatos={analise.candidatos}
                  nomesUsados={nomesUsados}
                  onAdicionar={adicionarSelecao}
                  onMarcarCandidato={(id) => {
                    mudarEscolha(id, { marcado: true });
                    showToast('Esse valor já estava na lista: foi marcado.');
                  }}
                />
              </div>

              <div className="field lista" style={{ marginTop: 14, marginBottom: 0 }}>
                <div className="lista-topo">
                  <label>Campos adicionados</label>
                  <span className="hint">selecionados acima ou digitados</span>
                </div>
                <p className="hint lista-ajuda">
                  Dá para corrigir o nome aqui ou colar um texto direto, sem selecionar.
                </p>
                <div className="lista-itens">
                  {manuais.map((m, i) => {
                    const n = contarNoTexto(analise.paragrafos, m.texto);
                    return (
                      <div className="manual-linha" key={i}>
                        <input
                          value={m.texto}
                          onChange={(ev) => mudarManual(i, { texto: ev.target.value })}
                          placeholder="Texto no contrato (ex: Hunter Douglas do Brasil)"
                        />
                        <input
                          className="campo-nome"
                          value={m.nome}
                          onChange={(ev) => mudarManual(i, { nome: ev.target.value })}
                          placeholder="nome (ex: razao_social)"
                        />
                        <select
                          className="manual-formato"
                          value={formatoDoManual(m)}
                          onChange={(ev) => mudarManual(i, { formato: ev.target.value })}
                          aria-label="Formato do campo"
                          title="Formato: dá máscara e validação no formulário"
                        >
                          <option value="">Texto</option>
                          {Object.entries(FORMATOS).map(([k, f]) => <option key={k} value={k}>{f.rotulo}</option>)}
                        </select>
                        <span className={`manual-conta ${m.texto.trim().length >= 3 && n === 0 ? 'erro' : ''}`}>
                          {m.texto.trim().length >= 3 ? `${n}x` : '—'}
                        </span>
                        <button
                          className="icon-act perigo"
                          title="Remover"
                          onClick={() => setManuais((ms) => (ms.length > 1 ? ms.filter((_, j) => j !== i) : [{ texto: '', nome: '', formato: 'auto' }]))}
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    );
                  })}
                </div>
                <button className="btn-ghost btn-sm" onClick={() => setManuais((ms) => [...ms, { texto: '', nome: '', formato: 'auto' }])}>
                  <Plus size={14} /> Adicionar campo
                </button>
              </div>
            </div>
          </div>
        )}

        {analise?.modo === 'marcado' && (
          <div className="section-card">
            <div className="section-tit">
              <h3>3. Campos do modelo</h3>
              <p className="hint">
                O Word já veio com marcadores {'{{ }}'}: os campos saem deles. Ajuste só o tipo, se precisar.
                Por extenso, totais e maiúsculas são calculados.
              </p>
            </div>
            <div className="section-corpo campos-lista">
              {camposMarcados.map((c) => (
                <div key={c.nome}>
                  <CampoTipo campo={c} onTipo={(t) => mudarTipo([c.nome], t)} />
                  {c.tipo === 'lista' && (
                    <div className="campo-itens">
                      {c.itens.map((i) => (
                        <CampoTipo key={i.nome} campo={i} onTipo={(t) => mudarTipo([c.nome, i.nome], t)} />
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      <aside className="rail">
        <div className="rail-card">
          <div className="rail-cab"><h4>O que acontece</h4></div>
          <div className="rail-corpo contratos-rail">
            <p>O contrato original é guardado como chegou.</p>
            <p>É criado um modelo em branco: os campos marcados viram {'{{marcadores}}'}.</p>
            <p>Os próximos contratos deste serviço saem do modelo, com valores por extenso calculados.</p>
            {analise?.modo === 'bruto' && (
              <p className="hint" style={{ marginTop: 0 }}>
                {escolhidos.length} valores marcados · {manuaisPreenchidos.length} campos adicionados
              </p>
            )}
            {analise && problemas.length > 0 && (
              <div className="nota-ambiente" style={{ marginTop: 0 }}>{problemas[0]}</div>
            )}
            <button className="btn-primary" style={{ width: '100%' }} onClick={criar} disabled={criando || problemas.length > 0}>
              {criando ? <span className="spinner" /> : 'Criar modelo em branco'}
            </button>
          </div>
        </div>
        <div className="rail-card">
          <div className="rail-cab"><h4>Contrato com várias unidades?</h4></div>
          <div className="rail-corpo contratos-rail">
            <p className="hint" style={{ marginTop: 0 }}>
              Aqui cada valor vira um campo só. Para uma lista que cresce (uma linha por unidade), envie um Word já
              marcado com {'{{#unidades}} … {{/unidades}}'}. O passo a passo está em docs/contratos.md.
            </p>
          </div>
        </div>
      </aside>
    </div>
  );
}

function CampoTipo({ campo, onTipo }) {
  return (
    <div className="campo-linha marcado">
      <div className="campo-info">
        <span className="chip-mono">{`{{${campo.nome}}}`}</span> <b>{campo.rotulo}</b>
      </div>
      {campo.tipo === 'lista' ? (
        <span className="badge">Lista · {campo.itens.length} campos por item</span>
      ) : (
        <select
          value={campo.formato ? `texto:${campo.formato}` : campo.tipo}
          onChange={(e) => onTipo(e.target.value)}
          className="campo-nome"
          aria-label={`Tipo de ${campo.rotulo}`}
        >
          {['texto', 'moeda', 'numero', 'data'].map((t) => <option key={t} value={t}>{TIPOS[t]}</option>)}
          {Object.entries(FORMATOS).map(([k, f]) => <option key={k} value={`texto:${k}`}>{f.rotulo}</option>)}
        </select>
      )}
    </div>
  );
}

/** O que a conversão de PDF fez com o contrato, para o operador decidir se serve. */
function ConferenciaPdf({ conversao, conferido, onConferido }) {
  const perdeuDemais = conversao.textoFaltando > conversao.limiteTextoFaltando;
  const pct = (100 - conversao.textoFaltando * 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 });
  const paginasMudaram = conversao.paginasWord !== null && conversao.paginasWord !== conversao.paginasPdf;

  function baixarWord() {
    const bin = atob(conversao.base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const url = URL.createObjectURL(
      new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }),
    );
    const a = document.createElement('a');
    a.href = url;
    a.download = conversao.fileName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <div className={`conversao ${perdeuDemais ? 'erro' : ''}`}>
      <div className="conversao-cab">
        <b>O PDF foi convertido para Word</b>
        <button className="btn-ghost btn-sm" onClick={baixarWord}><FileDown size={14} /> Baixar Word convertido</button>
      </div>
      <ul className="conversao-checks">
        <li className={perdeuDemais ? 'ruim' : 'bom'}>
          {perdeuDemais ? <AlertTriangle size={14} /> : <CheckCircle2 size={14} />}
          {perdeuDemais
            ? `A conversão perdeu ${(conversao.textoFaltando * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}% do texto. Este Word não serve de modelo: envie o contrato em Word.`
            : `Texto: ${pct}% do PDF está no Word.`}
        </li>
        {conversao.linhasFaltando.length > 0 && (
          <li className="conversao-faltando">
            Não achei no Word: {conversao.linhasFaltando.map((l) => `"${l}"`).join(', ')}
          </li>
        )}
        <li className={paginasMudaram ? 'atencao' : 'bom'}>
          {paginasMudaram ? <AlertTriangle size={14} /> : <CheckCircle2 size={14} />}
          {conversao.paginasWord === null
            ? `Páginas: o PDF tem ${conversao.paginasPdf}. Não deu para contar as do Word neste servidor.`
            : paginasMudaram
              ? `Páginas: o PDF tem ${conversao.paginasPdf} e o Word convertido tem ${conversao.paginasWord}. A formatação mudou: tabelas e quebras de página costumam sair do lugar.`
              : `Páginas: ${conversao.paginasPdf} no PDF e no Word.`}
        </li>
      </ul>
      <p className="hint" style={{ marginTop: 0 }}>
        O modelo e todos os contratos deste serviço vão sair com a cara deste Word. Se o PDF tiver anexos (propostas,
        protocolo de assinatura), eles entram junto.
      </p>
      {!perdeuDemais && (
        <label className="check conversao-ok">
          <input type="checkbox" checked={conferido} onChange={(e) => onConferido(e.target.checked)} />
          Baixei e conferi o Word convertido
        </label>
      )}
    </div>
  );
}
