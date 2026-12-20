// Utilidades das telas de contratos. As regras de verdade (validação, extenso
// que vai para o contrato) ficam no backend; o que está aqui é só para a tela
// mostrar o resultado enquanto se digita.
import extenso from 'extenso';

export const TIPOS = {
  texto: 'Texto',
  moeda: 'Valor (R$)',
  numero: 'Número',
  data: 'Data',
  lista: 'Lista',
};

// Mesma regra de backend/src/contratos/campos.ts (nomeValido).
export function nomeValido(nome) {
  return /^[a-z][a-z0-9_]{0,59}$/.test(nome) && !/(_extenso|_Extenso|_maiusculo)$/.test(nome) && !nome.includes('_total_');
}

export function rotuloDe(nome) {
  const t = (nome || '').replace(/_/g, ' ').trim();
  return t.charAt(0).toUpperCase() + t.slice(1);
}

export function lerMoeda(bruto) {
  if (typeof bruto === 'number') return Number.isFinite(bruto) ? bruto : null;
  if (typeof bruto !== 'string') return null;
  let t = bruto.replace(/R\$\s?/i, '').trim();
  if (!t) return null;
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  if (!/^-?\d+(\.\d+)?$/.test(t)) return null;
  return Number(t);
}

export function formatarMoeda(v) {
  return v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function moedaPorExtenso(v) {
  try {
    const t = extenso(Number(v.toFixed(2)), { mode: 'currency' });
    return t.charAt(0).toUpperCase() + t.slice(1);
  } catch {
    return '';
  }
}

export function lerArquivoBase64(arquivo) {
  return new Promise((ok, falha) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).split(',')[1] || '');
    r.onerror = () => falha(new Error('Não consegui ler o arquivo.'));
    r.readAsDataURL(arquivo);
  });
}

export function quando(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  const min = Math.round((Date.now() - d.getTime()) / 60000);
  if (min < 1) return 'agora há pouco';
  if (min < 60) return `há ${min} min`;
  if (min < 60 * 24) return `há ${Math.round(min / 60)} h`;
  if (min < 60 * 24 * 30) return `há ${Math.round(min / 1440)} d`;
  return d.toLocaleDateString('pt-BR');
}

/** Quantas vezes o texto aparece no contrato, sem diferenciar maiúsculas. */
export function contarNoTexto(paragrafos, texto) {
  const alvo = (texto || '').trim().toLocaleLowerCase('pt-BR');
  if (alvo.length < 3) return 0;
  let n = 0;
  for (const p of paragrafos || []) {
    const t = p.toLocaleLowerCase('pt-BR');
    let i = t.indexOf(alvo);
    while (i !== -1) {
      n++;
      i = t.indexOf(alvo, i + alvo.length);
    }
  }
  return n;
}

/** "Próximo reajuste" → "proximo_reajuste" (mesma regra do slug do backend). */
export function slugNome(texto) {
  const s = (texto || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40)
    .replace(/_+$/, '');
  return /^[a-z]/.test(s) ? s : s ? `campo_${s}`.slice(0, 40) : '';
}
