// Testa firestore.rules no emulador (nunca no banco real). Rode: bash testes/regras.sh
const { test, before, after, beforeEach } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { initializeTestEnvironment, assertFails, assertSucceeds } = require('@firebase/rules-unit-testing');
const { doc, getDoc, setDoc, updateDoc, deleteDoc, addDoc, getDocs, collection, query, where, writeBatch } = require('firebase/firestore');

const DONO = 'dono1', ANA = 'ana1', INTRUSO = 'intruso1';
const EMAIL_ANA = 'ana@teste.com';
const secao = (ver, lancar, excluir) => ({ ver, lancar, excluir });
const LIMITADA = {
  dashboard: false, depositos: secao(false, false, false), fixas: secao(false, false, false),
  despesas: secao(true, true, false), emprestimos: secao(false, false, false),
};
const TOTAL = {
  dashboard: true, depositos: secao(true, true, true), fixas: secao(true, true, true),
  despesas: secao(true, true, true), emprestimos: secao(true, true, true),
};
let env;
const como = (uid, email) => env.authenticatedContext(uid, { email }).firestore();
const dono = () => como(DONO, 'dono@teste.com');
const ana = () => como(ANA, EMAIL_ANA);
const intruso = () => como(INTRUSO, 'intruso@teste.com');
const semRegras = (fn) => env.withSecurityRulesDisabled((c) => fn(c.firestore()));
const convite = (extra) => ({ email: EMAIL_ANA, nome: 'Ana', donoUid: DONO, permissoes: LIMITADA, ...extra });
const membro = (extra) => ({ nome: 'Ana', email: EMAIL_ANA, permissoes: LIMITADA, ativo: true, ...extra });
const criarConvite = () => semRegras((db) => setDoc(doc(db, 'convites', EMAIL_ANA), convite()));
const criarMembro = (extra) => semRegras((db) => setDoc(doc(db, 'usuarios', DONO, 'membros', ANA), membro(extra)));

// mesmo lote que aceitarConvite() grava no index.html
function aceitar(db, uid, dados, apagarConvite = true) {
  const b = writeBatch(db);
  b.set(doc(db, 'usuarios', DONO, 'membros', uid), dados);
  b.set(doc(db, 'usuarios', uid), { nome: dados.nome, donoUid: DONO });
  if (apagarConvite) b.delete(doc(db, 'convites', EMAIL_ANA));
  return b.commit();
}

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-pinga',
    firestore: { rules: fs.readFileSync(path.join(__dirname, '..', 'firestore.rules'), 'utf8') },
  });
});
after(() => env.cleanup());
beforeEach(async () => {
  await env.clearFirestore();
  await semRegras(async (db) => {
    await setDoc(doc(db, 'usuarios', DONO), { nome: 'Dono', nomeNegocio: 'Loja' });
    await setDoc(doc(db, 'usuarios', DONO, 'depositos', 'd1'), { valor: 10, data: '2026-01-01' });
    await setDoc(doc(db, 'usuarios', DONO, 'despesas', 'g1'), { valor: 5, data: '2026-01-01' });
  });
});

// ---- ataques: têm que ser barrados ----
test('ATAQUE: estranho sem convite não vira membro', () =>
  assertFails(setDoc(doc(intruso(), 'usuarios', DONO, 'membros', INTRUSO), membro({ email: 'intruso@teste.com', permissoes: TOTAL }))));
test('ATAQUE: membro removido não se recoloca', async () => {
  await criarMembro();
  await assertSucceeds(deleteDoc(doc(dono(), 'usuarios', DONO, 'membros', ANA)));
  await assertFails(setDoc(doc(ana(), 'usuarios', DONO, 'membros', ANA), membro({ permissoes: TOTAL })));
});
test('ATAQUE: convidado não aumenta as próprias permissões', async () => {
  await criarConvite();
  await assertFails(aceitar(ana(), ANA, membro({ permissoes: TOTAL })));
});
test('ATAQUE: estranho não usa o convite de outra pessoa', async () => {
  await criarConvite();
  await assertFails(aceitar(intruso(), INTRUSO, membro(), false));
});
test('ATAQUE: convite de outra loja não serve pra esta', async () => {
  await semRegras((db) => setDoc(doc(db, 'convites', EMAIL_ANA), convite({ donoUid: INTRUSO })));
  await assertFails(aceitar(ana(), ANA, membro()));
});
test('ATAQUE: aceitar sem consumir o convite', async () => {
  await criarConvite();
  await assertFails(aceitar(ana(), ANA, membro(), false));
});
test('ATAQUE: outra loja não toma um convite já existente', async () => {
  await criarConvite();
  await assertFails(setDoc(doc(intruso(), 'convites', EMAIL_ANA), convite({ donoUid: INTRUSO })));
});
test('ATAQUE: membro não muda a própria permissão nem se desbloqueia', async () => {
  await criarMembro({ ativo: false });
  await assertFails(updateDoc(doc(ana(), 'usuarios', DONO, 'membros', ANA), { permissoes: TOTAL }));
  await assertFails(updateDoc(doc(ana(), 'usuarios', DONO, 'membros', ANA), { ativo: true }));
  await assertFails(getDocs(collection(ana(), 'usuarios', DONO, 'despesas')));
});
test('ATAQUE: estranho não lê os dados da loja', async () => {
  await assertFails(getDocs(collection(intruso(), 'usuarios', DONO, 'depositos')));
  await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), 'usuarios', DONO)));
});

