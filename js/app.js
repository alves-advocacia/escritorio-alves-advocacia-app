import * as M from './modelo.js';
import { RepositorioGitHub, RepositorioTeste, ErroConflito, ErroAcesso } from './repositorio.js';
import { DriveGoogle, DriveTeste, ErroDriveLogin, ehPasta, idDaPasta } from './drive.js';
import { CLIENTES_TESTE } from './teste-dados.js';

const RAIZ = document.getElementById('app'), GUARDA = 'alves-chave-github';
const TELAS = { dados: 'Dados do cliente', estado: 'Estado do processo', historico: 'Histórico', arquivos: 'Arquivos', novo: 'Novo cliente' };
const s = { repo: null, drive: null, teste: false, clientes: [], config: {}, problemas: [], tela: 'dados', id: null, sujo: false, busca: '', caminho: [] };

/** Cria um elemento. Textos entram sempre como texto, nunca como HTML. */
function el(tag, attrs = {}, ...filhos) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'value') e.value = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...filhos.flat().filter(f => f != null && f !== false));
  return e;
}
const botao = (texto, onclick, classe) => el('button', { type: 'button', class: classe, onclick }, texto);
const campo = (rotulo, entrada, ajuda) => el('label', {}, rotulo, ajuda && el('small', {}, ajuda), entrada);

let relogio;
function avisar(texto, mau = false) {
  const a = document.getElementById('aviso');
  a.textContent = texto; a.className = mau ? 'mau' : ''; a.hidden = false;
  clearTimeout(relogio); relogio = setTimeout(() => { a.hidden = true; }, mau ? 9000 : 4500);
}

/** Pergunta com opções. Devolve o valor escolhido, ou null se cancelar. */
function perguntar(titulo, texto, opcoes, cancelar = 'Cancelar') {
  return new Promise(ok => {
    let r = null;
    const d = el('dialog', { 'aria-labelledby': 'pergunta', onclose: () => { d.remove(); ok(r); } },
      el('div', {}, el('h2', { id: 'pergunta' }, titulo), el('p', {}, texto),
        el('div', { class: 'opcoes' }, opcoes.map(([nome, valor, classe]) => botao(nome, () => { r = valor; d.close(); }, classe)),
          botao(cancelar, () => d.close(), 'simples'))));
    document.body.append(d); d.showModal();
  });
}

async function podeSair() {
  if (!s.sujo) return true;
  const r = await perguntar('Há alterações não salvas', 'Se sair agora, perde o que escreveu nesta tela.', [['Sair sem salvar', true]], 'Continuar aqui');
  if (r) s.sujo = false;
  return !!r;
}
addEventListener('beforeunload', e => { if (s.sujo) e.preventDefault(); });

async function ocupado(bt, texto, fazer) {
  const antes = bt.textContent; bt.disabled = true; bt.textContent = texto;
  try { return await fazer(); } finally { bt.disabled = false; bt.textContent = antes; }
}

const atual = () => s.clientes.find(c => c.dados.id === s.id);
function trocar(cliente) {
  s.clientes = [...s.clientes.filter(c => c.dados.id !== cliente.dados.id), cliente]
    .sort((a, b) => a.dados.nome.localeCompare(b.dados.nome, 'pt'));
}
async function recarregar() { Object.assign(s, await s.repo.carregar()); s.drive.esperada = s.config.drive?.conta || ''; }

async function ir(tela, id = s.id) {
  if (!await podeSair()) return;
  Object.assign(s, { tela, id: tela === 'novo' ? null : id, caminho: [] });
  desenhar(); scrollTo(0, 0);
}

