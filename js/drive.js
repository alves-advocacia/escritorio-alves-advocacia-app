// Arquivos dos clientes: Google Drive (de verdade) ou memória (teste).

export class ErroDriveLogin extends Error {}

const PASTA = 'application/vnd.google-apps.folder';
const API = 'https://www.googleapis.com/drive/v3/files', ENVIO = 'https://www.googleapis.com/upload/drive/v3/files';
const CAMPOS = 'id,name,mimeType,size,modifiedTime,webViewLink';
const EXPORTAR = {
  'application/vnd.google-apps.document': ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', '.docx'],
  'application/vnd.google-apps.spreadsheet': ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '.xlsx'],
  'application/vnd.google-apps.presentation': ['application/vnd.openxmlformats-officedocument.presentationml.presentation', '.pptx'],
  'application/vnd.google-apps.drawing': ['application/pdf', '.pdf'],
};

export const ehPasta = a => a.mimeType === PASTA;
export const nomePasta = c => `${c.dados.id} - ${c.dados.nome}`;

/** Aceita o link de uma pasta do Drive ou só o ID. Devolve '' se não reconhecer. */
export function idDaPasta(s) {
  const t = s.trim();
  return /\/folders\/([\w-]{10,})/.exec(t)?.[1] || /[?&]id=([\w-]{10,})/.exec(t)?.[1] || (/^[\w-]{10,}$/.test(t) ? t : '');
}

const aspas = s => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;

