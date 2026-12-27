import * as M from '../js/modelo.js';
import { RepositorioTeste, RepositorioGitHub, ErroConflito, ErroAcesso, ErroJaExiste } from '../js/repositorio.js';
import { DriveGoogle, DriveTeste, ErroDriveLogin, idDaPasta } from '../js/drive.js';
import { CLIENTES_TESTE } from '../js/teste-dados.js';

const casos = [], t = (nome, f) => casos.push([nome, f]);
const ok = (v, m = 'esperava verdadeiro') => { if (!v) throw new Error(m); };
const eq = (a, b) => ok(M.igual(a, b), `recebi ${JSON.stringify(a)}, esperava ${JSON.stringify(b)}`);
const falha = async (f, T) => { try { await f(); } catch (e) { return ok(e instanceof T, `erro errado: ${e.message}`), e; } throw new Error('devia ter falhado'); };
const cli = (id, nome) => M.arrumar({ dados: { id, nome } });
const h = (id, resumo, data = '2026-01-01') => ({ id, data, resumo, registradoEm: data });

t('próximo número não reutiliza', () => { eq(M.proximoId([]), 'C001'); eq(M.proximoId(['C001', 'C009']), 'C010'); eq(M.proximoId(['C999']), 'C1000'); });
t('nomes parecidos', () => {
  const l = [cli('C001', 'Zork Exemplo'), cli('C002', 'José da Silva Teste'), cli('C003', 'Blinora Exemplo'), cli('C004', 'Fantasina Modelo')];
  const ids = n => M.parecidos(n, l).map(c => c.dados.id);
  eq(ids('zork exemplo'), ['C001']); eq(ids('Jose Silva'), ['C002']); eq(ids('Zurk Outro'), []); eq(ids('Fantasino Modelo'), ['C004']);
  eq(ids('Exemplo'), ['C001', 'C003']); eq(ids(''), []);
});
t('procurar ignora acentos', () => eq(M.procurar('jose', [cli('C001', 'José')]).length, 1));
t('datas', () => { ok(M.dataValida('2026-02-28')); ok(!M.dataValida('2026-02-30')); ok(!M.dataValida('')); eq(M.mostrarData('2026-12-27'), '27/12/2026'); });
t('validação', () => { ok(M.validar('dados', { nome: ' ' })); ok(M.validar('estado', { entrouEm: '2026-02-01', previsaoSaida: '2026-01-01' })); ok(M.validar('historico', [h('a', '')])); eq(M.validar('historico', [h('a', 'x')]), ''); });
t('arrumar mantém campos desconhecidos', () => { const c = M.arrumar({ extra: 1, dados: { nif: '1' } }); eq(c.extra, 1); eq(c.dados.nif, '1'); });
t('juntar histórico sem perder nada', () => {
  const b = [h('a', '1'), h('b', '2')];
  eq(M.juntarHistorico(b, [...b, h('c', '3')], [...b, h('d', '4')]).map(x => x.id).sort(), ['a', 'b', 'c', 'd']);
  eq(M.juntarHistorico(b, [h('a', '1')], [h('a', 'novo'), h('b', '2')]), [h('a', 'novo')]);
  eq(M.juntarHistorico(b, [h('a', 'x'), b[1]], [h('a', 'y'), b[1]]), null);
  eq(M.juntarHistorico(b, [h('a', 'x'), b[1], h('c', '3')], [h('a', 'y'), b[1]], true).map(x => x.id + x.resumo).sort(), ['ay', 'b2', 'c3']);
});
t('gravar junta registros feitos em paralelo', async () => {
  const r = new RepositorioTeste(CLIENTES_TESTE), base = (await r.carregar()).clientes.find(c => c.dados.id === 'C001').historico;
  await r.gravarGrupo('C001', 'historico', base, [...base, h('x', 'um')]);
  eq((await r.gravarGrupo('C001', 'historico', base, [...base, h('y', 'dois')])).historico.length, base.length + 2);
});
t('conflito avisa e só força se pedido', async () => {
  const r = new RepositorioTeste(CLIENTES_TESTE), base = (await r.carregar()).clientes.find(c => c.dados.id === 'C001').dados;
  await r.gravarGrupo('C001', 'dados', base, { ...base, telefone: '1' });
  await falha(() => r.gravarGrupo('C001', 'dados', base, { ...base, telefone: '2' }), ErroConflito);
  eq((await r.gravarGrupo('C001', 'dados', base, { ...base, telefone: '2' }, true)).dados.telefone, '2');
});
t('criar salta número já usado noutro lugar', async () => { const r = new RepositorioTeste(CLIENTES_TESTE); eq((await r.criar({ nome: 'N' }, ['C001'])).dados.id, 'C004'); });
t('arquivo estragado não derruba a lista', async () => {
  const r = new RepositorioTeste(CLIENTES_TESTE); r.arquivos.set('clientes/C009.json', { t: '{', v: 1 });
  const x = await r.carregar(); eq(x.clientes.length, 3); eq(x.problemas, ['C009.json']);
});
t('link de pasta', () => { eq(idDaPasta('https://drive.google.com/drive/u/0/folders/1AbCdEfGhIjKl?usp=sharing'), '1AbCdEfGhIjKl'); eq(idDaPasta('olá'), ''); });
t('pasta do cliente não duplica', async () => { const d = new DriveTeste(), z = await d.pastaRaiz('R'), c = cli('C001', 'A'); eq(await d.pastaDoCliente(c, z), await d.pastaDoCliente(c, z)); });