// ---------- Entrada ----------
function telaEntrada(mensagem = '') {
  const chave = el('input', { type: 'password', autocomplete: 'off', required: true });
  const lembrar = el('input', { type: 'checkbox' });
  const erro = el('p', { class: 'erro', role: 'alert' }, mensagem);
  const entrar = el('button', { class: 'forte' }, 'Entrar');
  RAIZ.replaceChildren(el('div', { class: 'entrada' }, el('form', { onsubmit: async e => {
    e.preventDefault(); erro.textContent = '';
    const v = chave.value.trim();
    try {
      await ocupado(entrar, 'A entrar…', () => abrir(new RepositorioGitHub(v), false));
      (lembrar.checked ? localStorage : sessionStorage).setItem(GUARDA, v);
    } catch (x) { erro.textContent = x.message; }
  } },
    el('div', { class: 'marca-nome' }, 'ALVES', el('span', {}, 'ADVOCACIA')),
    campo('Chave de acesso do GitHub', chave, 'É ela que abre os dados dos clientes. Não a partilhe.'),
    el('label', { class: 'marca' }, lembrar, 'Lembrar neste computador (só se for de uso exclusivo seu)'),
    erro, entrar,
    botao('Experimentar com clientes inventados', () => abrir(new RepositorioTeste(CLIENTES_TESTE), true)))));
}

async function abrir(repo, teste) {
  const r = await repo.carregar();
  Object.assign(s, r, { repo, teste, tela: 'dados', id: null, sujo: false, busca: '', caminho: [],
    drive: teste ? new DriveTeste() : new DriveGoogle(r.config.google?.clientId, r.config.drive?.conta) });
  desenhar();
}

async function sair() {
  if (!await podeSair()) return;
  localStorage.removeItem(GUARDA); sessionStorage.removeItem(GUARDA);
  Object.assign(s, { repo: null, drive: null, clientes: [], config: {}, id: null });
  telaEntrada();
}

// ---------- Moldura ----------
function desenhar() {
  const c = atual();
  const corpo = s.tela === 'novo' ? telaNovo() : s.tela === 'ligacoes' ? telaLigacoes()
    : c ? [cabecalho(c), { dados: fichaDados, estado: fichaEstado, historico: fichaHistorico, arquivos: fichaArquivos }[s.tela](c)] : telaLista();
  RAIZ.replaceChildren(el('div', { class: 'sistema' },
    el('aside', {}, el('div', { class: 'marca-nome' }, 'ALVES', el('span', {}, 'ADVOCACIA')),
      el('nav', { 'aria-label': 'Telas' }, Object.entries(TELAS).map(([k, nome]) =>
        el('button', { type: 'button', class: k === 'novo' && 'novo', 'aria-current': s.tela === k && 'page', onclick: () => ir(k) }, nome))),
      el('div', { class: 'rodape' }, botao('Ligações', () => ir('ligacoes')),
        botao('Atualizar lista', async () => { if (await podeSair()) try { await recarregar(); desenhar(); avisar('Lista atualizada.'); } catch (e) { falhou(e); } }),
        botao(s.teste ? 'Sair do teste' : 'Sair', sair))),
    el('main', {},
      s.teste && el('p', { class: 'teste' }, 'Modo de teste: clientes inventados. Nada do que fizer aqui é guardado.'),
      s.problemas.length > 0 && el('p', { class: 'problema' }, `Não consegui ler: ${s.problemas.join(', ')}. Estes clientes não aparecem na lista.`),
      corpo)));
}

const cabecalho = c => el('div', { class: 'topo' },
  el('div', {}, el('h1', {}, c.dados.nome), el('p', { class: 'fraco' }, `${c.dados.id} · ${TELAS[s.tela]}`)),
  botao('Trocar de cliente', () => ir(s.tela, null)));

function falhou(e) {
  console.error(e);
  avisar(e.message || 'Algo correu mal. Tente de novo.', true);
  if (e instanceof ErroAcesso && !s.repo) telaEntrada(e.message);
}

