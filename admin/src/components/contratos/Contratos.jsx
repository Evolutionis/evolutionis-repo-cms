import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { FileDown, FileText, FolderPlus, Plus, Trash2, Upload, X } from 'lucide-react';
import { api } from '../../lib/api';
import { quando } from './util';
import { NovoModelo } from './NovoModelo';
import { PreencherContrato } from './PreencherContrato';

/* ================================================================
   Contratos — telas da pasta "Contratos" do menu lateral:
     servicos     → serviços (as "pastas") com o modelo de cada um
     gerados      → contratos já gerados, com download e exclusão
     novoModelo   → sobe um contrato (Word ou PDF) e marca o que muda
     preencher    → formulário do modelo, gera Word e PDF (aberto de um serviço)

   O menu manda em `secao`; `navegacao` muda a cada clique, para que clicar
   de novo no item da tela atual também volte ao começo dela. A tela em que
   o usuário está volta por onTela, para o menu acender o item certo.
   ================================================================ */

export function Contratos({ showToast, role, secao = 'servicos', navegacao = 0, onTela }) {
  const [tela, setTela] = useState({ nome: secao });
  const [servicos, setServicos] = useState(null);
  const [contratos, setContratos] = useState(null);

  const carregar = useCallback(async () => {
    try {
      const [s, c] = await Promise.all([api.listarServicos(), api.listarContratos()]);
      setServicos(s);
      setContratos(c);
    } catch (e) {
      showToast(e.message, 'err');
      setServicos((s) => s ?? []);
      setContratos((c) => c ?? []);
    }
  }, [showToast]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  // Clique no menu: vai para a seção pedida (o primeiro render já nasce nela).
  const primeiro = useRef(true);
  useEffect(() => {
    if (primeiro.current) {
      primeiro.current = false;
      return;
    }
    setTela({ nome: secao });
    if (secao !== 'novoModelo') carregar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navegacao]);

  useEffect(() => {
    onTela?.(tela.nome);
  }, [tela.nome, onTela]);

  const voltar = useCallback(() => {
    setTela({ nome: 'servicos' });
    carregar();
  }, [carregar]);

  if (tela.nome === 'novoModelo') {
    return (
      <NovoModelo
        servicos={servicos || []}
        servicoInicial={tela.servicoId}
        showToast={showToast}
        onCancelar={() => setTela({ nome: 'servicos' })}
        onCriado={voltar}
      />
    );
  }

  if (tela.nome === 'preencher') {
    return (
      <PreencherContrato
        modeloId={tela.modeloId}
        showToast={showToast}
        onVoltar={voltar}
      />
    );
  }

  return (
    <Inicio
      mostrar={tela.nome === 'gerados' ? 'gerados' : 'servicos'}
      onVerGerados={() => setTela({ nome: 'gerados' })}
      servicos={servicos}
      contratos={contratos}
      role={role}
      showToast={showToast}
      onRecarregar={carregar}
      onNovoModelo={(servicoId) => setTela({ nome: 'novoModelo', servicoId })}
      onPreencher={(modeloId) => setTela({ nome: 'preencher', modeloId })}
    />
  );
}

function Inicio({ mostrar, onVerGerados, servicos, contratos, role, showToast, onRecarregar, onNovoModelo, onPreencher }) {
  const [modalServico, setModalServico] = useState(false);
  const [busy, setBusy] = useState(null);

  async function baixar(fn, chave) {
    setBusy(chave);
    try {
      await fn();
    } catch (e) {
      showToast(e.message, 'err');
    } finally {
      setBusy(null);
    }
  }

  async function excluir(c) {
    if (!confirm(`Excluir o contrato "${c.titulo}"?\n\nO Word e o PDF gerados somem do painel. O modelo não muda.`)) return;
    setBusy('del-' + c.id);
    try {
      await api.excluirContrato(c.id);
      showToast('Contrato excluído.');
      await onRecarregar();
    } catch (e) {
      showToast(e.message, 'err');
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="colunas sem-rail">
      <div className="col-principal contratos">
        <div className="barra" style={{ padding: 0, marginBottom: 12 }}>
          {mostrar === 'servicos' ? (
            <span className="pill">
              <FileText size={13} /> {servicos ? `${servicos.length} ${servicos.length === 1 ? 'serviço' : 'serviços'}` : '— serviços'}
            </span>
          ) : (
            <span className="pill">
              <FileText size={13} /> {contratos ? `${contratos.length} ${contratos.length === 1 ? 'contrato' : 'contratos'}` : '— contratos'}
            </span>
          )}
          <div className="barra-dir">
            <button className="btn-ghost btn-sm" onClick={() => setModalServico(true)}>
              <FolderPlus size={14} /> Novo serviço
            </button>
            <button className="btn-primary btn-sm" onClick={() => onNovoModelo()}>
              <Upload size={14} /> Adicionar contrato base
            </button>
          </div>
        </div>

        {mostrar === 'servicos' && (
          <>
        <div className="contratos-cab">
          <h2>Serviços</h2>
          <p className="hint">Cada serviço guarda um modelo em branco e os contratos já preenchidos a partir dele.</p>
        </div>

        {servicos === null && <p className="empty">Carregando…</p>}
        {servicos?.length === 0 && (
          <p className="empty">
            Nenhum serviço ainda. Comece em <b>Adicionar contrato base</b> com um contrato já assinado, em Word ou PDF.
          </p>
        )}

        {servicos?.length > 0 && (
          <div className="contratos-grade">
            {servicos.map((s) => (
              <div className="section-card contrato-card" key={s.id}>
                <h3>{s.nome}</h3>
                {s.modelo ? (
                  <>
                    <div className="contrato-chips">
                      <span className="chip-mono">v{s.modelo.versao}</span>
                      <span className="chip">{s.modelo.totalCampos} campos</span>
                      <button className="chip chip-botao" onClick={onVerGerados} disabled={!s.totalContratos}>
                        {s.totalContratos} {s.totalContratos === 1 ? 'contrato' : 'contratos'}
                      </button>
                    </div>
                    <p className="hint" style={{ marginTop: 0 }}>
                      Modelo de {s.modelo.nomeOriginal} · {quando(s.modelo.createdAt)}
                    </p>
                    <div className="contrato-acoes">
                      <button className="btn-primary btn-sm" onClick={() => onPreencher(s.modelo.id)}>
                        <Plus size={14} /> Novo contrato
                      </button>
                      <button
                        className="btn-ghost btn-sm"
                        disabled={busy === 'm-' + s.id}
                        onClick={() => baixar(() => api.baixarModelo(s.modelo.id), 'm-' + s.id)}
                        title="Baixar o modelo em branco (.docx com os marcadores)"
                      >
                        {busy === 'm-' + s.id ? <span className="spinner escuro" /> : <FileDown size={14} />} Modelo
                      </button>
                      <button className="link" onClick={() => onNovoModelo(s.id)}>trocar modelo</button>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="nota-ambiente" style={{ marginTop: 0 }}>
                      Sem modelo ainda. Envie um contrato já assinado deste serviço para criar o modelo.
                    </div>
                    <div className="contrato-acoes">
                      <button className="btn-ghost btn-sm" onClick={() => onNovoModelo(s.id)}>
                        <Upload size={14} /> Adicionar contrato base
                      </button>
                    </div>
                  </>
                )}
              </div>
            ))}
          </div>
        )}

          </>
        )}

        {mostrar === 'gerados' && (
          <>
        <div className="contratos-cab">
          <h2>Contratos gerados</h2>
          <p className="hint">Os 50 mais recentes. Word e PDF; o PDF é montado na hora do download.</p>
        </div>

        {contratos === null && <p className="empty">Carregando…</p>}
        {contratos?.length === 0 && <p className="empty">Nenhum contrato gerado ainda.</p>}

        {contratos?.length > 0 && (
          <div className="tabela contratos-tabela">
            <div className="tabela-cab">
              <span>Contrato</span>
              <span>Serviço</span>
              <span>Gerado</span>
              <span />
            </div>
            {contratos.map((c) => (
              <div className="tabela-linha" key={c.id}>
                <span className="desc">{c.titulo}</span>
                <span className="hint" style={{ marginTop: 0 }}>
                  {c.servico.nome} · modelo v{c.modelo.versao}
                </span>
                <span className="hint" style={{ marginTop: 0 }}>
                  {quando(c.createdAt)}{c.author?.username ? ` · ${c.author.username}` : ''}
                </span>
                <span className="acao">
                  <button
                    className="btn-ghost btn-sm"
                    disabled={busy === 'pdf-' + c.id}
                    onClick={() => baixar(() => api.baixarContrato(c.id, 'pdf'), 'pdf-' + c.id)}
                  >
                    {busy === 'pdf-' + c.id ? <span className="spinner escuro" /> : <FileDown size={13} />} PDF
                  </button>
                  <button
                    className="btn-ghost btn-sm"
                    disabled={busy === 'doc-' + c.id}
                    onClick={() => baixar(() => api.baixarContrato(c.id, 'docx'), 'doc-' + c.id)}
                  >
                    {busy === 'doc-' + c.id ? <span className="spinner escuro" /> : <FileText size={13} />} Word
                  </button>
                  {/* Excluir é só ADMIN (RolesGuard no backend); some para quem não pode. */}
                  {role === 'ADMIN' && (
                    <button
                      className="icon-act perigo"
                      title="Excluir contrato"
                      disabled={busy === 'del-' + c.id}
                      onClick={() => excluir(c)}
                    >
                      <Trash2 size={15} />
                    </button>
                  )}
                </span>
              </div>
            ))}
          </div>
        )}
          </>
        )}
      </div>

      {modalServico && (
        <NovoServico
          showToast={showToast}
          onClose={() => setModalServico(false)}
          onCriado={() => {
            setModalServico(false);
            onRecarregar();
          }}
        />
      )}
    </div>
  );
}

function NovoServico({ onClose, onCriado, showToast }) {
  const [nome, setNome] = useState('');
  const [busy, setBusy] = useState(false);

  async function criar() {
    if (nome.trim().length < 2) return showToast('Digite o nome do serviço.', 'err');
    setBusy(true);
    try {
      await api.criarServico(nome.trim());
      showToast(`Serviço "${nome.trim()}" criado.`);
      onCriado();
    } catch (e) {
      showToast(e.message, 'err');
    } finally {
      setBusy(false);
    }
  }

  // Portal no <body>: o modal não depende de nenhum contêiner do layout
  // (um ancestral com transform/filter prenderia o position: fixed nele).
  return createPortal(
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <button className="modal-close" onClick={onClose} aria-label="Fechar">
          <X size={20} />
        </button>
        <h3>Novo serviço</h3>
        <div className="field">
          <label htmlFor="novo-servico">Nome do serviço</label>
          <input
            id="novo-servico"
            value={nome}
            onChange={(e) => setNome(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && criar()}
            placeholder="ex: Jardinagem e Paisagismo"
            autoFocus
          />
          <p className="hint">O serviço começa sem modelo. Depois é só adicionar um contrato base para ele.</p>
        </div>
        <button className="btn-primary" style={{ width: '100%' }} onClick={criar} disabled={busy}>
          {busy ? <span className="spinner" /> : 'Criar serviço'}
        </button>
      </div>
    </div>,
    document.body,
  );
}
