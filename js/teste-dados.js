// Clientes INVENTADOS, só para experimentar o sistema. Nunca ponha aqui dados reais.
export const CLIENTES_TESTE = [
  { versao: 1, dados: { id: 'C001', nome: 'Maria Exemplo da Silva', nacionalidade: 'Brasileira', linguas: ['Português', 'Inglês'], endereco: 'Rua Inventada, 1, Lisboa', telefone: '+351 900 000 001' },
    estado: { ponto: 'Aguardando documentos', entrouEm: '2026-11-03', previsaoSaida: '2026-12-01' },
    historico: [
      { id: 'h0000001', data: '2026-11-03', resumo: 'Pedidos os documentos em falta para o processo.', registradoEm: '2026-11-03' },
      { id: 'h0000002', data: '2026-10-20', resumo: 'Primeira reunião. A cliente explicou o caso.', registradoEm: '2026-10-21' }], drive: { pastaId: '' } },
  { versao: 1, dados: { id: 'C002', nome: 'John Fictício', nacionalidade: 'Irlandesa', linguas: ['Inglês'], endereco: '', telefone: '+351 900 000 002' },
    estado: { ponto: 'Em andamento', entrouEm: '2026-12-10', previsaoSaida: '2027-06-30' }, historico: [], drive: { pastaId: '' } },
  { versao: 1, dados: { id: 'C003', nome: 'Maria Modelo', nacionalidade: 'Angolana', linguas: ['Português'], endereco: '', telefone: '' },
    estado: { ponto: '', entrouEm: '', previsaoSaida: '' }, historico: [], drive: { pastaId: '' } },
];