// ---------- Lista ----------
function telaLista() {
  const ult = c => M.ordenarHistorico(c.historico)[0];
  const passou = c => c.estado.previsaoSaida && c.estado.previsaoSaida < M.hoje();
  const colunas = {
    dados: [['Nacionalidade', c => c.dados.nacionalidade], ['Línguas', c => c.dados.linguas.join(', ')], ['Telefone', c => c.dados.telefone]],
    estado: [['Ponto do processo', c => c.estado.ponto], ['Entrou em', c => M.mostrarData(c.estado.entrouEm)],
      ['Expectativa de saída', c => passou(c) ? el('span', { class: 'passou' }, `${M.mostrarData(c.estado.previsaoSaida)} (já passou)`) : M.mostrarData(c.estado.previsaoSaida)]],
    historico: [['Último registro', c => M.mostrarData(ult(c)?.data)], ['Resumo', c => { const t = ult(c)?.resumo || ''; return t.length > 110 ? t.slice(0, 110) + '…' : t; }]],
    arquivos: [['Pasta no Drive', c => c.drive.pastaId ? 'Ligada' : 'Sem pasta']],
  }[s.tela];
  const corpo = el('tbody'), vazio = el('p', { class: 'vazio' });
  const preencher = () => {
    const l = M.procurar(s.busca, s.clientes);
    corpo.replaceChildren(...l.map(c => el('tr', {}, el('td', {}, c.dados.id),
      el('td', {}, botao(c.dados.nome || '(sem nome)', () => ir(s.tela, c.dados.id), 'simples')), colunas.map(([, f]) => el('td', {}, f(c) || '')))));
    vazio.hidden = l.length > 0;
    vazio.textContent = s.clientes.length ? 'Nenhum cliente encontrado com essa busca.' : 'Ainda não há clientes. Use "Novo cliente" para criar o primeiro.';
  };
  const busca = el('input', { type: 'search', value: s.busca, placeholder: 'Procurar por nome, número ou telefone', 'aria-label': 'Procurar cliente',
    oninput: e => { s.busca = e.target.value; preencher(); } });
  preencher();
  return [el('div', { class: 'topo' }, el('div', {}, el('h1', {}, TELAS[s.tela]), el('p', { class: 'fraco' }, 'Escolha o cliente.'))),
    el('div', { class: 'busca' }, busca),
    el('div', { class: 'tabela' }, el('table', {}, el('thead', {}, el('tr', {}, ['N.º', 'Cliente', ...colunas.map(c => c[0])].map(t => el('th', { scope: 'col' }, t)))), corpo), vazio)];
}

// ---------- Fichas editáveis ----------
function formulario(c, grupo, conteudo, ler) {
  const erro = el('p', { class: 'erro', role: 'alert' }), salvar = el('button', { class: 'forte' }, 'Salvar');
  const f = el('form', { class: 'ficha', oninput: () => { s.sujo = true; }, onsubmit: async e => {
    e.preventDefault();
    const novo = ler(); erro.textContent = M.validar(grupo, novo);
    if (erro.textContent) return;
    f.inert = true;
    try { await ocupado(salvar, 'A salvar…', () => gravar(c, grupo, novo)); }
    catch (x) { erro.textContent = `${x.message} O que escreveu continua aqui.`; }
    finally { f.inert = false; }
  } }, conteudo, erro, el('div', { class: 'acoes' }, salvar));
  return f;
}

async function gravar(c, grupo, novo) {
  const id = c.dados.id;
  const fim = cliente => { trocar(cliente); s.sujo = false; desenhar(); avisar(s.teste ? 'Salvo (só neste teste).' : 'Salvo no GitHub.'); };
  try { fim(await s.repo.gravarGrupo(id, grupo, c[grupo], novo)); }
  catch (e) {
    if (!(e instanceof ErroConflito)) throw e;
    const r = await perguntar('Este registro mudou noutro lugar', 'Alguém (ou o Claude) alterou estes mesmos dados depois de você abrir a tela. Qual versão deve ficar?',
      [['Ver a versão mais recente e descartar a minha', 'ver'], ['Ficar com a minha versão', 'minha']]);
    if (r === 'minha') fim(await s.repo.gravarGrupo(id, grupo, c[grupo], novo, true));
    else if (r === 'ver') { await recarregar(); s.sujo = false; desenhar(); }
    else throw new Error('Não foi salvo.');
  }
}