// GitHub e Google simulados: confirmam o que é enviado, sem tocar em nada real.
const simular = async (respostas, f) => {
  const antes = window.fetch, pedidos = [];
  window.fetch = async (url, o = {}) => { pedidos.push({ url: String(url), ...o }); const [st, corpo, hd] = respostas(String(url), o); return new Response(JSON.stringify(corpo), { status: st, headers: hd }); };
  try { await f(pedidos); } finally { window.fetch = antes; }
};
const b64 = o => btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(o))));
t('GitHub: lê e grava com acentos e com a versão certa', () => simular(
  (u, o) => o.method === 'PUT' ? [200, {}] : [200, { content: b64(CLIENTES_TESTE[0]), sha: 'abc' }], async p => {
    const r = new RepositorioGitHub('k'), base = M.arrumar(CLIENTES_TESTE[0]);
    await r.gravarGrupo('C001', 'estado', base.estado, { ...base.estado, ponto: 'Decisão — ação' });
    const c = JSON.parse(p[1].body); eq(c.sha, 'abc'); ok(!c.message.includes('Maria'), 'nome no commit');
    const g = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(c.content), x => x.charCodeAt(0))));
    eq(g.estado.ponto, 'Decisão — ação'); eq(g.dados.nome, 'Maria Exemplo da Silva');
  }));
t('GitHub: repositório vazio abre sem clientes', () => simular(() => [200, { data: { repository: { isPrivate: true, pasta: null, config: null } } }],
  async () => eq((await new RepositorioGitHub('k').carregar()).clientes, [])));
t('GitHub: recusa repositório de dados público', () => simular(() => [200, { data: { repository: { isPrivate: false } } }], () => falha(() => new RepositorioGitHub('k').carregar(), ErroAcesso)));
t('GitHub: chave errada e arquivo existente', async () => {
  await simular(() => [401, {}], () => falha(() => new RepositorioGitHub('k').carregar(), ErroAcesso));
  await simular(() => [422, { message: '"sha" wasn\'t supplied.' }], () => falha(() => new RepositorioGitHub('k').gravar('x', {}, null, 'm'), ErroJaExiste));
});
t('Google: cria pasta, envia arquivo e escapa aspas', async () => {
  const g = window.google;
  window.google = { accounts: { oauth2: { hasGrantedAllScopes: () => true, initTokenClient: o => ({ requestAccessToken: () => o.callback({ access_token: 'z', expires_in: 3600 }) }) } } };
  try { await simular((u, o) => u.includes('/about') ? [200, { user: { emailAddress: 'A@exemplo.test' } }] : u.includes('upload') ? [200, {}, { Location: 'https://www.googleapis.com/upload/sessao' }] : o.method === 'POST' ? [200, { id: 'nova' }] : [200, { files: [] }], async p => {
    const d = new DriveGoogle('id'); await d.ligar(); eq(d.conta, 'a@exemplo.test'); p.length = 0;
    eq(await d.pastaDoCliente(cli('C001', "D'Ávila"), 'raiz'), 'nova');
    ok(new URL(p[0].url).searchParams.get('q').includes("D\\'Ávila")); eq(JSON.parse(p[1].body).parents, ['raiz']);
    await d.enviar(new File(['a'], 'a.txt'), 'nova'); eq(p.at(-1).url, 'https://www.googleapis.com/upload/sessao'); eq(p.at(-1).method, 'PUT');
  }); } finally { window.google = g; }
});
t('Google: recusa a conta errada, mas deixa trocar', async () => {
  const g = window.google, vistos = [];
  window.google = { accounts: { oauth2: { hasGrantedAllScopes: () => true, initTokenClient: o => (vistos.push(o.login_hint), { requestAccessToken: () => o.callback({ access_token: 'z', expires_in: 3600 }) }) } } };
  try { await simular(() => [200, { user: { emailAddress: 'nova@exemplo.test' } }], async () => {
    const d = new DriveGoogle('id', 'certa@exemplo.test');
    await falha(() => d.ligar(), ErroDriveLogin); ok(!d.ligado, 'ficou ligado à conta errada');
    await d.ligar(true); ok(d.ligado); eq(d.conta, 'nova@exemplo.test'); eq(vistos, ['certa@exemplo.test', undefined]);
    d.desligar(); ok(!d.ligado); eq(d.conta, '');
  }); } finally { window.google = g; }
});

const linhas = []; let maus = 0;
for (const [nome, f] of casos) try { await f(); linhas.push(`ok     ${nome}`); } catch (e) { maus++; linhas.push(`FALHOU ${nome}: ${e.message}`); }
document.getElementById('r').textContent = `${casos.length - maus} de ${casos.length} testes passaram\n\n${linhas.join('\n')}`;
