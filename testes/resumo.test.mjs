// Confere as contas do resumo com valores feitos à mão. Rode: node --test testes/resumo.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const codigo = fs.readFileSync(new URL('../resumo.js', import.meta.url), 'utf8');
const { periodo, deslocar, calcularResumo, explicarSaldo, sinais, textoParaIA } = await import('data:text/javascript;base64,' + Buffer.from(codigo).toString('base64'));

const desp = (data, valor, categoria, descricao = '', extra = {}) => ({ data, valor, categoria, descricao, ...extra });
const dados = {
  diasAbertos: 7,
  categorias: { gasolina: 'Gasolina', contas: 'Contas', outros: 'Outros' },
  depositos: [
    { data: '2026-11-02', valor: 300 }, { data: '2026-11-20', valor: 700 },
    { data: '2026-12-01', valor: 500 }, { data: '2026-12-08', valor: 100.1 }, { data: '2026-12-08', valor: 100.2 },
  ],
  despesas: [
    desp('2026-11-03', 100, 'gasolina', 'posto'), desp('2026-11-25', 400, 'contas', 'luz'),
    desp('2026-12-01', 200, 'gasolina', 'posto'), desp('2026-12-07', 20, 'outros', 'Lanche'), desp('2026-12-08', 20, 'outros', 'lanche'),
    desp('2026-12-08', 20, 'outros', 'lanche'), desp('2026-12-09', 500, 'contas', 'Conta fixa: Luz', { fixaId: 'f1', mesRef: '2026-12' }),
  ],
  fixas: [{ id: 'f1', nome: 'Luz', valor: 480, categoria: 'contas', diaVencimento: 10, ativa: true }, { id: 'f2', nome: 'Antiga', valor: 999, ativa: false }],
  emprestimos: [{ data: '2026-09-01', valor: 300, motivo: 'Primo | teste', status: 'aberto', devolucoes: [{ data: '2026-12-02', valor: 50 }] }],
};

