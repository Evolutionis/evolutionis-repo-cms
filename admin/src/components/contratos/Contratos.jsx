import { useCallback, useEffect, useState } from 'react';
import { FileDown, FileText, FolderPlus, Plus, Trash2, Upload, X } from 'lucide-react';
import { api } from '../../lib/api';
import { quando } from './util';
import { NovoModelo } from './NovoModelo';
import { PreencherContrato } from './PreencherContrato';

/* ================================================================
   Contratos — três telas dentro da mesma aba:
     início            → serviços (as "pastas") e últimos contratos gerados
     novo modelo       → sobe um contrato .docx e marca o que muda
     preencher         → formulário do modelo, gera Word e PDF
   ================================================================ */

export function Contratos({ showToast, role }) {
  const [tela, setTela] = useState({ nome: 'inicio' });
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

  const voltar = useCallback(() => {
    setTela({ nome: 'inicio' });
    carregar();
  }, [carregar]);

  if (tela.nome === 'novoModelo') {
    return (
      <NovoModelo
        servicos={servicos || []}
        servicoInicial={tela.servicoId}
        showToast={showToast}
        onCancelar={() => setTela({ nome: 'inicio' })}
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

function Inicio({ servicos, contratos, role, showToast, onRecarregar, onNovoModelo, onPreencher }) {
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
          <span className="pill">
            <FileText size={13} /> {servicos ? `${servicos.length} ${servicos.length === 1 ? 'serviço' : 'serviços'}` : '— serviços'}
          </span>
          <div className="barra-dir">
            <button className="btn-ghost btn-sm" onClick={() => setModalServico(true)}>
              <FolderPlus size={14} /> Novo serviço
            </button>
            <button className="btn-primary btn-sm" onClick={() => onNovoModelo()}>
              <Upload size={14} /> Adicionar contrato base
            </button>
          </div>
        </div>

        <div className="contratos-cab">
          <h2>Serviços</h2>
          <p className="hint">Cada serviço guarda um modelo em branco e os contratos já preenchidos a partir dele.</p>
        </div>

        {servicos === null && <p className="empty">Carregando…</p>}
        {servicos?.length === 0 && (
          <p className="empty">
            Nenhum serviço ainda. Comece em <b>Adicionar contrato base</b> com um contrato em Word já assinado.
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
                      <span className="chip">
                        {s.totalContratos} {s.totalContratos === 1 ? 'contrato' : 'contratos'}
                      </span>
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

        <div className="contratos-cab" style={{ marginTop: 24 }}>
          <h2>Últimos contratos gerados</h2>
          <p className="hint">Word e PDF gerados a partir dos modelos. O PDF é montado na hora do download.</p>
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

  return (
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
    </div>
  );
}