test('ATAQUE: ninguém marca e-mail alheio, nem lista os e-mails com loja', async () => {
  await assertFails(setDoc(doc(dono(), 'emailsComLoja', EMAIL_ANA), { criadoEm: 1 }));
  await assertFails(setDoc(doc(dono(), 'emailsComLoja', 'dono@teste.com'), { criadoEm: 1, saldo: 10 }));
  await assertFails(getDocs(collection(dono(), 'emailsComLoja')));
  await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), 'emailsComLoja', EMAIL_ANA)));
});
test('ATAQUE: membro ou conta sem loja não se marca como dono', async () => {
  await assertFails(setDoc(doc(intruso(), 'emailsComLoja', 'intruso@teste.com'), { criadoEm: 1 }));
  await semRegras((db) => setDoc(doc(db, 'usuarios', ANA), { nome: 'Ana', donoUid: DONO }));
  await assertFails(setDoc(doc(ana(), 'emailsComLoja', EMAIL_ANA), { criadoEm: 1 }));
});

// ---- uso normal: tem que continuar funcionando ----
test('USO: dono convida, edita, refaz, lista e cancela convite', async () => {
  const ref = doc(dono(), 'convites', EMAIL_ANA);
  await assertSucceeds(setDoc(ref, convite()));
  await assertSucceeds(updateDoc(ref, { permissoes: TOTAL }));
  await assertSucceeds(setDoc(ref, convite()));
  await assertSucceeds(getDocs(query(collection(dono(), 'convites'), where('donoUid', '==', DONO))));
  await assertSucceeds(deleteDoc(ref));
});
test('USO: convidado lê e aceita o convite, e entra só com o que foi liberado', async () => {
  await assertSucceeds(setDoc(doc(dono(), 'convites', EMAIL_ANA), convite()));
  const db = como(ANA, 'Ana@Teste.com'); // e-mail com maiúscula no login
  await assertSucceeds(getDoc(doc(db, 'convites', EMAIL_ANA)));
  await assertSucceeds(aceitar(db, ANA, membro()));
  await assertSucceeds(getDoc(doc(db, 'usuarios', DONO)));
  await assertSucceeds(getDocs(collection(db, 'usuarios', DONO, 'despesas')));
  await assertSucceeds(addDoc(collection(db, 'usuarios', DONO, 'despesas'), { valor: 1 }));
  await assertFails(deleteDoc(doc(db, 'usuarios', DONO, 'despesas', 'g1')));
  await assertFails(getDocs(collection(db, 'usuarios', DONO, 'depositos')));
});
test('USO: membro removido volta com convite novo', async () => {
  await criarMembro();
  await semRegras((db) => setDoc(doc(db, 'usuarios', ANA), { nome: 'Ana', donoUid: DONO }));
  await assertSucceeds(deleteDoc(doc(dono(), 'usuarios', DONO, 'membros', ANA)));
  await assertSucceeds(setDoc(doc(dono(), 'convites', EMAIL_ANA), convite()));
  await assertSucceeds(aceitar(ana(), ANA, membro()));
});
test('USO: dono muda permissão, bloqueia e desbloqueia membro', async () => {
  await criarMembro();
  const ref = doc(dono(), 'usuarios', DONO, 'membros', ANA);
  await assertSucceeds(updateDoc(ref, { permissoes: TOTAL }));
  await assertSucceeds(updateDoc(ref, { ativo: false }));
  await assertSucceeds(updateDoc(ref, { ativo: true }));
  await assertSucceeds(getDocs(collection(dono(), 'usuarios', DONO, 'membros')));
});
test('USO: dono lança, edita e apaga nas quatro seções', async () => {
  for (const c of ['depositos', 'despesas', 'despesasFixas', 'emprestimos']) {
    const ref = doc(dono(), 'usuarios', DONO, c, 'x');
    await assertSucceeds(setDoc(ref, { valor: 1 }));
    await assertSucceeds(updateDoc(ref, { valor: 2 }));
    await assertSucceeds(getDocs(collection(dono(), 'usuarios', DONO, c)));
    await assertSucceeds(deleteDoc(ref));
  }
});
test('USO: conta nova cria a própria loja', () =>
  assertSucceeds(setDoc(doc(intruso(), 'usuarios', INTRUSO), { nome: 'Novo', nomeNegocio: 'Outra' })));
test('USO: dono marca o próprio e-mail e outra loja consegue conferir', async () => {
  const ref = (db) => doc(db, 'emailsComLoja', 'dono@teste.com');
  await assertSucceeds(setDoc(ref(dono()), { criadoEm: 1 }));
  await assertSucceeds(setDoc(ref(dono()), { criadoEm: 2 }));
  await assertSucceeds(getDoc(ref(intruso())));
  await assertSucceeds(getDoc(doc(intruso(), 'emailsComLoja', 'livre@teste.com')));
});