function camposDados(d) {
  const i = {
    nome: el('input', { value: d.nome, autocomplete: 'off', maxlength: 200 }),
    nacionalidade: el('input', { value: d.nacionalidade, autocomplete: 'off' }),
    linguas: el('input', { value: d.linguas.join(', '), autocomplete: 'off' }),
    endereco: el('textarea', { value: d.endereco, rows: 2 }),
    telefone: el('input', { type: 'tel', value: d.telefone, autocomplete: 'off' }),
  };
  return { campos: [campo('Nome', i.nome),
    el('div', { class: 'dois' }, campo('Nacionalidade', i.nacionalidade), campo('Línguas', i.linguas, 'Separe com vírgulas')),
    campo('Endereço', i.endereco), campo('Telefone', i.telefone)],
  ler: () => ({ ...d, nome: i.nome.value.trim(), nacionalidade: i.nacionalidade.value.trim(), endereco: i.endereco.value.trim(),
    telefone: i.telefone.value.trim(), linguas: i.linguas.value.split(',').map(x => x.trim()).filter(Boolean) }) };
}

function fichaDados(c) {
  const { campos, ler } = camposDados(c.dados);
  return formulario(c, 'dados', [campo('ID', el('input', { value: c.dados.id, readonly: true }), 'Criado pelo sistema, não muda'), ...campos], ler);
}

function fichaEstado(c) {
  const e = c.estado;
  const ponto = el('input', { value: e.ponto, list: 'pontos', autocomplete: 'off', onchange: () => {
    if (ponto.value.trim() !== e.ponto && entrou.value === e.entrouEm) entrou.value = M.hoje(); } });
  const entrou = el('input', { type: 'date', value: e.entrouEm }), sai = el('input', { type: 'date', value: e.previsaoSaida });
  return formulario(c, 'estado', [
    campo('Em que ponto está o processo', ponto, 'Escolha uma sugestão ou escreva outro'),
    el('datalist', { id: 'pontos' }, M.PONTOS_SUGERIDOS.map(p => el('option', { value: p }))),
    el('div', { class: 'dois' }, campo('Quando entrou neste estado', entrou, 'Passa para hoje se mudar o ponto'), campo('Expectativa de quando sairá', sai, 'Pode ficar vazio')),
  ], () => ({ ...e, ponto: ponto.value.trim(), entrouEm: entrou.value, previsaoSaida: sai.value }));
}

function fichaHistorico(c) {
  const caixa = el('div'), linhas = [];
  const vazio = el('p', { class: 'vazio' }, 'Ainda não há registros para este cliente.');
  const linha = (h, noTopo) => {
    const data = el('input', { type: 'date', value: h.data }), resumo = el('textarea', { value: h.resumo, rows: 3 });
    const l = { ler: () => ({ ...h, data: data.value, resumo: resumo.value.trim() }) };
    const dom = el('div', { class: 'registro' }, campo('Data', data), campo('Resumo', resumo),
      el('div', { class: 'fim' }, el('span', { class: 'fraco' }, h.registradoEm ? `Registrado em ${M.mostrarData(h.registradoEm)}` : ''),
        botao('Remover', async () => {
          if (resumo.value.trim() && !await perguntar('Remover este registro?', 'Só desaparece de vez quando você salvar.', [['Remover', true]])) return;
          linhas.splice(linhas.indexOf(l), 1); dom.remove(); s.sujo = true; vazio.hidden = linhas.length > 0;
        }, 'simples')));
    if (noTopo) { linhas.unshift(l); caixa.prepend(dom); resumo.focus(); } else { linhas.push(l); caixa.append(dom); }
    vazio.hidden = true;
  };
  M.ordenarHistorico(c.historico).forEach(h => linha(h, false));
  return formulario(c, 'historico', [
    el('div', { class: 'acoes' }, botao('Adicionar registro', () => {
      s.sujo = true; linha({ id: M.novoIdHistorico(), data: M.hoje(), resumo: '', registradoEm: M.hoje() }, true); })),
    vazio, caixa], () => M.ordenarHistorico(linhas.map(l => l.ler())));
}

