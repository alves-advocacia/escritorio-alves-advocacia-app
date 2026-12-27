// Onde os clientes são guardados: GitHub (de verdade) ou memória (teste).
import { arrumar, igual, juntarHistorico, proximoId } from './modelo.js';

export class ErroConflito extends Error {}
export class ErroJaExiste extends Error {}
export class ErroAcesso extends Error {}

const CAMINHO = id => `clientes/${id}.json`;
const NOMES = { dados: 'dados', estado: 'estado', historico: 'histórico', drive: 'pasta do Drive' };

class Repositorio {
  /** Grava só um grupo, a partir da versão mais recente, sem apagar o que mudou noutro lugar. */
  async gravarGrupo(id, grupo, base, novo, forcar = false) {
    for (let tentativa = 0; ; tentativa++) {
      const { json, sha } = await this.ler(CAMINHO(id));
      const atual = arrumar(json);
      let valor = novo;
      if (!igual(atual[grupo], base)) {
        valor = grupo === 'historico' ? juntarHistorico(base, atual.historico, novo, forcar) : forcar ? novo : null;
        if (!valor) throw new ErroConflito('Este registro foi alterado noutro lugar.');
      }
      const cliente = { ...atual, [grupo]: valor };
      try {
        await this.gravar(CAMINHO(id), cliente, sha, `${id}: atualiza ${NOMES[grupo]}`);
        return cliente;
      } catch (e) {
        if (!(e instanceof ErroConflito) || tentativa >= 2) throw e;
      }
    }
  }

  async criar(dados, idsUsados) {
    const usados = [...idsUsados];
    for (let i = 0; i < 5; i++) {
      const id = proximoId(usados);
      const cliente = arrumar({ dados: { ...dados, id } });
      try {
        await this.gravar(CAMINHO(id), cliente, null, `${id}: novo cliente`);
        return cliente;
      } catch (e) {
        if (!(e instanceof ErroJaExiste)) throw e;
        usados.push(id);
      }
    }
    throw new Error('Não consegui reservar um número para o cliente. Tente de novo.');
  }

  async gravarConfig(mudar) {
    let atual = { json: { versao: 1 }, sha: null };
    try { atual = await this.ler('config.json'); } catch (e) { if (!e.naoExiste) throw e; }
    const config = mudar(structuredClone(atual.json));
    await this.gravar('config.json', config, atual.sha, 'Atualiza configuração');
    return config;
  }
}

function interpretar(arquivos) {
  const clientes = [], problemas = [];
  for (const { nome, texto } of arquivos) {
    try {
      const c = arrumar(JSON.parse(texto));
      if (`${c.dados.id}.json` !== nome) throw new Error('número diferente do nome do arquivo');
      clientes.push(c);
    } catch { problemas.push(nome); }
  }
  clientes.sort((a, b) => a.dados.nome.localeCompare(b.dados.nome, 'pt'));
  return { clientes, problemas };
}

const DONO = 'alves-advocacia', REPO = 'escritorio-alves-advocacia-dados', API = 'https://api.github.com';

const paraBase64 = s => {
  let b = '';
  for (const x of new TextEncoder().encode(s)) b += String.fromCharCode(x);
  return btoa(b);
};
const deBase64 = s => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g, '')), c => c.charCodeAt(0)));

export class RepositorioGitHub extends Repositorio {
  #chave;
  constructor(chave) { super(); this.#chave = chave; }

  async #pedir(caminho, opcoes = {}) {
    let r;
    try {
      r = await fetch(API + caminho, { cache: 'no-store', ...opcoes, headers: {
        Authorization: `Bearer ${this.#chave}`, Accept: 'application/vnd.github+json' } });
    } catch { throw new Error('Sem ligação ao GitHub. Verifique a internet e tente de novo.'); }
    const corpo = await r.json().catch(() => ({}));
    if (r.ok) return corpo;
    if (r.status === 401) throw new ErroAcesso('A chave do GitHub não é válida ou expirou.');
    if (r.status === 409) throw new ErroConflito('O arquivo mudou enquanto era gravado.');
    if (r.status === 422 && /sha/i.test(corpo.message || '')) throw new ErroJaExiste('O arquivo já existe.');
    if (r.status === 403 || r.status === 429)
      throw new ErroAcesso('O GitHub recusou o pedido. A chave precisa de permissão "Contents: Read and write" no repositório de dados.');
    const erro = new Error(`O GitHub respondeu com o erro ${r.status}.`);
    erro.naoExiste = r.status === 404;
    throw erro;
  }