test('períodos: semana vai de segunda a domingo, vira mês e ano, e respeita bissexto', () => {
  assert.deepEqual([periodo('semana', '2026-12-16').ini, periodo('semana', '2026-12-16').fim], ['2026-12-14', '2026-12-20']);
  assert.deepEqual([periodo('semana', '2026-12-20').ini, periodo('semana', '2027-01-01').ini], ['2026-12-14', '2026-12-28']);
  assert.equal(periodo('mes', '2028-02-10').fim, '2028-02-29');
  assert.equal(deslocar('mes', '2026-01-31', -1), '2025-12-01');
  assert.equal(deslocar('ano', '2026-12-16', 1), '2027-01-01');
});
test('mês aberto: totais batem', () => {
  const r = calcularResumo(dados, 'mes', '2026-12-10', '2026-12-10');
  assert.equal(r.parcial, true);
  assert.equal(r.atual.entrou, 700.3);
  assert.equal(r.atual.gasto, 760);
  assert.equal(r.atual.saiu, 710); // 760 − 50 devolvidos
  assert.equal(r.atual.resultado, -9.7);
  assert.equal(r.saldoInicio, 1000 - 500 - 300);
  assert.equal(r.saldoFim, 190.3);
  assert.equal(r.fixasMes, 480); // conta desativada não entra
});
test('dia a dia compara com o normal de cada dia da semana nas 4 semanas antes', () => {
  // toda sexta gasta 100 e toda segunda 20: gastar o mesmo em dezembro tem que dar 0%, aberto ou fechado
  const sextas = ['2026-11-06', '2026-11-13', '2026-11-20', '2026-11-27', '2026-12-04', '2026-12-11', '2026-12-18', '2026-12-25'];
  const segundas = ['2026-11-09', '2026-11-16', '2026-11-23', '2026-11-30', '2026-12-07', '2026-12-14', '2026-12-21', '2026-12-28'];
  const d = { ...dados, emprestimos: [], fixas: [], depositos: [{ data: '2026-11-03', valor: 400 }],
    despesas: [...sextas.map((x) => desp(x, 100, 'gasolina')), ...segundas.map((x) => desp(x, 20, 'outros'))] };
  for (const hoje of ['2026-12-08', '2026-12-16', '2027-01-05']) {
    const c = calcularResumo(d, 'mes', '2026-12-01', hoje).comparacao;
    assert.deepEqual([c.base.ini, c.base.fim, c.valida], ['2026-11-03', '2026-11-30', true]);
    assert.deepEqual(c.dias.map((x) => x.variacao), [0, 0], hoje);
  }
  const sex = calcularResumo(d, 'semana', '2026-12-10', '2026-12-10').comparacao; // quinta: a sexta ainda não conta
  assert.deepEqual(sex.dias.map((x) => [x.nome, x.atual, x.normal]), [['Outros', 20, 20], ['Gasolina', 0, 0]]);
  assert.equal(calcularResumo(d, 'mes', '2026-12-03', '2026-12-03').comparacao.cedo, true);
});
test('conta fixa compara com ela mesma, não importa o dia, e a não paga não vira economia', () => {
  const pg = (data, valor, id, mesRef) => desp(data, valor, 'contas', '', { fixaId: id, mesRef });
  const d = { ...dados, fixas: [{ id: 'luz', nome: 'Luz', valor: 300, ativa: true }, { id: 'net', nome: 'Net', valor: 100, ativa: true }],
    despesas: [pg('2026-11-25', 300, 'luz', '2026-11'), pg('2026-12-05', 360, 'luz', '2026-12'), pg('2026-11-04', 100, 'net', '2026-11')] };
  const r = calcularResumo(d, 'mes', '2026-12-10', '2026-12-10');
  assert.deepEqual(r.comparacao.contas, [{ nome: 'Luz', atual: 360, antes: 300, variacao: 20 }]);
  assert.deepEqual(r.comparacao.faltam, ['Net']);
  assert.ok(sinais(r).atencao.some((x) => x.includes('Luz veio R$ 60,00 mais cara')));
});
test('acha repetidos, duplicados, dias sem depósito e empréstimo parado', () => {
  const r = calcularResumo(dados, 'mes', '2026-12-10', '2026-12-10');
  assert.deepEqual(r.repetidos, [{ nome: 'Lanche', qtd: 3, total: 60 }]);
  assert.equal(r.duplicados.length, 1);
  assert.equal(r.semDeposito, 6); // de 02 a 07
  assert.equal(r.abertos[0].restante, 250);
  const s = sinais(r);
  assert.ok(s.atencao.some((x) => x.includes('250,00 parados')));
});
test('texto: traz o pedido, esconde descrições quando pedido e não quebra a tabela', () => {
  const r = calcularResumo(dados, 'mes', '2026-12-10', '2026-12-10');
  const t = textoParaIA(dados, r);
  assert.ok(t.startsWith('# Pedido pra IA'));
  assert.ok(t.includes('Período ainda aberto') && t.includes('R$ 700,30') && t.includes('| Primo teste |'));
  assert.ok(!/NaN|undefined|null|Invalid/.test(t));
  const oculto = textoParaIA(dados, r, { descricoes: false });
  assert.ok(!/lanche|posto|Primo/i.test(oculto));
});
test('ano: traz os meses e não lista lançamentos; período vazio não quebra', () => {
  const r = calcularResumo(dados, 'ano', '2026-12-10', '2026-12-10');
  const t = textoParaIA(dados, r);
  assert.ok(t.includes('| Novembro de 2026 | -R$ 300,00 | R$ 1.000,00 | R$ 500,00 | R$ 200,00 |'));
  assert.ok(!t.includes('## Todos os lançamentos') && !/NaN|undefined|Invalid/.test(t));
  const vazio = { ...dados, depositos: [], despesas: [], fixas: [], emprestimos: [] };
  for (const tipo of ['semana', 'mes', 'ano']) {
    const v = calcularResumo(vazio, tipo, '2026-12-10', '2026-12-10');
    assert.deepEqual(sinais(v), { bom: [], atencao: [] });
    assert.ok(textoParaIA(vazio, v).includes('Sem lançamentos'));
  }
});
test('quem começou no meio do ano não é cobrado desde janeiro nem comparado com período incompleto', () => {
  const r = calcularResumo(dados, 'ano', '2026-12-10', '2026-12-10');
  assert.equal(r.inicioUso, '2026-09-01');
  assert.equal(r.meta.toFixed(2), (480 * 12 * 101 / 365).toFixed(2)); // 01/09 a 10/12 = 101 dias
  assert.ok(textoParaIA(dados, r).includes('O controle começou em 01/09/2026'));
  const novo = { ...dados, emprestimos: [], depositos: dados.depositos.slice(1), despesas: dados.despesas.slice(1) }; // começa em 20/11
  const m = calcularResumo(novo, 'mes', '2026-12-01', '2027-01-05');
  assert.equal(m.comparacao.valida, false);
  assert.ok(!sinais(m).atencao.some((x) => x.includes('normal')));
});
test('tabelas: negativo legível, sem meses vazios antes do começo e sem conta fixa no dia da semana', () => {
  const ano = textoParaIA(dados, calcularResumo(dados, 'ano', '2026-12-10', '2026-12-10'));
  assert.ok(!ano.includes('Agosto de 2026') && !ano.includes('R$ -') && ano.includes('-R$ 300,00'));
  const r = calcularResumo(dados, 'mes', '2026-12-10', '2026-12-10');
  assert.deepEqual([r.porDiaSemana[2].nome, r.porDiaSemana[2].despesas], ['quarta', 0]); // luz paga em 09/12, quarta
  assert.equal(r.porDiaSemana.reduce((s, d) => s + d.despesas, 0), 260);
});
test('lançamento com data futura: saldo do começo + resultado = saldo do fim', () => {
  const futuro = { ...dados, despesas: [...dados.despesas, desp('2026-12-25', 400, 'contas', 'boleto')] };
  const r = calcularResumo(futuro, 'mes', '2026-12-10', '2026-12-10');
  assert.equal(r.futuros, 1);
  assert.equal(r.saldoFim.toFixed(2), (r.saldoInicio + r.atual.resultado).toFixed(2));
});
test('sobra do mês passado paga o mês seguinte; saldo final negativo é lançamento faltando', () => {
  const r = calcularResumo(dados, 'mes', '2026-12-10', '2026-12-10'); // começou com 200, resultado -9,70
  assert.equal(explicarSaldo(r).ok, true);
  assert.ok(explicarSaldo(r).texto.includes('sobra de R$ 200,00') && explicarSaldo(r).texto.includes('Ficaram R$ 190,30'));
  const furo = { ...dados, despesas: [...dados.despesas, desp('2026-12-10', 1000, 'outros')] };
  const f = calcularResumo(furo, 'mes', '2026-12-10', '2026-12-10');
  assert.equal(explicarSaldo(f).ok, false);
  assert.ok(sinais(f).atencao.some((x) => x.includes('faltou lançar')));
});