// ---------- Arquivos ----------
async function raizDoDrive() {
  const d = s.config.drive || {};
  if (d.pastaRaizId) return d.pastaRaizId;
  const id = await s.drive.pastaRaiz(d.nomePastaRaiz || 'Clientes - Alves Advocacia');
  s.config = await s.repo.gravarConfig(c => { c.drive = { ...c.drive, pastaRaizId: id }; return c; });
  return id;
}
async function criarPasta(c) {
  const pastaId = await s.drive.pastaDoCliente(c, await raizDoDrive());
  const novo = await s.repo.gravarGrupo(c.dados.id, 'drive', c.drive, { ...c.drive, pastaId });
  trocar(novo); return novo;
}

function fichaArquivos(c) {
  const ficha = el('div', { class: 'ficha' });
  const tentar = (bt, texto, fazer) => ocupado(bt, texto, fazer).catch(e => { falhou(e); if (e instanceof ErroDriveLogin) mostrar(); });
  const acao = (nome, texto, fazer, classe) => { const b = botao(nome, () => tentar(b, texto, fazer), classe); return b; };

  function mostrar() {
    if (!s.drive.configurado) return ficha.replaceChildren(el('p', {}, 'O Google Drive ainda não está ligado ao sistema. Falta indicar a identificação do Google.'),
      el('div', { class: 'acoes' }, botao('Abrir Ligações', () => ir('ligacoes'), 'forte')));
    if (!s.drive.ligado) return ficha.replaceChildren(el('p', {}, 'Entre com a conta Google do escritório para ver os arquivos.'),
      el('div', { class: 'acoes' }, acao('Entrar no Google Drive', 'A abrir…', async () => { await s.drive.ligar(); mostrar(); }, 'forte')));
    if (!c.drive.pastaId) return escolher();
    listar();
  }

  function escolher() {
    ficha.chamada = null;
    const link = el('input', { autocomplete: 'off' }), tinha = !!c.drive.pastaId;
    ficha.replaceChildren(el('p', {}, tinha ? 'Escolha outra pasta para este cliente. A pasta atual e os arquivos dela não são apagados nem movidos.' : 'Este cliente ainda não tem pasta no Drive.'),
      el('div', { class: 'acoes' }, acao('Criar pasta', 'A criar…', async () => { await criarPasta(c); s.caminho = []; desenhar(); avisar('Pasta criada no Drive.'); }, 'forte'),
        tinha && botao('Voltar', listar)),
      campo('Ou use uma pasta que já existe', link, 'Cole aqui o link da pasta do Drive'),
      el('div', { class: 'acoes' }, acao('Usar esta pasta', 'A verificar…', async () => {
        const id = idDaPasta(link.value); if (!id) throw new Error('Não reconheci esse link de pasta.');
        const p = await s.drive.verPasta(id);
        if (!await perguntar('Usar esta pasta?', `Pasta "${p.name}" para o cliente ${c.dados.nome}.`, [['Usar esta pasta', true, 'forte']])) return;
        trocar(await s.repo.gravarGrupo(c.dados.id, 'drive', c.drive, { ...c.drive, pastaId: id })); s.caminho = []; desenhar();
      })));
  }

  async function listar() {
    const pasta = s.caminho.at(-1)?.id || c.drive.pastaId, chamada = Symbol(); ficha.chamada = chamada;
    ficha.replaceChildren(el('p', { class: 'fraco' }, 'A ler os arquivos…'));
    let l;
    try { l = await s.drive.listar(pasta); } catch (e) {
      if (ficha.chamada !== chamada) return;
      if (e instanceof ErroDriveLogin) { falhou(e); return mostrar(); }
      return ficha.replaceChildren(el('p', { class: 'erro' }, e.message), el('p', { class: 'fraco' }, s.drive.conta && `Conta Google em uso: ${s.drive.conta}`),
        el('div', { class: 'acoes' }, botao('Tentar de novo', listar), botao('Escolher outra pasta', escolher), botao('Mudar a conta Google', () => ir('ligacoes'))));
    }
    if (ficha.chamada !== chamada) return;
    const enviar = el('input', { type: 'file', multiple: true, hidden: true, onchange: () => tentar(btEnviar, 'A enviar…', async () => {
      const nomes = new Set(l.map(a => a.name)), arquivos = [...enviar.files]; let n = 0;
      try {
        for (const f of arquivos) {
          const igual = l.find(a => a.name === f.name && !ehPasta(a));
          let r = 'novo';
          if (nomes.has(f.name) && igual) r = await perguntar('Já existe um arquivo com este nome', f.name,
            [['Substituir (o Drive guarda a versão anterior por um tempo)', 'troca'], ['Guardar os dois', 'novo']], 'Não enviar este');
          if (!r) continue;
          await (r === 'troca' ? s.drive.atualizar(igual.id, f) : s.drive.enviar(f, pasta)); n++;
        }
      } finally { await listar(); }
      if (n) avisar(n === 1 ? 'Arquivo guardado no Drive.' : `${n} arquivos guardados no Drive.`);
    }) });
    const btEnviar = botao('Enviar arquivo', () => enviar.click(), 'forte');
    const passo = (nome, n) => n === s.caminho.length ? el('strong', {}, nome) : botao(nome, () => { s.caminho.length = n; listar(); }, 'simples');
    ficha.replaceChildren(
      el('div', { class: 'acoes' }, btEnviar, enviar, botao('Atualizar', listar),
        !s.teste && el('a', { class: 'bt', target: '_blank', rel: 'noopener', href: `https://drive.google.com/drive/folders/${encodeURIComponent(pasta)}` }, 'Abrir pasta no Drive'),
        botao('Mudar pasta', escolher, 'simples')),
      el('div', { class: 'caminho' }, passo('Pasta do cliente', 0), s.caminho.map((p, i) => ['›', passo(p.nome, i + 1)]).flat()),
      l.length ? el('div', { class: 'tabela' }, el('table', {}, el('thead', {}, el('tr', {}, ['Nome', 'Alterado em', 'Tamanho', ''].map(t => el('th', { scope: 'col' }, t)))),
        el('tbody', {}, l.map(a => el('tr', {},
          el('td', {}, ehPasta(a) ? botao(`📁 ${a.name}`, () => { s.caminho.push({ id: a.id, nome: a.name }); listar(); }, 'simples') : a.name),
          el('td', {}, a.modifiedTime ? new Date(a.modifiedTime).toLocaleDateString('pt-PT') : ''),
          el('td', {}, tamanho(a.size)),
          el('td', {}, !ehPasta(a) && el('div', { class: 'acoes' },
            /^https:\/\//.test(a.webViewLink || '') && el('a', { class: 'bt', target: '_blank', rel: 'noopener', href: a.webViewLink }, 'Abrir'),
            acao('Baixar', 'A baixar…', async () => descarregar(await s.drive.baixar(a)))))))))) : el('p', { class: 'vazio' }, 'Esta pasta está vazia.'));
  }
  mostrar();
  return ficha;
}
const tamanho = n => !n ? '' : n < 1048576 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1048576).toFixed(1).replace('.', ',')} MB`;
function descarregar({ nome, blob }) {
  const url = URL.createObjectURL(blob), a = el('a', { href: url, download: nome });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000);
}

// ---------- Novo cliente ----------
function telaNovo() {
  const { campos, ler } = camposDados(M.arrumar({}).dados);
  const erro = el('p', { class: 'erro', role: 'alert' }), criar = el('button', { class: 'forte' }, 'Criar cliente');
  const f = el('form', { class: 'ficha', oninput: () => { s.sujo = true; }, onsubmit: async e => {
    e.preventDefault();
    const novo = ler(); erro.textContent = M.validar('dados', novo);
    if (erro.textContent) return;
    f.inert = true;
    try { await ocupado(criar, 'A criar…', () => criarCliente(novo)); }
    catch (x) { erro.textContent = x.message; } finally { f.inert = false; }
  } }, campos, erro, el('div', { class: 'acoes' }, criar));
  return [el('div', { class: 'topo' }, el('div', {}, el('h1', {}, 'Novo cliente'),
    el('p', { class: 'fraco' }, 'Cria a ficha no GitHub e uma pasta no Google Drive.'))), f];
}

async function criarCliente(dados) {
  let falhaDrive = s.drive.configurado ? '' : 'O Google Drive ainda não está ligado.';
  if (!falhaDrive) try { await s.drive.ligar(); } catch (e) { falhaDrive = e.message; }
  if (falhaDrive && !await perguntar('A pasta no Drive não pode ser criada agora', `${falhaDrive} Pode criar só a ficha e fazer a pasta depois, na tela Arquivos.`,
    [['Criar só a ficha por agora', true]])) return;

  await recarregar();
  const iguais = M.parecidos(dados.nome, s.clientes);
  if (iguais.length) {
    const r = await perguntar('Já existe cliente com nome parecido', `Você escreveu "${dados.nome}". É um destes?`,
      [...iguais.map(c => [[c.dados.id, c.dados.nome, c.dados.nacionalidade, c.dados.telefone].filter(Boolean).join(' · '), c.dados.id]), ['Não, é outra pessoa: criar novo', true, 'forte']]);
    if (!r) return;
    if (r !== true) { s.sujo = false; return ir('dados', r); }
  }
  let c = await s.repo.criar(dados, s.clientes.map(x => x.dados.id));
  trocar(c); s.sujo = false;
  if (!falhaDrive) try { c = await criarPasta(c); } catch (e) { console.error(e); falhaDrive = e.message; }
  await ir('dados', c.dados.id);
  if (falhaDrive) avisar(`${c.dados.id} criado, mas sem pasta no Drive. Crie-a na tela Arquivos.`, true);
  else avisar(s.teste ? `${c.dados.id} criado só neste teste: nada foi guardado.` : `${c.dados.id} criado, com pasta no Drive.`);
}

// ---------- Ligações ----------
function telaLigacoes() {
  const id = el('input', { value: s.config.google?.clientId || '', autocomplete: 'off' });
  const erro = el('p', { class: 'erro', role: 'alert' }), salvar = el('button', { class: 'forte' }, 'Salvar');
  return [el('div', { class: 'topo' }, el('h1', {}, 'Ligações')), fichaDrive(), !s.teste && el('form', { class: 'ficha', oninput: () => { s.sujo = true; }, onsubmit: async e => {
    e.preventDefault(); const v = id.value.trim();
    erro.textContent = v && !/^[\w-]+\.apps\.googleusercontent\.com$/.test(v) ? 'Deve terminar em ".apps.googleusercontent.com".' : '';
    if (erro.textContent) return;
    try {
      await ocupado(salvar, 'A salvar…', async () => { s.config = await s.repo.gravarConfig(c => { c.google = { ...c.google, clientId: v }; return c; }); });
      s.drive = new DriveGoogle(v, s.config.drive?.conta); s.sujo = false; desenhar(); avisar('Salvo no GitHub.');
    } catch (x) { erro.textContent = x.message; }
  } }, el('p', {}, 'GitHub: ligado.'), campo('Identificação do Google (Client ID)', id, 'Permite abrir e guardar arquivos no Drive'), erro, el('div', { class: 'acoes' }, salvar))].filter(Boolean);
}

function fichaDrive() {
  const d = s.config.drive || {}, erro = el('p', { class: 'erro', role: 'alert' }), link = el('input', { autocomplete: 'off' });
  const acao = (nome, texto, fazer, classe) => {
    const b = botao(nome, () => { erro.textContent = ''; return ocupado(b, texto, fazer).catch(e => { console.error(e); erro.textContent = e.message; }); }, classe); return b; };
  const gravar = async mudanca => {
    s.config = await s.repo.gravarConfig(c => { c.drive = { ...c.drive, ...mudanca }; return c; });
    s.drive.esperada = s.config.drive.conta || '';
  };
  const salvo = s.teste ? 'Mudado (só neste teste).' : 'Salvo no GitHub.';

  async function mudarConta() {
    if (!await podeSair()) return;
    await s.drive.ligar(true);
    const nova = s.drive.conta;
    if (nova === d.conta) { desenhar(); return avisar(`O sistema já usa ${nova}.`); }
    const n = s.clientes.filter(c => c.drive.pastaId).length;
    if (!await perguntar(`Usar ${nova}?`, `As pastas dos novos clientes passam a ser criadas nesta conta. Nada é movido nem apagado.${n ? ` As pastas dos ${n} clientes que já as têm só abrem se estiverem nesta conta ou partilhadas com ela.` : ''}`,
      [['Usar esta conta', true, 'forte']])) { s.drive.desligar(); return desenhar(); }
    let raiz = d.pastaRaizId || '';
    if (raiz && d.conta) raiz = '';
    if (raiz) try { await s.drive.verPasta(raiz); } catch { raiz = ''; }
    await gravar({ conta: nova, pastaRaizId: raiz });
    desenhar(); avisar(salvo);
  }
  async function mudarRaiz() {
    const id = idDaPasta(link.value); if (!id) throw new Error('Não reconheci esse link de pasta.');
    await s.drive.ligar();
    const p = await s.drive.verPasta(id);
    if (!await perguntar('Usar esta pasta principal?', `As pastas dos novos clientes serão criadas dentro de "${p.name}". As que já existem ficam onde estão.`, [['Usar esta pasta', true, 'forte']])) return;
    await gravar({ pastaRaizId: id, nomePastaRaiz: p.name });
    desenhar(); avisar(salvo);
  }
  if (!s.drive.configurado) return el('div', { class: 'ficha' }, el('h2', {}, 'Google Drive'), el('p', {}, 'Primeiro preencha a identificação do Google, abaixo.'));
  return el('div', { class: 'ficha' }, el('h2', {}, 'Google Drive'),
    el('p', {}, 'Conta do sistema: ', el('strong', {}, d.conta || 'ainda não escolhida')),
    el('div', { class: 'acoes' }, acao(d.conta ? 'Mudar a conta Google' : 'Escolher a conta Google', 'A abrir…', mudarConta, 'forte')),
    el('p', {}, 'Pasta principal: ', el('strong', {}, d.nomePastaRaiz || 'Clientes - Alves Advocacia'), !d.pastaRaizId && ' (criada quando for precisa)'),
    campo('Mudar a pasta principal', link, 'Cole aqui o link da pasta do Drive onde ficam as pastas dos clientes'),
    el('div', { class: 'acoes' }, acao('Usar esta pasta', 'A verificar…', mudarRaiz)), erro);
}

// ---------- Início ----------
const guardada = sessionStorage.getItem(GUARDA) || localStorage.getItem(GUARDA);
if (guardada) {
  RAIZ.replaceChildren(el('p', { class: 'vazio' }, 'A abrir…'));
  abrir(new RepositorioGitHub(guardada), false).catch(e => {
    if (e instanceof ErroAcesso) { sessionStorage.removeItem(GUARDA); localStorage.removeItem(GUARDA); }
    telaEntrada(e.message);
  });
} else telaEntrada();