  async carregar() {
    const query = `query($d:String!,$r:String!){repository(owner:$d,name:$r){isPrivate
      pasta:object(expression:"HEAD:clientes"){... on Tree{entries{name object{... on Blob{text isTruncated}}}}}
      config:object(expression:"HEAD:config.json"){... on Blob{text}}}}`;
    const r = await this.#pedir('/graphql', { method: 'POST', body: JSON.stringify({ query, variables: { d: DONO, r: REPO } }) });
    const repo = r.data?.repository;
    if (!repo) throw new ErroAcesso('Esta chave não tem acesso ao repositório de dados.');
    if (!repo.isPrivate) throw new ErroAcesso('ATENÇÃO: o repositório de dados está público. Torne-o privado no GitHub antes de usar o sistema.');
    const arquivos = [];
    for (const e of repo.pasta?.entries || []) {
      if (!e.name.endsWith('.json')) continue;
      const texto = e.object?.isTruncated ? JSON.stringify((await this.ler(`clientes/${e.name}`)).json) : e.object?.text;
      arquivos.push({ nome: e.name, texto });
    }
    let config = {};
    try { config = JSON.parse(repo.config?.text || '{}'); } catch { /* configuração ilegível: segue sem ela */ }
    return { ...interpretar(arquivos), config };
  }

  async ler(caminho) {
    const r = await this.#pedir(`/repos/${DONO}/${REPO}/contents/${caminho}`);
    if (r.content) return { json: JSON.parse(deBase64(r.content)), sha: r.sha };
    const b = await this.#pedir(`/repos/${DONO}/${REPO}/git/blobs/${r.sha}`);
    return { json: JSON.parse(deBase64(b.content)), sha: r.sha };
  }

  async gravar(caminho, json, sha, mensagem) {
    await this.#pedir(`/repos/${DONO}/${REPO}/contents/${caminho}`, { method: 'PUT', body: JSON.stringify({
      message: mensagem, content: paraBase64(JSON.stringify(json, null, 2) + '\n'), ...(sha ? { sha } : {}) }) });
  }
}

export class RepositorioTeste extends Repositorio {
  arquivos = new Map();
  constructor(clientes = [], config = {}) {
    super();
    for (const c of clientes) this.arquivos.set(CAMINHO(c.dados.id), { t: JSON.stringify(c), v: 1 });
    this.arquivos.set('config.json', { t: JSON.stringify(config), v: 1 });
  }
  async carregar() {
    const l = [...this.arquivos].filter(([k]) => k.startsWith('clientes/')).map(([k, a]) => ({ nome: k.slice(9), texto: a.t }));
    return { ...interpretar(l), config: JSON.parse(this.arquivos.get('config.json').t) };
  }
  async ler(caminho) {
    const a = this.arquivos.get(caminho);
    if (!a) throw Object.assign(new Error('Não existe.'), { naoExiste: true });
    return { json: JSON.parse(a.t), sha: a.v };
  }
  async gravar(caminho, json, sha) {
    const a = this.arquivos.get(caminho);
    if (a && !sha) throw new ErroJaExiste('Já existe.');
    if (a && a.v !== sha) throw new ErroConflito('Mudou.');
    this.arquivos.set(caminho, { t: JSON.stringify(json), v: (a?.v || 0) + 1 });
  }
}
