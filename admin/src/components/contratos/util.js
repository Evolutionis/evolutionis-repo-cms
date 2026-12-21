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

// ---------------------------------------------------------------------------
// Formatos: máscara enquanto digita e aviso de inválido. A validação que vale
// é a do backend (campos.ts: aplicarFormato); esta é a mesma regra, para a
// pessoa ver o erro antes de clicar em gerar.
// ---------------------------------------------------------------------------

export const FORMATOS = {
  cnpj: { rotulo: 'CNPJ', exemplo: '00.000.000/0000-00', teclado: 'text' },
  cpf: { rotulo: 'CPF', exemplo: '000.000.000-00', teclado: 'numeric' },
  cep: { rotulo: 'CEP', exemplo: '00000-000', teclado: 'numeric' },
  telefone: { rotulo: 'Telefone', exemplo: '(00) 00000-0000', teclado: 'tel' },
  email: { rotulo: 'E-mail', exemplo: 'nome@empresa.com.br', teclado: 'email' },
};

/** Palpite pelo texto selecionado no contrato. */
export function formatoPeloValor(texto) {
  const t = (texto || '').trim();
  if (/^[0-9A-Z]{2}\.[0-9A-Z]{3}\.[0-9A-Z]{3}\/[0-9A-Z]{4}-\d{2}$/.test(t)) return 'cnpj';
  if (/^\d{3}\.\d{3}\.\d{3}-\d{2}$/.test(t)) return 'cpf';
  if (/^\d{5}-\d{3}$/.test(t)) return 'cep';
  if (/^\(?\d{2}\)?\s?9?\d{4}-\d{4}$/.test(t)) return 'telefone';
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t)) return 'email';
  return '';
}

/** Palpite pelo nome do campo (mesma regra do backend). */
export function formatoPeloNome(nome) {
  if (/(^|_)cnpjs?(_|$)/.test(nome)) return 'cnpj';
  if (/(^|_)cpf(_|$)/.test(nome)) return 'cpf';
  if (/(^|_)cep(_|$)/.test(nome)) return 'cep';
  if (/(^|_)(telefone|celular|fone|whatsapp|tel)(_|$)/.test(nome)) return 'telefone';
  if (/(^|_)(email|e_mail)(_|$)/.test(nome)) return 'email';
  return '';
}

/** Aplica a máscara aos poucos, enquanto a pessoa digita ou cola. */
export function mascarar(formato, valor) {
  const v = valor || '';
  const encaixar = (chars, molde) => {
    let out = '';
    let i = 0;
    for (const m of molde) {
      if (i >= chars.length) break;
      out += m === '#' ? chars[i++] : m;
    }
    return out;
  };
  if (formato === 'cpf') return encaixar(v.replace(/\D/g, '').slice(0, 11), '###.###.###-##');
  if (formato === 'cep') return encaixar(v.replace(/\D/g, '').slice(0, 8), '#####-###');
  if (formato === 'cnpj') {
    // CNPJ alfanumérico (desde 07/2026): letras nas 12 primeiras posições.
    return encaixar(v.toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 14), '##.###.###/####-##');
  }
  if (formato === 'telefone') {
    const d = v.replace(/\D/g, '').slice(0, 11);
    return encaixar(d, d.length > 10 ? '(##) #####-####' : '(##) ####-####');
  }
  if (formato === 'email') return v.replace(/\s/g, '').toLowerCase();
  return v;
}

function dv(valores, pesos) {
  const r = valores.reduce((acc, v, i) => acc + v * pesos[i], 0) % 11;
  return r < 2 ? 0 : 11 - r;
}

export function cpfValido(bruto) {
  const d = (bruto || '').replace(/\D/g, '');
  if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false;
  const n = [...d].map(Number);
  const d1 = dv(n.slice(0, 9), [10, 9, 8, 7, 6, 5, 4, 3, 2]);
  const d2 = dv([...n.slice(0, 9), d1], [11, 10, 9, 8, 7, 6, 5, 4, 3, 2]);
  return d1 === n[9] && d2 === n[10];
}

/** Numérico ou alfanumérico: cada caractere vale o código ASCII menos 48. */
export function cnpjValido(bruto) {
  const c = (bruto || '').toUpperCase().replace(/[^0-9A-Z]/g, '');
  if (!/^[0-9A-Z]{12}\d{2}$/.test(c) || /^(.)\1{13}$/.test(c)) return false;
  const v = [...c].map((ch) => ch.charCodeAt(0) - 48);
  const d1 = dv(v.slice(0, 12), [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  const d2 = dv([...v.slice(0, 12), d1], [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  return d1 === v[12] && d2 === v[13];
}

/** '' quando está certo (ou vazio, que é outro aviso); senão, a frase do problema. */
export function erroDeFormato(formato, valor) {
  const t = (valor || '').trim();
  if (!t || !formato) return '';
  if (formato === 'cpf') return cpfValido(t) ? '' : 'CPF inválido: confira os números.';
  if (formato === 'cnpj') return cnpjValido(t) ? '' : 'CNPJ inválido: confira os números e letras.';
  if (formato === 'cep') return t.replace(/\D/g, '').length === 8 ? '' : 'CEP precisa de 8 números.';
  if (formato === 'telefone') {
    const n = t.replace(/\D/g, '').length;
    return n === 10 || n === 11 ? '' : 'Telefone precisa do DDD e 8 ou 9 números.';
  }
  if (formato === 'email') return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t) ? '' : 'E-mail inválido.';
  return '';
}