export class DriveGoogle {
  #clientId; #chave = ''; #vence = 0; #script;
  /** Conta em que se entrou; `esperada` é a escolhida para o sistema (vazia aceita qualquer uma). */
  conta = ''; esperada = '';
  constructor(clientId, esperada = '') { this.#clientId = clientId || ''; this.esperada = esperada; if (this.configurado) this.#preparar().catch(() => {}); }
  get configurado() { return !!this.#clientId; }
  get ligado() { return !!this.#chave && Date.now() < this.#vence; }

  #preparar() {
    return this.#script ||= new Promise((ok, erro) => {
      if (window.google?.accounts?.oauth2) return ok();
      const s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client';
      s.onload = ok;
      s.onerror = () => { this.#script = null; s.remove(); erro(new Error('Não consegui abrir a entrada do Google. Verifique a internet.')); };
      document.head.append(s);
    });
  }

  /** Com `trocar`, pede sempre a conta e aceita uma diferente da escolhida para o sistema. */
  async ligar(trocar = false) {
    if (this.ligado && !trocar) return;
    await this.#preparar();
    await new Promise((ok, erro) => {
      google.accounts.oauth2.initTokenClient({
        client_id: this.#clientId, scope: 'https://www.googleapis.com/auth/drive', prompt: 'select_account',
        ...(!trocar && this.esperada && { login_hint: this.esperada }),
        callback: r => {
          if (r.error || !google.accounts.oauth2.hasGrantedAllScopes(r, 'https://www.googleapis.com/auth/drive'))
            return erro(new ErroDriveLogin('O Google não deu acesso ao Drive.'));
          this.#chave = r.access_token; this.#vence = Date.now() + (Number(r.expires_in) - 60) * 1000; ok();
        },
        error_callback: e => erro(new ErroDriveLogin(e.type === 'popup_failed_to_open'
          ? 'O navegador bloqueou a janela do Google. Permita janelas pop-up nesta página.' : 'A entrada no Google não foi concluída.')),
      }).requestAccessToken();
    });
    try {
      const r = await (await this.#pedir('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)')).json();
      this.conta = (r.user?.emailAddress || '').toLowerCase();
    } catch (e) { this.desligar(); throw e; }
    if (!trocar && this.esperada && this.conta !== this.esperada) {
      const errada = this.conta; this.desligar();
      throw new ErroDriveLogin(`Entrou com ${errada}, mas o sistema usa ${this.esperada}. Entre com essa conta ou mude-a em Ligações.`);
    }
  }
  desligar() { this.#chave = ''; this.#vence = 0; this.conta = ''; }

  async #pedir(url, opcoes = {}) {
    if (!this.ligado) throw new ErroDriveLogin('Entre no Google Drive para continuar.');
    let r;
    try { r = await fetch(url, { ...opcoes, headers: { ...opcoes.headers, Authorization: `Bearer ${this.#chave}` } }); }
    catch { throw new Error('Sem ligação ao Google Drive. Verifique a internet e tente de novo.'); }
    if (r.ok) return r;
    if (r.status === 401) { this.#chave = ''; throw new ErroDriveLogin('A entrada no Google expirou. Entre de novo.'); }
    if (r.status === 404) throw new Error('O Drive não encontrou esse arquivo ou pasta. Pode ter sido apagado ou estar noutra conta Google.');
    if (r.status === 403) throw new Error('O Drive recusou o pedido: a sua conta não tem permissão para isso.');
    throw new Error(`O Google Drive respondeu com o erro ${r.status}.`);
  }

  async #buscar(q, orderBy = 'folder,name_natural') {
    const saida = []; let pagina = '';
    do {
      const p = new URLSearchParams({ q, orderBy, pageSize: '200', fields: `nextPageToken,files(${CAMPOS})`,
        supportsAllDrives: 'true', includeItemsFromAllDrives: 'true', ...(pagina && { pageToken: pagina }) });
      const r = await (await this.#pedir(`${API}?${p}`)).json();
      saida.push(...r.files); pagina = r.nextPageToken;
    } while (pagina);
    return saida;
  }

  listar(pastaId) { return this.#buscar(`${aspas(pastaId)} in parents and trashed = false`); }

  async verPasta(id) {
    const a = await (await this.#pedir(`${API}/${encodeURIComponent(id)}?supportsAllDrives=true&fields=${CAMPOS}`)).json();
    if (!ehPasta(a)) throw new Error('Esse link não é de uma pasta.');
    return a;
  }

  async #criarPasta(nome, extra = {}) {
    return (await this.#pedir(`${API}?supportsAllDrives=true&fields=${CAMPOS}`, { method: 'POST',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: nome, mimeType: PASTA, ...extra }) })).json();
  }

  async pastaRaiz(nome) {
    const [achada] = await this.#buscar(`mimeType = '${PASTA}' and name = ${aspas(nome)} and 'me' in owners and trashed = false`, 'createdTime');
    return (achada || await this.#criarPasta(nome)).id;
  }

  /** Reaproveita a pasta se já existir uma para este número de cliente. */
  async pastaDoCliente(cliente, raizId) {
    const [achada] = await this.#buscar(
      `${aspas(raizId)} in parents and mimeType = '${PASTA}' and name = ${aspas(nomePasta(cliente))} and trashed = false`, 'createdTime');
    return (achada || await this.#criarPasta(nomePasta(cliente), { parents: [raizId] })).id;
  }

  async #enviar(url, metodo, arquivo, meta) {
    const inicio = await this.#pedir(`${url}?uploadType=resumable&supportsAllDrives=true`, { method: metodo, headers: {
      'Content-Type': 'application/json', 'X-Upload-Content-Type': arquivo.type || 'application/octet-stream' }, body: JSON.stringify(meta) });
    await this.#pedir(inicio.headers.get('Location'), { method: 'PUT', body: arquivo });
  }
  enviar(arquivo, pastaId) { return this.#enviar(ENVIO, 'POST', arquivo, { name: arquivo.name, parents: [pastaId] }); }
  atualizar(id, arquivo) { return this.#enviar(`${ENVIO}/${encodeURIComponent(id)}`, 'PATCH', arquivo, {}); }

  async baixar(a) {
    const e = EXPORTAR[a.mimeType];
    if (!e && a.mimeType.startsWith('application/vnd.google-apps.')) throw new Error('Este tipo de arquivo só pode ser aberto no Drive.');
    const id = encodeURIComponent(a.id);
    const r = await this.#pedir(e ? `${API}/${id}/export?mimeType=${encodeURIComponent(e[0])}` : `${API}/${id}?alt=media&supportsAllDrives=true`);
    return { nome: a.name + (e && !a.name.toLowerCase().endsWith(e[1]) ? e[1] : ''), blob: await r.blob() };
  }
}

export class DriveTeste {
  configurado = true; ligado = false; itens = new Map(); n = 0;
  conta = ''; esperada = '';
  async ligar(trocar = false) { this.ligado = true; this.conta = trocar && this.conta === 'escritorio@exemplo.test' ? 'outra@exemplo.test' : this.conta || 'escritorio@exemplo.test'; }
  desligar() { this.ligado = false; this.conta = ''; }
  novo(nome, pai, mimeType, blob) {
    const a = { id: `pasta-teste-${++this.n}`, name: nome, pai, mimeType, blob, size: blob?.size, modifiedTime: new Date().toISOString(), webViewLink: '' };
    this.itens.set(a.id, a); return a;
  }
  async listar(pai) { return [...this.itens.values()].filter(a => a.pai === pai).sort((a, b) => ehPasta(b) - ehPasta(a) || a.name.localeCompare(b.name)); }
  async verPasta(id) { const a = this.itens.get(id); if (!a) throw new Error('Pasta não encontrada.'); return a; }
  async pastaRaiz(nome) { return ([...this.itens.values()].find(a => a.name === nome && ehPasta(a)) || this.novo(nome, '', PASTA)).id; }
  async pastaDoCliente(c, raiz) { return ((await this.listar(raiz)).find(a => a.name === nomePasta(c)) || this.novo(nomePasta(c), raiz, PASTA)).id; }
  async enviar(f, pasta) { this.novo(f.name, pasta, f.type || 'application/octet-stream', f); }
  async atualizar(id, f) { Object.assign(this.itens.get(id), { blob: f, size: f.size, modifiedTime: new Date().toISOString() }); }
  async baixar(a) { return { nome: a.name, blob: a.blob }; }
}
