// Regras dos dados dos clientes. Não acessa a internet nem a tela.

export const PONTOS_SUGERIDOS = ['Primeiro contato', 'Aguardando documentos', 'Em preparação', 'Em andamento', 'Concluído'];

export function hoje() {
  const d = new Date(), z = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
}

export function dataValida(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + 'T12:00:00Z');
  return !isNaN(d) && d.toISOString().slice(0, 10) === s;
}

export const mostrarData = s => dataValida(s) ? s.split('-').reverse().join('/') : '';

const texto = v => typeof v === 'string' ? v : v == null ? '' : String(v);
const lista = v => Array.isArray(v) ? v : [];

/** Completa campos em falta sem perder campos que o app não conhece. */
export function arrumar(bruto) {
  const c = bruto && typeof bruto === 'object' ? bruto : {};
  const d = c.dados || {}, e = c.estado || {};
  return {
    ...c,
    versao: c.versao || 1,
    dados: { ...d, id: texto(d.id), nome: texto(d.nome), nacionalidade: texto(d.nacionalidade),
      linguas: lista(d.linguas).map(texto), endereco: texto(d.endereco), telefone: texto(d.telefone) },
    estado: { ...e, ponto: texto(e.ponto), entrouEm: texto(e.entrouEm), previsaoSaida: texto(e.previsaoSaida) },
    historico: lista(c.historico).map((h, i) => ({ ...h, id: texto(h.id) || `sem-id-${i}`, data: texto(h.data),
      resumo: texto(h.resumo), registradoEm: texto(h.registradoEm) })),
    drive: { ...(c.drive || {}), pastaId: texto(c.drive?.pastaId) },
  };
}

export const novoIdHistorico = () => 'h' + crypto.randomUUID().slice(0, 8);

export function proximoId(ids) {
  const maior = ids.reduce((m, id) => Math.max(m, Number(/^C(\d+)$/.exec(id)?.[1] || 0)), 0);
  return 'C' + String(maior + 1).padStart(3, '0');
}

export const normalizar = s => texto(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

const LIGACOES = new Set(['de', 'da', 'do', 'das', 'dos', 'e']);
const palavras = s => normalizar(s).split(' ').filter(p => p && !LIGACOES.has(p));

function distancia(a, b) {
  let linha = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const nova = [i];
    for (let j = 1; j <= b.length; j++)
      nova[j] = Math.min(linha[j] + 1, nova[j - 1] + 1, linha[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    linha = nova;
  }
  return linha[b.length];
}

const quaseIgual = (a, b) => a === b ||
  (Math.min(a.length, b.length) >= 4 && distancia(a, b) <= (Math.min(a.length, b.length) >= 7 ? 2 : 1));

/** Clientes que podem ser a mesma pessoa. Prefere avisar a mais do que deixar passar. */
export function parecidos(nome, clientes) {
  const a = palavras(nome);
  if (!a.length) return [];
  return clientes.filter(c => {
    const b = palavras(c.dados.nome);
    if (!b.length) return false;
    const comuns = a.filter(p => b.some(q => quaseIgual(p, q))).length;
    return comuns >= Math.min(2, a.length, b.length);
  });
}

export function procurar(busca, clientes) {
  const p = normalizar(busca).split(' ').filter(Boolean);
  return clientes.filter(c => {
    const alvo = normalizar(`${c.dados.id} ${c.dados.nome} ${c.dados.telefone} ${c.dados.telefone.replace(/\D/g, '')}`);
    return p.every(x => alvo.includes(x));
  });
}

export const ordenarHistorico = h => [...h].sort((a, b) =>
  b.data.localeCompare(a.data) || b.registradoEm.localeCompare(a.registradoEm));

/** Devolve a mensagem do primeiro problema, ou '' se estiver tudo certo. */
export function validar(grupo, v) {
  if (grupo === 'dados' && !v.nome.trim()) return 'Escreva o nome do cliente.';
  if (grupo === 'estado') {
    for (const [k, nome] of [['entrouEm', 'Quando entrou neste estado'], ['previsaoSaida', 'Expectativa de saída']])
      if (v[k] && !dataValida(v[k])) return `A data em "${nome}" não é válida.`;
    if (v.entrouEm && v.previsaoSaida && v.previsaoSaida < v.entrouEm)
      return 'A expectativa de saída não pode ser antes da entrada neste estado.';
  }
  if (grupo === 'historico') for (const h of v) {
    if (!h.resumo.trim()) return 'Há um registro sem texto. Escreva o resumo ou remova o registro.';
    if (!dataValida(h.data)) return 'Há um registro com data inválida.';
  }
  return '';
}

export const igual = (a, b) => JSON.stringify(canonico(a)) === JSON.stringify(canonico(b));
const canonico = v => Array.isArray(v) ? v.map(canonico)
  : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, canonico(v[k])])) : v;

/**
 * Junta duas versões do histórico que partiram da mesma base.
 * Se o mesmo registro mudou dos dois lados, devolve null ou, com preferirMeu, fica o meu.
 */
export function juntarHistorico(base, atual, meu, preferirMeu = false) {
  const mapa = l => new Map(l.map(h => [h.id, h]));
  const B = mapa(base), A = mapa(atual), M = mapa(meu), saida = [];
  for (const id of new Set([...A.keys(), ...M.keys(), ...B.keys()])) {
    const b = B.get(id), a = A.get(id), m = M.get(id);
    let r;
    if (igual(a ?? null, m ?? null)) r = a;
    else if (igual(a ?? null, b ?? null)) r = m;
    else if (igual(m ?? null, b ?? null)) r = a;
    else if (preferirMeu) r = m ?? a;
    else return null;
    if (r) saida.push(r);
  }
  return ordenarHistorico(saida);
}
